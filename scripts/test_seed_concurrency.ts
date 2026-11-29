import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "DATABASE_URL is required for the seed integration test");

const seedTestSchemaMaxAgeMs = 60 * 60 * 1_000;
const seedTestSchemaPattern = /^seed_test_(\d{13})_([0-9a-f]{32})$/;
const seedTestLockNamespace = 19;

function createSeedTestSchemaName(createdAt = Date.now()) {
  return `seed_test_${createdAt}_${randomUUID().replaceAll("-", "")}`;
}

function parseSeedTestSchemaCreatedAt(schemaName: string) {
  const match = seedTestSchemaPattern.exec(schemaName);
  return match ? Number(match[1]) : undefined;
}

async function cleanExpiredSeedTestSchemas(
  pool: Pool,
  now = Date.now(),
  maxAgeMs = seedTestSchemaMaxAgeMs
) {
  const result = await pool.query<{ schema_name: string }>(`
    SELECT schema_name
    FROM information_schema.schemata
    WHERE schema_name LIKE 'seed_test_%'
  `);
  const removed: string[] = [];

  for (const { schema_name: candidate } of result.rows) {
    const createdAt = parseSeedTestSchemaCreatedAt(candidate);
    if (createdAt === undefined || now - createdAt <= maxAgeMs) {
      continue;
    }

    const client = await pool.connect();
    try {
      const lock = await client.query<{ acquired: boolean }>(
        `SELECT pg_try_advisory_lock($1, hashtext($2)) AS acquired`,
        [seedTestLockNamespace, candidate]
      );
      if (!lock.rows[0]?.acquired) {
        continue;
      }

      await client.query(`DROP SCHEMA IF EXISTS "${candidate}" CASCADE`);
      removed.push(candidate);
    } finally {
      await client.query(`SELECT pg_advisory_unlock($1, hashtext($2))`, [
        seedTestLockNamespace,
        candidate,
      ]);
      client.release();
    }
  }

  return removed;
}

const schemaName = createSeedTestSchemaName();
const adminPool = new Pool({ connectionString: databaseUrl });
const seedProcessTimeoutMs = 30_000;
const timeoutScenario = process.env.SEED_TEST_TIMEOUT_SCENARIO === "1";
let closeDatabasePool: (() => Promise<void>) | undefined;
let schemaOwnerClient: Awaited<ReturnType<Pool["connect"]>> | undefined;

class SeedProcessTimeoutError extends Error {
  constructor(
    message: string,
    readonly signal: NodeJS.Signals | null,
    readonly pid: number | undefined
  ) {
    super(message);
    this.name = "SeedProcessTimeoutError";
  }
}

function runSeedProcess(
  databaseUrl: string,
  workerName: string,
  options: { timeoutMs?: number; hangMs?: number } = {}
) {
  return new Promise<void>((resolve, reject) => {
    const timeoutMs = options.timeoutMs ?? seedProcessTimeoutMs;
    const child = spawn(
      process.execPath,
      ["--import", "tsx", path.resolve("scripts/test_seed_process.ts")],
      {
        env: {
          ...process.env,
          DATABASE_URL: databaseUrl,
          ...(options.hangMs
            ? { SEED_TEST_HANG_MS: String(options.hangMs) }
            : {}),
        },
        stdio: ["ignore", "pipe", "pipe"],
      }
    );
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once("close", (code, signal) => {
      clearTimeout(timeout);
      if (timedOut) {
        reject(
          new SeedProcessTimeoutError(
            `${workerName} timed out after ${timeoutMs}ms and was terminated`,
            signal,
            child.pid
          )
        );
        return;
      }
      if (code === 0) {
        resolve();
        return;
      }
      reject(
        new Error(
          `seed process failed (${signal ? `signal ${signal}` : `exit ${code}`}):\n${stderr || stdout}`
        )
      );
    });
  });
}

const quotedSchema = `"${schemaName}"`;
await cleanExpiredSeedTestSchemas(adminPool);
schemaOwnerClient = await adminPool.connect();
await schemaOwnerClient.query(
  `SELECT pg_advisory_lock($1, hashtext($2))`,
  [seedTestLockNamespace, schemaName]
);
await schemaOwnerClient.query(`CREATE SCHEMA ${quotedSchema}`);

try {
  const expiredSchema = createSeedTestSchemaName(
    Date.now() - seedTestSchemaMaxAgeMs - 1
  );
  const activeExpiredSchema = createSeedTestSchemaName(
    Date.now() - seedTestSchemaMaxAgeMs - 1
  );
  const freshSchema = createSeedTestSchemaName();
  const activeSchemaClient = await adminPool.connect();
  try {
    await adminPool.query(`CREATE SCHEMA "${expiredSchema}"`);
    await adminPool.query(`CREATE SCHEMA "${activeExpiredSchema}"`);
    await adminPool.query(`CREATE SCHEMA "${freshSchema}"`);
    await activeSchemaClient.query(
      `SELECT pg_advisory_lock($1, hashtext($2))`,
      [seedTestLockNamespace, activeExpiredSchema]
    );

    const removed = await cleanExpiredSeedTestSchemas(adminPool);
    assert.deepEqual(
      removed,
      [expiredSchema],
      "cleanup must remove only expired schemas without an active owner"
    );

    const survivors = await adminPool.query<{ schema_name: string }>(
      `SELECT schema_name
       FROM information_schema.schemata
       WHERE schema_name = ANY($1::text[])
       ORDER BY schema_name`,
      [[activeExpiredSchema, expiredSchema, freshSchema]]
    );
    assert.deepEqual(
      survivors.rows.map(({ schema_name }) => schema_name),
      [activeExpiredSchema, freshSchema].sort(),
      "cleanup must preserve active and non-expired schemas"
    );
  } finally {
    await activeSchemaClient.query(
      `SELECT pg_advisory_unlock($1, hashtext($2))`,
      [seedTestLockNamespace, activeExpiredSchema]
    );
    activeSchemaClient.release();
    await adminPool.query(`DROP SCHEMA IF EXISTS "${expiredSchema}" CASCADE`);
    await adminPool.query(`DROP SCHEMA IF EXISTS "${activeExpiredSchema}" CASCADE`);
    await adminPool.query(`DROP SCHEMA IF EXISTS "${freshSchema}" CASCADE`);
  }

  await adminPool.query(`
    SET search_path TO ${quotedSchema};

    CREATE TYPE period AS ENUM ('Q1', 'Q2', 'Q3', 'RAG');
    CREATE TYPE account_role AS ENUM ('ADMIN', 'EDITOR');

    CREATE TABLE directives (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      name text NOT NULL,
      slug text NOT NULL UNIQUE,
      cycle varchar(32) NOT NULL DEFAULT 'RDQA_2025'
    );

    CREATE TABLE objectives (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      directive_id integer NOT NULL REFERENCES directives(id),
      code text NOT NULL,
      name text NOT NULL,
      slug text NOT NULL DEFAULT '',
      order_num integer NOT NULL DEFAULT 1
    );

    CREATE TABLE accounts (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      username text NOT NULL UNIQUE,
      password_hash text NOT NULL,
      role account_role NOT NULL DEFAULT 'EDITOR',
      must_change_password integer NOT NULL DEFAULT 1,
      updated_at timestamp DEFAULT now()
    );

    CREATE TABLE permissions (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      account_id integer NOT NULL REFERENCES accounts(id),
      objective_id integer NOT NULL REFERENCES objectives(id)
    );

    CREATE TABLE goal_templates (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      objective_id integer NOT NULL REFERENCES objectives(id),
      year integer NOT NULL DEFAULT 2025,
      order_num integer NOT NULL,
      meta_no text,
      meta_description text NOT NULL,
      actions text NOT NULL,
      monitoring_indicator text NOT NULL,
      baseline_indicator text NOT NULL,
      plan_target text NOT NULL,
      unit_of_measure text NOT NULL,
      sector text,
      baseline_value text,
      baseline_year text,
      baseline_unit text,
      annual_targets jsonb NOT NULL DEFAULT '{}'::jsonb,
      annual_target_2026 text,
      annual_target_2027 text,
      archived_at timestamp,
      archived_reason text,
      CONSTRAINT goal_template_unique UNIQUE (objective_id, year, order_num)
    );

    CREATE TABLE goal_results (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      goal_template_id integer NOT NULL REFERENCES goal_templates(id),
      year integer NOT NULL DEFAULT 2025,
      period period NOT NULL,
      result_value text NOT NULL DEFAULT '',
      justification text NOT NULL DEFAULT '',
      actions_done text NOT NULL DEFAULT '',
      pending_issues text NOT NULL DEFAULT '',
      next_steps text NOT NULL DEFAULT '',
      evidence text NOT NULL DEFAULT '',
      updated_by_account_id integer REFERENCES accounts(id),
      updated_at timestamp,
      CONSTRAINT goal_result_unique UNIQUE (goal_template_id, year, period)
    );

    CREATE TABLE document_links (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      pms_url text NOT NULL DEFAULT '',
      pas_2026_url text NOT NULL DEFAULT '',
      updated_at timestamp DEFAULT now()
    );

    CREATE TABLE pas_years (
      year integer PRIMARY KEY,
      plan_cycle text NOT NULL,
      is_current integer NOT NULL DEFAULT 0,
      document_url text NOT NULL DEFAULT '',
      created_at timestamp DEFAULT now()
    );

    CREATE TABLE audit_log (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      account_id integer REFERENCES accounts(id),
      objective_id integer REFERENCES objectives(id),
      period period,
      year integer,
      action text NOT NULL,
      details text,
      created_at timestamp DEFAULT now()
    );
  `);

  const isolatedUrl = new URL(databaseUrl);
  const existingOptions = isolatedUrl.searchParams.get("options");
  isolatedUrl.searchParams.set(
    "options",
    [existingOptions, `-csearch_path=${schemaName}`].filter(Boolean).join(" ")
  );
  process.env.DATABASE_URL = isolatedUrl.toString();

  if (timeoutScenario) {
    const timeoutMs = 2_000;
    const hangMs = 10_000;
    await assert.rejects(
      runSeedProcess(isolatedUrl.toString(), "stuck seed worker", {
        timeoutMs,
        hangMs,
      }),
      (error) => {
        assert.ok(error instanceof SeedProcessTimeoutError);
        assert.equal(
          error.message,
          `stuck seed worker timed out after ${timeoutMs}ms and was terminated`
        );
        assert.equal(
          error.signal,
          "SIGKILL",
          "timed-out seed worker must be forcibly terminated"
        );
        assert.ok(error.pid, "timed-out seed worker must have started");
        return true;
      }
    );
    console.log("Seed worker timeout and forced termination passed.");
  } else {
  const processResults = await Promise.allSettled([
    runSeedProcess(isolatedUrl.toString(), "seed worker 1"),
    runSeedProcess(isolatedUrl.toString(), "seed worker 2"),
  ]);
  const processFailures = processResults.filter(
    (result): result is PromiseRejectedResult => result.status === "rejected"
  );
  assert.deepEqual(
    processFailures.map((result) => result.reason),
    [],
    "both independent seed processes must finish successfully"
  );

  const [databaseModule, schema] = await Promise.all([
    import("../server/db"),
    import("../shared/schema"),
  ]);
  const { db } = databaseModule;
  closeDatabasePool = databaseModule.closeDatabasePool;
  const { and, eq, isNotNull, isNull, sql } = await import("drizzle-orm");

  const goalsSource = (await import("../data/goals_2025.json", {
    with: { type: "json" },
  })).default as Array<{ rows: unknown[] }>;
  const expectedGoalCount = goalsSource.reduce(
    (total, section) => total + section.rows.length,
    0
  );

  const [goals2025] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.goalTemplates)
    .where(eq(schema.goalTemplates.year, 2025));
  assert.equal(
    goals2025.count,
    expectedGoalCount,
    "concurrent first startup must create exactly one set of 2025 goals"
  );

  const [directiveCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.directives)
    .where(eq(schema.directives.cycle, "RDQA_2025"));
  assert.equal(
    directiveCount.count,
    5,
    "concurrent first startup must create the taxonomy only once"
  );

  const [historicTemplate] = await db
    .select()
    .from(schema.goalTemplates)
    .where(
      and(
        eq(schema.goalTemplates.year, 2026),
        isNull(schema.goalTemplates.archivedAt)
      )
    )
    .limit(1);
  assert.ok(historicTemplate, "the first seed must create active PAS goals");

  const [historicResult] = await db
    .insert(schema.goalResults)
    .values({
      goalTemplateId: historicTemplate.id,
      year: 2026,
      period: "Q1",
      resultValue: "Resultado histórico do teste concorrente",
    })
    .returning();

  const countPasGoals = async () => {
    const [active] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.goalTemplates)
      .where(
        and(
          eq(schema.goalTemplates.year, 2026),
          isNull(schema.goalTemplates.archivedAt)
        )
      );
    const [archived] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.goalTemplates)
      .where(
        and(
          eq(schema.goalTemplates.year, 2026),
          isNotNull(schema.goalTemplates.archivedAt)
        )
      );
    return { active: active.count, archived: archived.count };
  };

  const before = await countPasGoals();
  const { seedPas } = await import("../server/seed");
  await Promise.all([seedPas(2026), seedPas(2026)]);
  const after = await countPasGoals();
  assert.deepEqual(
    after,
    before,
    "concurrent PAS synchronizations must not increase active or archived goals"
  );

  const [preservedResult] = await db
    .select()
    .from(schema.goalResults)
    .where(eq(schema.goalResults.id, historicResult.id));
  assert.equal(
    preservedResult.goalTemplateId,
    historicTemplate.id,
    "historical results must remain linked to the same goal"
  );

  console.log("Concurrent first startup and PAS synchronization passed.");
  }
} finally {
  await closeDatabasePool?.();
  await schemaOwnerClient?.query(`DROP SCHEMA IF EXISTS ${quotedSchema} CASCADE`);
  const schemaResult = await adminPool.query<{ exists: boolean }>(
    `SELECT EXISTS (
      SELECT 1 FROM information_schema.schemata WHERE schema_name = $1
    ) AS exists`,
    [schemaName]
  );
  assert.equal(
    schemaResult.rows[0]?.exists,
    false,
    "disposable seed test schema must be removed"
  );
  if (schemaOwnerClient) {
    await schemaOwnerClient.query(
      `SELECT pg_advisory_unlock($1, hashtext($2))`,
      [seedTestLockNamespace, schemaName]
    );
    schemaOwnerClient.release();
  }
  await cleanExpiredSeedTestSchemas(adminPool);
  await adminPool.end();
}
