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

export const objectiveStatusEnum = pgEnum("objective_status", [
  "DRAFT",
  "FINALIZED",
  "REVIEWED",
]);

export const accountRoleEnum = pgEnum("account_role", [
  "ADMIN",
  "EDITOR",
]);

export const directives = pgTable("directives", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  cycle: varchar("cycle", { length: 32 }).notNull().default("RDQA_2025"),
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
  role: accountRoleEnum("role").notNull().default("EDITOR"),
  mustChangePassword: integer("must_change_password").notNull().default(1),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const documentLinks = pgTable("document_links", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  pmsUrl: text("pms_url").notNull().default(""),
  pas2026Url: text("pas_2026_url").notNull().default(""),
  updatedAt: timestamp("updated_at").defaultNow(),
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

export const goalTemplates = pgTable(
  "goal_templates",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    objectiveId: integer("objective_id").notNull().references(() => objectives.id),
    year: integer("year").notNull().default(2025),
    orderNum: integer("order_num").notNull(),
    metaNo: text("meta_no"),
    metaDescription: text("meta_description").notNull(),
    actions: text("actions").notNull(),
    monitoringIndicator: text("monitoring_indicator").notNull(),
    baselineIndicator: text("baseline_indicator").notNull(),
    planTarget: text("plan_target").notNull(),
    unitOfMeasure: text("unit_of_measure").notNull(),
    sector: text("sector"),
    baselineValue: text("baseline_value"),
    baselineYear: text("baseline_year"),
    baselineUnit: text("baseline_unit"),
    annualTarget2026: text("annual_target_2026"),
    annualTarget2027: text("annual_target_2027"),
    archivedAt: timestamp("archived_at"),
    archivedReason: text("archived_reason"),
  },
  (table) => [
    unique("goal_template_unique").on(table.objectiveId, table.year, table.orderNum),
  ]
);

export const goalResults = pgTable(
  "goal_results",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    goalTemplateId: integer("goal_template_id").notNull().references(() => goalTemplates.id),
    year: integer("year").notNull().default(2025),
    period: periodEnum("period").notNull(),
    resultValue: text("result_value").notNull().default(""),
    justification: text("justification").notNull().default(""),
    actionsDone: text("actions_done").notNull().default(""),
    pendingIssues: text("pending_issues").notNull().default(""),
    nextSteps: text("next_steps").notNull().default(""),
    evidence: text("evidence").notNull().default(""),
    updatedByAccountId: integer("updated_by_account_id").references(() => accounts.id),
    updatedAt: timestamp("updated_at"),
  },
  (table) => [
    unique("goal_result_unique").on(table.goalTemplateId, table.year, table.period),
  ]
);

export const objectiveStatuses = pgTable(
  "objective_statuses",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    objectiveId: integer("objective_id").notNull().references(() => objectives.id),
    year: integer("year").notNull().default(2025),
    status: objectiveStatusEnum("status").notNull().default("DRAFT"),
    finalizedAt: timestamp("finalized_at"),
    finalizedByAccountId: integer("finalized_by_account_id").references(() => accounts.id),
    reviewedAt: timestamp("reviewed_at"),
    reviewedByAccountId: integer("reviewed_by_account_id").references(() => accounts.id),
    notes: text("notes"),
  },
  (table) => [
    unique("objective_status_unique").on(table.objectiveId, table.year),
  ]
);

export const upsertEntrySchema = z.object({
  status: z.enum(["NAO_INICIADO", "EM_ANDAMENTO", "CONCLUIDO"]),
  resultado: z.string().default(""),
  evidencias: z.string().default(""),
  observacoes: z.string().default(""),
});

export const MAX_OBJECTIVE_NOTES_LENGTH = 10000;

export const documentLinksSchema = z.object({
  pmsUrl: z.string().trim().max(2000).refine(
    (value) => !value || /^https?:\/\//i.test(value),
    "Informe um link válido iniciado por http:// ou https://."
  ),
  pas2026Url: z.string().trim().max(2000).refine(
    (value) => !value || /^https?:\/\//i.test(value),
    "Informe um link válido iniciado por http:// ou https://."
  ),
});

export const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

export const RESULT_PERIODS = ["Q1", "Q2", "Q3", "RAG"] as const;
export type ResultPeriod = typeof RESULT_PERIODS[number];

/**
 * Campos de acompanhamento de cada meta, por período. No formulário e na API
 * eles viajam junto com o resultado, com a chave "<período>.<campo>"
 * (por exemplo "Q1.justificativa"). O resultado continua com a chave "Q1".
 */
export const GOAL_FOLLOW_UP_FIELDS = {
  justificativa: { column: "justification", label: "Justificativa", maxLength: 2000 },
  acoesRealizadas: { column: "actionsDone", label: "Ações realizadas", maxLength: 4000 },
  pendencias: { column: "pendingIssues", label: "Pendências", maxLength: 4000 },
  proximasEtapas: { column: "nextSteps", label: "Próximas etapas", maxLength: 4000 },
  evidencias: { column: "evidence", label: "Evidências / links", maxLength: 4000 },
} as const;
export type GoalFollowUpField = keyof typeof GOAL_FOLLOW_UP_FIELDS;
export type GoalFollowUpColumn = typeof GOAL_FOLLOW_UP_FIELDS[GoalFollowUpField]["column"];
export const GOAL_FOLLOW_UP_FIELD_NAMES = Object.keys(GOAL_FOLLOW_UP_FIELDS) as GoalFollowUpField[];

const RESULT_KEY_PATTERN = new RegExp(
  `^(${RESULT_PERIODS.join("|")})(\\.(${GOAL_FOLLOW_UP_FIELD_NAMES.join("|")}))?$`
);

export function parseResultKey(key: string):
  | { period: ResultPeriod; field: null }
  | { period: ResultPeriod; field: GoalFollowUpField }
  | null {
  const match = RESULT_KEY_PATTERN.exec(key);
  if (!match) return null;
  const period = match[1] as ResultPeriod;
  const field = (match[3] as GoalFollowUpField | undefined) ?? null;
  return field ? { period, field } : { period, field: null };
}

export function followUpKey(period: ResultPeriod, field: GoalFollowUpField) {
  return `${period}.${field}`;
}

export const goalResultUpdateSchema = z.object({
  updates: z.array(z.object({
    goalTemplateId: z.number(),
    results: z.record(
      z.string().regex(RESULT_KEY_PATTERN, "Campo de resultado inválido."),
      z.string().max(4000, "Texto muito longo.")
    ).superRefine((results, ctx) => {
      for (const [key, value] of Object.entries(results)) {
        const parsed = parseResultKey(key);
        if (parsed?.field && value.length > GOAL_FOLLOW_UP_FIELDS[parsed.field].maxLength) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${GOAL_FOLLOW_UP_FIELDS[parsed.field].label}: no máximo ${GOAL_FOLLOW_UP_FIELDS[parsed.field].maxLength} caracteres.`,
          });
        }
      }
    }),
  })),
  notes: z.string().max(MAX_OBJECTIVE_NOTES_LENGTH, "As observações devem ter no máximo 10.000 caracteres.").nullable().optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Senha atual é obrigatória."),
  newPassword: z.string().min(8, "A nova senha deve ter pelo menos 8 caracteres."),
  confirmPassword: z.string().min(1, "Confirmação de senha é obrigatória."),
}).refine((data) => data.newPassword === data.confirmPassword, {
  message: "As senhas não coincidem.",
  path: ["confirmPassword"],
});

export type Directive = typeof directives.$inferSelect;
export type Objective = typeof objectives.$inferSelect;
export type Account = typeof accounts.$inferSelect;
export type Permission = typeof permissions.$inferSelect;
export type Entry = typeof entries.$inferSelect;
export type AuditLogEntry = typeof auditLog.$inferSelect;
export type GoalTemplate = typeof goalTemplates.$inferSelect;
export type GoalResult = typeof goalResults.$inferSelect;
export type ObjectiveStatus = typeof objectiveStatuses.$inferSelect;
export type InsertEntry = Omit<typeof entries.$inferInsert, "id" | "updatedAt">;
export type UpsertEntry = z.infer<typeof upsertEntrySchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type GoalResultUpdate = z.infer<typeof goalResultUpdateSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type DocumentLinksInput = z.infer<typeof documentLinksSchema>;
export type DocumentLink = typeof documentLinks.$inferSelect;
