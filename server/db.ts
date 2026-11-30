import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@shared/schema";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

export const db = drizzle(pool, { schema });

/**
 * Tabela das sessões de login (connect-pg-simple). Criada aqui porque a opção
 * createTableIfMissing do pacote lê um arquivo table.sql que não vai junto no
 * build de produção (dist/index.cjs): o login gravava e falhava com erro 500.
 */
export const SESSION_TABLE_SQL = [
  `CREATE TABLE IF NOT EXISTS "session" (
     "sid" varchar NOT NULL COLLATE "default",
     "sess" json NOT NULL,
     "expire" timestamp(6) NOT NULL,
     CONSTRAINT "session_pkey" PRIMARY KEY ("sid") NOT DEFERRABLE INITIALLY IMMEDIATE
   )`,
  `CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire")`,
];

export async function ensureSessionTable(): Promise<void> {
  for (const sql of SESSION_TABLE_SQL) await pool.query(sql);
}

export async function closeDatabasePool(): Promise<void> {
  await pool.end();
}

export async function withDatabaseAdvisoryLock<T>(
  key: string,
  callback: () => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock(hashtext($1))", [key]);
    return await callback();
  } finally {
    try {
      await client.query("SELECT pg_advisory_unlock(hashtext($1))", [key]);
    } finally {
      client.release();
    }
  }
}
