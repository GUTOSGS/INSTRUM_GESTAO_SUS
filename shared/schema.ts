import { sql } from "drizzle-orm";
import { pgTable, text, varchar, integer, timestamp, pgEnum, unique } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const statusEnum = pgEnum("entry_status", [
  "NAO_INICIADO",
  "EM_ANDAMENTO",
  "CONCLUIDO",
]);

export const periodEnum = pgEnum("period", ["Q1", "Q2", "Q3", "RAG"]);

export const directives = pgTable("directives", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
});

export const objectives = pgTable("objectives", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  directiveId: integer("directive_id").notNull().references(() => directives.id),
  code: text("code").notNull(),
  name: text("name").notNull(),
  slug: text("slug").notNull().default(""),
  orderNum: integer("order_num").notNull().default(1),
});

export const accounts = pgTable("accounts", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
});

export const permissions = pgTable("permissions", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  accountId: integer("account_id").notNull().references(() => accounts.id),
  objectiveId: integer("objective_id").notNull().references(() => objectives.id),
});

export const entries = pgTable(
  "entries",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    objectiveId: integer("objective_id").notNull().references(() => objectives.id),
    year: integer("year").notNull(),
    period: periodEnum("period").notNull(),
    status: statusEnum("status").notNull().default("NAO_INICIADO"),
    resultado: text("resultado").default(""),
    evidencias: text("evidencias").default(""),
    observacoes: text("observacoes").default(""),
    updatedBy: text("updated_by"),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [
    unique("entry_unique").on(table.objectiveId, table.year, table.period),
  ]
);

export const auditLog = pgTable("audit_log", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  accountId: integer("account_id").references(() => accounts.id),
  objectiveId: integer("objective_id").references(() => objectives.id),
  period: periodEnum("period"),
  year: integer("year"),
  action: text("action").notNull(),
  details: text("details"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertEntrySchema = createInsertSchema(entries).omit({
  id: true,
  updatedAt: true,
});

export const upsertEntrySchema = z.object({
  status: z.enum(["NAO_INICIADO", "EM_ANDAMENTO", "CONCLUIDO"]),
  resultado: z.string().default(""),
  evidencias: z.string().default(""),
  observacoes: z.string().default(""),
});

export const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

export type Directive = typeof directives.$inferSelect;
export type Objective = typeof objectives.$inferSelect;
export type Account = typeof accounts.$inferSelect;
export type Permission = typeof permissions.$inferSelect;
export type Entry = typeof entries.$inferSelect;
export type AuditLogEntry = typeof auditLog.$inferSelect;
export type InsertEntry = z.infer<typeof insertEntrySchema>;
export type UpsertEntry = z.infer<typeof upsertEntrySchema>;
export type LoginInput = z.infer<typeof loginSchema>;
