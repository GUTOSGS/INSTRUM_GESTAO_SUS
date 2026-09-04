import assert from "node:assert/strict";
import { Pool, type PoolClient } from "pg";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "DATABASE_URL is required to inspect seed test schemas");

const legacyPattern = /^seed_test_[0-9a-f]{32}$/;
const timestampedPattern = /^seed_test_\d{13}_[0-9a-f]{32}$/;
const lockNamespace = 19;
const confirmationFlag = "--confirm-drop-legacy";

type SchemaUsage = {
  activeSessions: number;
  activeObjectLocks: number;
  externalDependencies: number;
  objects: number;
  lockAvailable: boolean;
};

function quoteIdentifier(identifier: string) {
  return `"${identifier.replaceAll('"', '""')}"`;
}

async function inspectUsage(client: PoolClient, schemaName: string): Promise<SchemaUsage> {
  const lock = await client.query<{ acquired: boolean }>(
    "SELECT pg_try_advisory_lock($1, hashtext($2)) AS acquired",
    [lockNamespace, schemaName]
  );
  const lockAvailable = lock.rows[0]?.acquired === true;

  try {
    const [sessions, objectLocks, dependencies, objects] = await Promise.all([
      client.query<{ count: number }>(
        `SELECT count(*)::int AS count
         FROM pg_stat_activity
         WHERE pid <> pg_backend_pid()
           AND state <> 'idle'
           AND query ILIKE '%' || $1 || '%'`,
        [schemaName]
      ),
      client.query<{ count: number }>(
        `SELECT count(DISTINCT lock.pid)::int AS count
         FROM pg_locks lock
         JOIN pg_class object ON object.oid = lock.relation
         JOIN pg_namespace namespace ON namespace.oid = object.relnamespace
         WHERE namespace.nspname = $1
           AND lock.pid <> pg_backend_pid()`,
        [schemaName]
      ),
      client.query<{ count: number }>(
        `WITH external_dependents AS (
           SELECT dependent_namespace.nspname, dependent.oid
           FROM pg_depend dependency
           JOIN pg_class referenced ON referenced.oid = dependency.refobjid
           JOIN pg_namespace referenced_namespace
             ON referenced_namespace.oid = referenced.relnamespace
           JOIN pg_class dependent ON dependent.oid = dependency.objid
           JOIN pg_namespace dependent_namespace
             ON dependent_namespace.oid = dependent.relnamespace
           WHERE referenced_namespace.nspname = $1
             AND dependent_namespace.nspname <> $1

           UNION

           SELECT dependent_namespace.nspname, dependent.oid
           FROM pg_depend dependency
           JOIN pg_class referenced ON referenced.oid = dependency.refobjid
           JOIN pg_namespace referenced_namespace
             ON referenced_namespace.oid = referenced.relnamespace
           JOIN pg_rewrite rewrite ON rewrite.oid = dependency.objid
           JOIN pg_class dependent ON dependent.oid = rewrite.ev_class
           JOIN pg_namespace dependent_namespace
             ON dependent_namespace.oid = dependent.relnamespace
           WHERE referenced_namespace.nspname = $1
             AND dependent_namespace.nspname <> $1

           UNION

           SELECT dependent_namespace.nspname, dependent_constraint.oid
           FROM pg_depend dependency
           JOIN pg_class referenced ON referenced.oid = dependency.refobjid
           JOIN pg_namespace referenced_namespace
             ON referenced_namespace.oid = referenced.relnamespace
           JOIN pg_constraint dependent_constraint
             ON dependent_constraint.oid = dependency.objid
           JOIN pg_namespace dependent_namespace
             ON dependent_namespace.oid = dependent_constraint.connamespace
           WHERE referenced_namespace.nspname = $1
             AND dependent_namespace.nspname <> $1
         )
         SELECT count(*)::int AS count FROM external_dependents`,
        [schemaName]
      ),
      client.query<{ count: number }>(
        `SELECT count(*)::int AS count
         FROM pg_class object
         JOIN pg_namespace namespace ON namespace.oid = object.relnamespace
         WHERE namespace.nspname = $1`,
        [schemaName]
      ),
    ]);

    return {
      activeSessions: sessions.rows[0]?.count ?? 0,
      activeObjectLocks: objectLocks.rows[0]?.count ?? 0,
      externalDependencies: dependencies.rows[0]?.count ?? 0,
      objects: objects.rows[0]?.count ?? 0,
      lockAvailable,
    };
  } finally {
    if (lockAvailable) {
      await client.query("SELECT pg_advisory_unlock($1, hashtext($2))", [
        lockNamespace,
        schemaName,
      ]);
    }
  }
}

const confirmDrop = process.argv.includes(confirmationFlag);
const pool = new Pool({ connectionString: databaseUrl });

try {
  const schemas = await pool.query<{ schema_name: string }>(
    `SELECT schema_name
     FROM information_schema.schemata
     WHERE schema_name LIKE 'seed_test_%'
     ORDER BY schema_name`
  );
  const legacy = schemas.rows
    .map(({ schema_name }) => schema_name)
    .filter((name) => legacyPattern.test(name));
  const timestamped = schemas.rows
    .map(({ schema_name }) => schema_name)
    .filter((name) => timestampedPattern.test(name));
  const unknown = schemas.rows
    .map(({ schema_name }) => schema_name)
    .filter((name) => !legacyPattern.test(name) && !timestampedPattern.test(name));

  console.log(`Timestamped seed schemas (${timestamped.length}):`);
  timestamped.forEach((name) => console.log(`  - ${name}`));
  console.log(`Legacy seed schemas (${legacy.length}):`);

  const safeToDrop: string[] = [];
  for (const schemaName of legacy) {
    const client = await pool.connect();
    try {
      const usage = await inspectUsage(client, schemaName);
      const safe =
        usage.lockAvailable &&
        usage.activeSessions === 0 &&
        usage.activeObjectLocks === 0 &&
        usage.externalDependencies === 0;
      console.log(
        `  - ${schemaName}: ${safe ? "eligible" : "BLOCKED"}; ` +
          `objects=${usage.objects}, active_sessions=${usage.activeSessions}, ` +
          `object_lock_sessions=${usage.activeObjectLocks}, ` +
          `external_dependencies=${usage.externalDependencies}, ` +
          `owner_lock=${usage.lockAvailable ? "free" : "held"}`
      );
      if (safe) safeToDrop.push(schemaName);
    } finally {
      client.release();
    }
  }

  if (unknown.length > 0) {
    console.log(`Unrecognized seed schemas (${unknown.length}, never removed):`);
    unknown.forEach((name) => console.log(`  - ${name}`));
  }

  if (!confirmDrop) {
    console.log(
      `Dry run only. Re-run with ${confirmationFlag} to remove the eligible legacy schemas.`
    );
  } else {
    for (const schemaName of safeToDrop) {
      const client = await pool.connect();
      let lockHeld = false;
      try {
        const lock = await client.query<{ acquired: boolean }>(
          "SELECT pg_try_advisory_lock($1, hashtext($2)) AS acquired",
          [lockNamespace, schemaName]
        );
        lockHeld = lock.rows[0]?.acquired === true;
        if (!lockHeld) {
          console.log(`Skipped ${schemaName}: owner lock is now held.`);
          continue;
        }

        const usage = await inspectUsage(client, schemaName);
        if (
          !usage.lockAvailable ||
          usage.activeSessions !== 0 ||
          usage.activeObjectLocks !== 0 ||
          usage.externalDependencies !== 0
        ) {
          console.log(`Skipped ${schemaName}: usage changed after inventory.`);
          continue;
        }

        await client.query(`DROP SCHEMA ${quoteIdentifier(schemaName)} CASCADE`);
        console.log(`Removed ${schemaName}.`);
      } finally {
        if (lockHeld) {
          await client.query("SELECT pg_advisory_unlock($1, hashtext($2))", [
            lockNamespace,
            schemaName,
          ]);
        }
        client.release();
      }
    }
  }
} finally {
  await pool.end();
}