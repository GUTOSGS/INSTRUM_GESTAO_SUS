/**
 * Atualiza as tabelas do banco a cada publicação, sem perguntas.
 *
 * O `drizzle-kit push` faz perguntas no terminal (por exemplo, "quer apagar a
 * tabela?"). No Render não há ninguém para responder: ele sai sem aplicar nada
 * e o app quebra ao iniciar. Por isso:
 *   1. Banco vazio: cria tudo com o `drizzle-kit push` (sem perguntas nesse caso).
 *   2. Banco com dados: aplica só os comandos abaixo, que podem rodar várias vezes.
 *   3. Confere se cada coluna do schema existe no banco; se faltar, falha a
 *      publicação com a lista do que falta, em vez de publicar um app quebrado.
 *
 * Ao adicionar coluna ou tabela em shared/schema.ts, acrescente o comando aqui.
 */
import { execSync } from "node:child_process";
import { Pool } from "pg";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import * as schema from "../shared/schema";
import { SESSION_TABLE_SQL } from "../server/db";

const MIGRATIONS: string[] = [
  // Etapa 2: cada PAS vira um cadastro
  `CREATE TABLE IF NOT EXISTS pas_years (
     year integer PRIMARY KEY,
     plan_cycle text NOT NULL,
     is_current integer NOT NULL DEFAULT 0,
     document_url text NOT NULL DEFAULT '',
     created_at timestamp DEFAULT now()
   )`,
  `ALTER TABLE goal_templates ADD COLUMN IF NOT EXISTS annual_targets jsonb NOT NULL DEFAULT '{}'::jsonb`,
  // Regras de apuração por meta (Consolidado PAS 2026)
  `ALTER TABLE goal_templates ADD COLUMN IF NOT EXISTS nature text`,
  `ALTER TABLE goal_templates ADD COLUMN IF NOT EXISTS lower_is_better integer`,
  `ALTER TABLE goal_templates ADD COLUMN IF NOT EXISTS validation_notes jsonb NOT NULL DEFAULT '{}'::jsonb`,
  // Situação financeira: Anexo 12 do RREO coletado do SIOPS
  `CREATE TABLE IF NOT EXISTS siops_reports (
     id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
     ibge text NOT NULL,
     year integer NOT NULL,
     bimester integer NOT NULL,
     homologated_at text,
     source text NOT NULL DEFAULT 'SIOPS',
     data jsonb NOT NULL,
     fetched_at timestamp NOT NULL DEFAULT now(),
     CONSTRAINT siops_report_unique UNIQUE (ibge, year, bimester)
   )`,
  // Usuários da equipe: perfil de consulta, nome, situação
  `ALTER TYPE account_role ADD VALUE IF NOT EXISTS 'VIEWER'`,
  `ALTER TABLE accounts ADD COLUMN IF NOT EXISTS display_name text NOT NULL DEFAULT ''`,
  `ALTER TABLE accounts ADD COLUMN IF NOT EXISTS active integer NOT NULL DEFAULT 1`,
  `ALTER TABLE accounts ADD COLUMN IF NOT EXISTS managed_by_admin integer NOT NULL DEFAULT 0`,
  // Secretário de Saúde passa de Consulta para Preenchimento geral. Só uma vez (o registro
  // em audit_log marca a troca): se o administrador mudar o perfil depois, vale o dele.
  `ALTER TYPE account_role ADD VALUE IF NOT EXISTS 'MANAGER'`,
  `WITH troca AS (
     INSERT INTO audit_log (action, details)
     SELECT 'SECRETARIO_PREENCHIMENTO_GERAL', '{"username":"secretario_saude","role":"MANAGER"}'
     WHERE NOT EXISTS (SELECT 1 FROM audit_log WHERE action = 'SECRETARIO_PREENCHIMENTO_GERAL')
     RETURNING id
   )
   UPDATE accounts SET role = 'MANAGER', managed_by_admin = 1, updated_at = now()
   WHERE username = 'secretario_saude' AND role = 'VIEWER' AND EXISTS (SELECT 1 FROM troca)`,
  // Anexos das metas e documentos oficiais
  `CREATE TABLE IF NOT EXISTS stored_files (
     id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
     file_name text NOT NULL,
     mime_type text NOT NULL,
     size_bytes integer NOT NULL,
     storage text NOT NULL DEFAULT 'DB',
     disk_name text,
     content bytea,
     is_public integer NOT NULL DEFAULT 0,
     uploaded_by_account_id integer REFERENCES accounts(id),
     created_at timestamp NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS goal_attachments (
     id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
     goal_template_id integer NOT NULL REFERENCES goal_templates(id),
     year integer NOT NULL,
     period period NOT NULL,
     file_id integer NOT NULL REFERENCES stored_files(id)
   )`,
  `CREATE INDEX IF NOT EXISTS goal_attachments_goal_idx ON goal_attachments (goal_template_id, year)`,
  // RAG com situação e observações próprias
  `ALTER TABLE objective_statuses ADD COLUMN IF NOT EXISTS rag_status objective_status NOT NULL DEFAULT 'DRAFT'`,
  `ALTER TABLE objective_statuses ADD COLUMN IF NOT EXISTS rag_finalized_at timestamp`,
  `ALTER TABLE objective_statuses ADD COLUMN IF NOT EXISTS rag_finalized_by_account_id integer REFERENCES accounts(id)`,
  `ALTER TABLE objective_statuses ADD COLUMN IF NOT EXISTS rag_reviewed_at timestamp`,
  `ALTER TABLE objective_statuses ADD COLUMN IF NOT EXISTS rag_reviewed_by_account_id integer REFERENCES accounts(id)`,
  `ALTER TABLE objective_statuses ADD COLUMN IF NOT EXISTS rag_notes text`,
  // Sessões de login (o pacote não consegue criar a tabela no build de produção)
  ...SESSION_TABLE_SQL,
];

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL não definido.");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const { rows } = await pool.query(
      "SELECT to_regclass('public.goal_templates') IS NOT NULL AS exists"
    );
    if (!rows[0].exists) {
      console.log("Banco vazio: criando as tabelas com drizzle-kit push...");
      execSync("npx drizzle-kit push", { stdio: "inherit" });
    }

    for (const sql of MIGRATIONS) {
      await pool.query(sql);
    }
    console.log(`Banco: ${MIGRATIONS.length} comandos de atualização conferidos.`);

    const tables = Object.values(schema).filter(
      (value): value is PgTable => value instanceof PgTable
    );
    const missing: string[] = [];
    for (const table of tables) {
      const config = getTableConfig(table);
      const { rows: cols } = await pool.query(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1",
        [config.name]
      );
      const existing = new Set(cols.map((row: { column_name: string }) => row.column_name));
      for (const column of config.columns) {
        if (!existing.has(column.name)) missing.push(`${config.name}.${column.name}`);
      }
    }
    if (missing.length) {
      throw new Error(
        `Faltam no banco: ${missing.join(", ")}. Acrescente o comando em script/migrate-db.ts.`
      );
    }
    console.log(`Banco conferido: ${tables.length} tabelas com todas as colunas.`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error("Falha ao atualizar o banco:", error instanceof Error ? error.message : error);
  process.exit(1);
});
