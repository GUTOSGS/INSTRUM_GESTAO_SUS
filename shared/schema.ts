import { sql } from "drizzle-orm";
import { pgTable, text, varchar, integer, timestamp, pgEnum, unique, jsonb, customType } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import type { SiopsReport } from "./siops";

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
  /** Consulta: vê e exporta tudo, não grava (Auditoria). */
  "VIEWER",
  /** Preenchimento geral: preenche todos os objetivos e vê tudo, sem usuários, senhas e cadastros (Secretário de Saúde). */
  "MANAGER",
]);

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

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
  /** Nome de quem usa ou do setor ("2.2 Saúde Bucal"). */
  displayName: text("display_name").notNull().default(""),
  active: integer("active").notNull().default(1),
  /** 1 = permissões definidas pelo administrador; a carga inicial não mexe mais nelas. */
  managedByAdmin: integer("managed_by_admin").notNull().default(0),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const documentLinks = pgTable("document_links", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  pmsUrl: text("pms_url").notNull().default(""),
  pas2026Url: text("pas_2026_url").notNull().default(""),
  updatedAt: timestamp("updated_at").defaultNow(),
});

/**
 * Cada Programação Anual de Saúde (PAS) é um cadastro: um ano novo não exige
 * mudar o código. As diretrizes da PAS usam o ciclo "PAS_<ano>".
 */
export const pasYears = pgTable("pas_years", {
  year: integer("year").primaryKey(),
  planCycle: text("plan_cycle").notNull(),
  isCurrent: integer("is_current").notNull().default(0),
  documentUrl: text("document_url").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow(),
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
    /** Metas anuais por ano ("2026": "80%"). Substitui as colunas fixas abaixo. */
    annualTargets: jsonb("annual_targets").$type<Record<string, string>>().notNull().default({}),
    /** Colunas antigas, mantidas só para não perder dados já gravados. */
    /** Regras de apuração da meta (vazio = regra automática pela unidade). */
    nature: text("nature"),
    lowerIsBetter: integer("lower_is_better"),
    /** Motivo de "Requer validação" por período ("Q1": "motivo"). */
    validationNotes: jsonb("validation_notes").$type<Record<string, string>>().notNull().default({}),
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
    /**
     * O RAG da PAS tem situação própria: é preenchido depois do RDQA 3, sem
     * reabrir (nem tirar do público) os quadrimestres já finalizados.
     * O ciclo 2021–2025 não usa: lá a situação acima vale também para o RAG.
     */
    ragStatus: objectiveStatusEnum("rag_status").notNull().default("DRAFT"),
    ragFinalizedAt: timestamp("rag_finalized_at"),
    ragFinalizedByAccountId: integer("rag_finalized_by_account_id").references(() => accounts.id),
    ragReviewedAt: timestamp("rag_reviewed_at"),
    ragReviewedByAccountId: integer("rag_reviewed_by_account_id").references(() => accounts.id),
    ragNotes: text("rag_notes"),
  },
  (table) => [
    unique("objective_status_unique").on(table.objectiveId, table.year),
  ]
);

/**
 * Arquivos enviados pelo app. O conteúdo fica no banco (storage "DB") ou num
 * disco permanente (storage "DISK", quando FILES_DIR está definido) ou num
 * armazenamento S3 (storage "S3"; "S3_PENDING" enquanto o envio não termina).
 * Em DISK e S3, disk_name é o nome do arquivo lá.
 */
export const storedFiles = pgTable("stored_files", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  fileName: text("file_name").notNull(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  storage: text("storage").notNull().default("DB"),
  diskName: text("disk_name"),
  content: bytea("content"),
  /** 1 = documento oficial, aberto sem login (PMS e PAS). */
  isPublic: integer("is_public").notNull().default(0),
  uploadedByAccountId: integer("uploaded_by_account_id").references(() => accounts.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Documentos e fotos que comprovam o resultado de uma meta num período. */
export const goalAttachments = pgTable("goal_attachments", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  goalTemplateId: integer("goal_template_id").notNull().references(() => goalTemplates.id),
  year: integer("year").notNull(),
  period: periodEnum("period").notNull(),
  fileId: integer("file_id").notNull().references(() => storedFiles.id),
});

/** Anexo 12 do RREO (saúde) coletado do SIOPS, um registro por município, ano e bimestre. */
export const siopsReports = pgTable(
  "siops_reports",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    ibge: text("ibge").notNull(),
    year: integer("year").notNull(),
    bimester: integer("bimester").notNull(),
    homologatedAt: text("homologated_at"),
    /** "SIOPS" (coleta automática) ou "ARQUIVO" (página do SIOPS importada pelo administrador). */
    source: text("source").notNull().default("SIOPS"),
    data: jsonb("data").$type<SiopsReport>().notNull(),
    fetchedAt: timestamp("fetched_at").notNull().defaultNow(),
  },
  (table) => [
    unique("siops_report_unique").on(table.ibge, table.year, table.bimester),
  ]
);

export const upsertEntrySchema = z.object({
  status: z.enum(["NAO_INICIADO", "EM_ANDAMENTO", "CONCLUIDO"]),
  resultado: z.string().default(""),
  evidencias: z.string().default(""),
  observacoes: z.string().default(""),
});

export const MAX_OBJECTIVE_NOTES_LENGTH = 10000;

/** Link externo ou documento guardado no próprio app. */
const optionalUrl = z.string().trim().max(2000).refine(
  (value) => !value || /^(https?:\/\/|\/documentos\/|\/api\/documentos-oficiais\/)/i.test(value),
  "Informe um link válido iniciado por http:// ou https://."
);

export const documentLinksSchema = z.object({ pmsUrl: optionalUrl });

export const MIN_PAS_YEAR = 2020;
export const MAX_PAS_YEAR = 2099;
export const pasCycleFor = (year: number) => `PAS_${year}`;

/** Ciclo do plano quadrienal a que o ano pertence: 2026 a 2029 -> "2026-2029". */
export function planCycleFor(year: number) {
  const start = 2026 + Math.floor((year - 2026) / 4) * 4;
  return `${start}-${start + 3}`;
}

/** Meta anual de um ano, lendo o cadastro novo e, se vazio, as colunas antigas. */
export function annualTargetFor(
  template: Pick<GoalTemplate, "annualTargets" | "annualTarget2026" | "annualTarget2027">,
  year: number
): string {
  const fromMap = template.annualTargets?.[String(year)];
  if (fromMap && fromMap.trim()) return fromMap;
  if (year === 2026) return template.annualTarget2026 || "";
  if (year === 2027) return template.annualTarget2027 || "";
  return "";
}

export const createPasYearSchema = z.object({
  year: z.number().int().min(MIN_PAS_YEAR).max(MAX_PAS_YEAR),
  copyFromYear: z.number().int().min(MIN_PAS_YEAR).max(MAX_PAS_YEAR).nullable().optional(),
  documentUrl: optionalUrl.optional().default(""),
});

export const updatePasYearSchema = z.object({
  isCurrent: z.boolean().optional(),
  documentUrl: optionalUrl.optional(),
});

export const loginSchema = z.object({
  username: z.string().min(1).max(100),
  password: z.string().min(1).max(200),
});

export const ACCOUNT_ROLES = ["ADMIN", "MANAGER", "EDITOR", "VIEWER"] as const;
export type AccountRole = typeof ACCOUNT_ROLES[number];

const accountFields = {
  displayName: z.string().trim().max(120),
  role: z.enum(ACCOUNT_ROLES),
  /** Objetivos da PAS em foco; o servidor repete a permissão nos outros anos da PAS. */
  objectiveIds: z.array(z.number().int()).max(500),
};

export const createAccountSchema = z.object({
  ...accountFields,
  username: z.string().trim().toLowerCase().regex(
    /^[a-z0-9._-]{3,40}$/,
    "O usuário deve ter de 3 a 40 letras minúsculas, números, ponto, hífen ou sublinhado."
  ),
  password: z.string().min(8, "A senha provisória deve ter pelo menos 8 caracteres."),
});
export const updateAccountSchema = z.object({ ...accountFields, active: z.boolean() }).partial();
export type CreateAccountInput = z.infer<typeof createAccountSchema>;
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;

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
  ragNotes: z.string().max(MAX_OBJECTIVE_NOTES_LENGTH, "As observações devem ter no máximo 10.000 caracteres.").nullable().optional(),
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

/** Situação que vale para um período da PAS: o RAG tem a sua; os RDQAs dividem a do objetivo. */
export function periodStatus(
  status: Partial<Pick<ObjectiveStatus, "status" | "ragStatus">> | null | undefined,
  period: ResultPeriod
) {
  return (period === "RAG" ? status?.ragStatus : status?.status) ?? "DRAFT";
}
/** Quem consulta o ciclo 2021–2025 e o histórico arquivado: administração, Secretário e Auditoria. */
export const canSeeHistory = (role: AccountRole | null | undefined) => role === "ADMIN" || role === "MANAGER" || role === "VIEWER";
/** Quem preenche qualquer objetivo, sem depender da lista de objetivos marcados. */
export const canEditAll = (role: AccountRole | null | undefined) => role === "ADMIN" || role === "MANAGER";
export type InsertEntry = Omit<typeof entries.$inferInsert, "id" | "updatedAt">;
export type UpsertEntry = z.infer<typeof upsertEntrySchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type GoalResultUpdate = z.infer<typeof goalResultUpdateSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type DocumentLinksInput = z.infer<typeof documentLinksSchema>;
export type DocumentLink = typeof documentLinks.$inferSelect;
export type PasYear = typeof pasYears.$inferSelect;
export type SiopsReportRow = typeof siopsReports.$inferSelect;
export type CreatePasYearInput = z.infer<typeof createPasYearSchema>;
export type UpdatePasYearInput = z.infer<typeof updatePasYearSchema>;
