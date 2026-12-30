import type { Express, Request, RequestHandler, Response } from "express";
import { createServer, type Server } from "http";
import { storage, PasYearError } from "./storage";
import { goalResultUpdateSchema, parseResultKey, GOAL_FOLLOW_UP_FIELDS, loginSchema, changePasswordSchema, documentLinksSchema, createPasYearSchema, updatePasYearSchema, pasCycleFor, canEditAll, MAX_OBJECTIVE_NOTES_LENGTH, canSeeHistory, periodStatus, type GoalResult, type GoalTemplate, type ObjectiveStatus, type ResultPeriod } from "@shared/schema";
import type { AttachmentInfo } from "@shared/files";
import { REPORT_YEAR } from "@shared/config";
import bcrypt from "bcrypt";
import { randomUUID } from "node:crypto";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import { seed } from "./seed";
import PDFDocument from "pdfkit";
import ExcelJS from "exceljs";
import { buildQuarterlyActionReportWorkbook } from "./quarterly-action-report";
import { buildDashboardGoals } from "./dashboard";
import { registerFinanceRoutes, startSiopsScheduler } from "./financeiro";
import { ensureSessionTable } from "./db";
import { listAttachments, registerFileRoutes } from "./files";
import { addEvidenceSheets, attachmentUrl, photoLoader, renderGoalEvidence, resultLinks, type GoalEvidence } from "./export-evidence";
import { registerTeamRoutes } from "./team";
import { registerPasExportRoutes } from "./pas-export";
import { registerPresentationRoutes } from "./presentation";
import { deliveredResults, publicObjectiveView } from "./public-view";
import { createAttemptLimiter, endSessions, isGuessablePassword } from "./security";

type ArchivedGoalHistory = Awaited<ReturnType<typeof storage.getArchivedGoalHistory>>;

export function hasInactiveGoalUpdate(
  updates: Array<{ goalTemplateId: number }>,
  activeTemplateIds: Set<number>
) {
  return updates.some((update) => !activeTemplateIds.has(update.goalTemplateId));
}

type GoalUpdateRouteStorage = Pick<
  typeof storage,
  "getObjectiveStatus" | "getGoalTemplatesByObjective" | "upsertGoalResult" |
  "upsertGoalResultFields" | "upsertObjectiveStatus" | "createAuditLog"
>;

type GoalResultStorage = Pick<typeof storage, "upsertGoalResult" | "upsertGoalResultFields">;
type ResultUpdates = Array<{ goalTemplateId: number; results: Record<string, string> }>;

/**
 * Grava resultados e campos de acompanhamento (justificativa, ações
 * realizadas, pendências, próximas etapas, evidências). Chaves "Q1" gravam o
 * resultado; chaves "Q1.justificativa" gravam o campo daquele período.
 */
export async function applyGoalResultUpdates(
  goalStorage: GoalResultStorage,
  updates: ResultUpdates,
  year: number,
  accountId: number
): Promise<GoalResult[]> {
  const saved: GoalResult[] = [];
  for (const update of updates) {
    const patches = new Map<string, Parameters<GoalResultStorage["upsertGoalResultFields"]>[3]>();
    for (const [key, value] of Object.entries(update.results)) {
      const parsed = parseResultKey(key);
      if (!parsed) continue;
      const patch = patches.get(parsed.period) ?? {};
      if (parsed.field) patch[GOAL_FOLLOW_UP_FIELDS[parsed.field].column] = value;
      else patch.resultValue = value;
      patches.set(parsed.period, patch);
    }
    for (const [period, patch] of Array.from(patches.entries())) {
      const typedPeriod = period as "Q1" | "Q2" | "Q3" | "RAG";
      const keys = Object.keys(patch);
      saved.push(
        keys.length === 1 && keys[0] === "resultValue"
          ? await goalStorage.upsertGoalResult(update.goalTemplateId, year, typedPeriod, patch.resultValue ?? "", accountId)
          : await goalStorage.upsertGoalResultFields(update.goalTemplateId, year, typedPeriod, patch, accountId)
      );
    }
  }
  return saved;
}

export function createPasGoalUpdateHandler(
  year: number,
  dependencies: {
    storage: GoalUpdateRouteStorage;
    requireAuth: (req: Request) => Promise<number | null>;
    objectiveExists: (objectiveId: number) => Promise<boolean>;
    canEdit: (accountId: number, objectiveId: number) => Promise<boolean>;
  }
) {
  return async (req: Request, res: Response) => {
    const accountId = await dependencies.requireAuth(req);
    if (!accountId) return res.status(401).json({ message: "Não autenticado." });
    const objectiveId = parseInt(String(req.params.id), 10);
    if (!await dependencies.objectiveExists(objectiveId)) {
      return res.status(404).json({ message: `Objetivo da PAS ${year} não encontrado.` });
    }
    if (!await dependencies.canEdit(accountId, objectiveId)) {
      return res.status(403).json({ message: "Sem permissão para editar este objetivo." });
    }
    const parsed = goalResultUpdateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Dados inválidos." });
    // RDQAs e RAG são finalizados em separado: só trava o que o pedido altera.
    const keys = parsed.data.updates.flatMap((update) => Object.keys(update.results));
    const changesRag = parsed.data.ragNotes !== undefined || keys.some((key) => parseResultKey(key)?.period === "RAG");
    const changesRdqa = parsed.data.notes !== undefined || keys.some((key) => parseResultKey(key)?.period !== "RAG");
    const status = await dependencies.storage.getObjectiveStatus(objectiveId, year);
    if ((changesRdqa || !changesRag) && periodStatus(status, "Q1") !== "DRAFT") {
      return res.status(423).json({ message: "Objetivo finalizado/conferido. Desfaça a finalização para editar." });
    }
    if (changesRag && periodStatus(status, "RAG") !== "DRAFT") {
      return res.status(423).json({ message: "RAG finalizado/conferido. Desfaça a finalização do RAG para editar." });
    }
    const activeTemplateIds = new Set(
      (await dependencies.storage.getGoalTemplatesByObjective(objectiveId, year))
        .map((template) => template.id)
    );
    if (hasInactiveGoalUpdate(parsed.data.updates, activeTemplateIds)) {
      return res.status(423).json({ message: "Metas arquivadas não podem receber novos preenchimentos." });
    }
    await applyGoalResultUpdates(dependencies.storage, parsed.data.updates, year, accountId);
    if (parsed.data.notes !== undefined || parsed.data.ragNotes !== undefined) {
      await dependencies.storage.upsertObjectiveStatus(objectiveId, year, {
        ...(parsed.data.notes !== undefined && { notes: parsed.data.notes }),
        ...(parsed.data.ragNotes !== undefined && { ragNotes: parsed.data.ragNotes }),
      });
    }
    await dependencies.storage.createAuditLog({
      accountId, objectiveId, period: changesRag && !changesRdqa ? "RAG" : "Q1", year,
      action: `UPSERT_PAS_${year}_RESULTS`,
    });
    return res.json({ ok: true, savedAt: new Date().toISOString() });
  };
}

export function mapArchivedGoalHistory(history: ArchivedGoalHistory) {
  return history.map(({ template, results, objective, directive }) => ({
    id: template.id,
    year: template.year,
    cycle: directive.cycle,
    directiveName: directive.name,
    objectiveId: objective.id,
    objectiveCode: objective.code,
    objectiveName: objective.name,
    originalCode: template.metaNo,
    metaDescription: template.metaDescription,
    actions: template.actions,
    monitoringIndicator: template.monitoringIndicator,
    baselineIndicator: template.baselineIndicator,
    planTarget: template.planTarget,
    unitOfMeasure: template.unitOfMeasure,
    archivedAt: template.archivedAt,
    archivedReason: template.archivedReason || (
      directive.cycle === "RDQA_2025"
        ? "Resultado preenchido no ciclo histórico 2021–2025."
        : template.year === 2026 && template.orderNum >= 0
          ? "Resultado da PAS 2026 recuperado e associado à meta atual."
          : "Meta arquivada durante sincronização anterior."
    ),
    results: results.map((result) => ({
      period: result.period,
      resultValue: result.resultValue,
      updatedAt: result.updatedAt,
    })),
  }));
}

export function renderArchivedGoalHistoryTxt(
  history: ArchivedGoalHistory,
  reportYear?: number,
  exportedAt = new Date()
) {
  const sanitize = (value: string | null | undefined) =>
    (value || "").replace(/[\n\r\t]/g, " ");
  const periods = ["Q1", "Q2", "Q3", "RAG"] as const;
  const lines = [
    "HISTÓRICO DE RESULTADOS PREENCHIDOS",
    `Escopo: ${reportYear || "Todos os ciclos"}`,
    `Data/Hora da exportação: ${exportedAt.toISOString()}`,
    "",
    [
      "Ciclo", "Ano", "Diretriz", "Código do objetivo", "Objetivo",
      "Código original", "Descrição da meta", "Ações", "Indicador",
      "Linha-base", "Meta do plano", "Unidade", "Motivo do arquivamento",
      "Data do arquivamento", ...periods,
    ].join("\t"),
  ];

  for (const { template, results, objective, directive } of history) {
    const resultByPeriod = (period: typeof periods[number]) =>
      results.find((result) => result.period === period)?.resultValue || "";
    lines.push([
      sanitize(directive.cycle), String(template.year), sanitize(directive.name),
      sanitize(objective.code), sanitize(objective.name), sanitize(template.metaNo),
      sanitize(template.metaDescription), sanitize(template.actions),
      sanitize(template.monitoringIndicator), sanitize(template.baselineIndicator),
      sanitize(template.planTarget), sanitize(template.unitOfMeasure),
      sanitize(template.archivedReason || (
        directive.cycle === "RDQA_2025"
          ? "Resultado preenchido no ciclo histórico 2021–2025."
          : template.year === 2026 && template.orderNum >= 0
            ? "Resultado da PAS 2026 recuperado e associado à meta atual."
            : "Meta arquivada durante sincronização anterior."
      )),
      template.archivedAt?.toISOString() || "",
      ...periods.map((period) => sanitize(resultByPeriod(period))),
    ].join("\t"));
  }
  return lines.join("\n");
}

function styleExportWorksheet(
  worksheet: ExcelJS.Worksheet,
  columnWidths: number[]
) {
  const header = worksheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF004552" },
  };
  header.alignment = { vertical: "middle", wrapText: true };
  header.height = 32;
  worksheet.columns.forEach((column, index) => {
    column.width = columnWidths[index] ?? 22;
  });
  worksheet.views = [{ state: "frozen", ySplit: 1 }];
  if (worksheet.columnCount > 0 && worksheet.rowCount > 0) {
    worksheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: worksheet.columnCount },
    };
  }
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber > 1) row.alignment = { vertical: "top", wrapText: true };
  });
}

export function renderArchivedGoalHistoryWorkbook(
  history: ArchivedGoalHistory,
  created = new Date()
) {
  const periods = ["Q1", "Q2", "Q3", "RAG"] as const;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "SEMUS Varginha";
  workbook.created = created;
  const worksheet = workbook.addWorksheet("Histórico arquivado");
  worksheet.addRow([
    "Ciclo", "Ano", "Diretriz", "Código do objetivo", "Objetivo",
    "Código original", "Descrição da meta", "Ações", "Indicador",
    "Linha-base", "Meta do plano", "Unidade", "Motivo do arquivamento",
    "Data do arquivamento", ...periods,
  ]);

  for (const { template, results, objective, directive } of history) {
    const resultByPeriod = (period: typeof periods[number]) =>
      results.find((result) => result.period === period)?.resultValue || "";
    worksheet.addRow([
      directive.cycle,
      template.year,
      directive.name,
      objective.code,
      objective.name,
      template.metaNo || "",
      template.metaDescription,
      template.actions,
      template.monitoringIndicator,
      template.baselineIndicator,
      template.planTarget,
      template.unitOfMeasure,
      template.archivedReason || (
        directive.cycle === "RDQA_2025"
          ? "Resultado preenchido no ciclo histórico 2021–2025."
          : template.year === 2026 && template.orderNum >= 0
            ? "Resultado da PAS 2026 recuperado e associado à meta atual."
            : "Meta arquivada durante sincronização anterior."
      ),
      template.archivedAt || "",
      ...periods.map(resultByPeriod),
    ]);
  }
  styleExportWorksheet(worksheet, [
    18, 10, 28, 18, 32, 18, 52, 52, 40, 24, 24, 16, 48, 22, 28, 28, 28, 28,
  ]);
  worksheet.getColumn(14).numFmt = "dd/mm/yyyy hh:mm";
  return workbook;
}

async function sendExcelWorkbook(
  res: Response,
  workbook: ExcelJS.Workbook,
  filename: string
) {
  const content = await workbook.xlsx.writeBuffer();
  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  );
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  return res.send(Buffer.from(content));
}

declare module "express-session" {
  interface SessionData {
    accountId?: number;
  }
}

async function getAuthAccount(req: any) {
  if (!req.session.accountId) return null;
  return storage.getAccountById(req.session.accountId);
}

export function getSessionSecret(env: NodeJS.ProcessEnv = process.env): string {
  const secret = env.SESSION_SECRET?.trim();
  if (secret && secret.length >= 32) return secret;
  if (env.NODE_ENV === "production") {
    throw new Error(
      "SESSION_SECRET ausente ou com menos de 32 caracteres. Configure essa variável na hospedagem."
    );
  }
  if (secret) return secret;
  return `dev-only-${Math.random().toString(36).slice(2)}-${Date.now()}`;
}

async function requireAuth(req: any): Promise<number | null> {
  return req.session.accountId || null;
}

async function canEditObjective(accountId: number, objectiveId: number): Promise<boolean> {
  const account = await storage.getAccountById(accountId);
  if (!account || account.role === "VIEWER") return false;
  if (canEditAll(account.role)) return true;
  const perms = await storage.getPermissionsByAccountId(accountId);
  return perms.some((p) => p.objectiveId === objectiveId);
}

/** Ano pedido nos relatórios: o ciclo histórico (2025) ou uma PAS cadastrada. */
async function getAdminReportYear(value: unknown): Promise<number> {
  const year = Number(value);
  if (year === REPORT_YEAR) return year;
  if (Number.isInteger(year) && await storage.getPasYear(year)) return year;
  return REPORT_YEAR;
}

function getCycleForReportYear(year: number): string | undefined {
  return year === REPORT_YEAR ? undefined : pasCycleFor(year);
}

/**
 * Dados da exportação administrativa. Na PAS, o RAG segue a situação dele: sem
 * "incluir rascunhos", RAG não finalizado sai em branco; exportando só o RAG, a
 * situação e as observações são as do RAG.
 */
async function loadAdminExport(year: number, includeDraft: boolean, period?: string) {
  const [tree, statuses, allTemplates, results] = await Promise.all([
    storage.getDirectivesWithObjectives(getCycleForReportYear(year)),
    storage.getAllObjectiveStatuses(year),
    storage.getAllGoalTemplatesForYear(year),
    storage.getAllGoalResultsForYear(year),
  ]);
  if (year === REPORT_YEAR) return { tree, allStatuses: statuses, allTemplates, allResults: results, allAttachments: [] };
  const ragDone = new Set(statuses.filter((item) => item.ragStatus !== "DRAFT").map((item) => item.objectiveId));
  const ragTemplates = new Set(allTemplates.filter((item) => ragDone.has(item.objectiveId)).map((item) => item.id));
  const included = <T extends { period: string; goalTemplateId: number }>(items: T[]) =>
    includeDraft ? items : items.filter((item) => item.period !== "RAG" || ragTemplates.has(item.goalTemplateId));
  return {
    tree,
    allTemplates,
    allStatuses: period === "RAG"
      ? statuses.map((item) => ({ ...item, status: item.ragStatus, notes: item.ragNotes }))
      : statuses,
    allResults: included(results),
    allAttachments: included(await listAttachments(allTemplates.map((item) => item.id), year)),
  };
}

const siteUrl = (req: Request) => `${req.protocol}://${req.get("host")}`;

/** Metas de um objetivo com resultados e anexos, para as fotos e os links da exportação. */
function goalEvidence(objective: string, templates: GoalTemplate[], results: GoalResult[], attachments: AttachmentInfo[]): GoalEvidence[] {
  return templates.map((template) => ({
    objective, template,
    results: results.filter((item) => item.goalTemplateId === template.id),
    attachments: attachments.filter((item) => item.goalTemplateId === template.id),
  }));
}

/** Lê o ano de "/api/pas-<ano>/..." e confere se a PAS está cadastrada. */
async function resolvePasYear(req: Request, res: Response): Promise<number | null> {
  const year = Number(req.params.year);
  if (!Number.isInteger(year) || !await storage.getPasYear(year)) {
    res.status(404).json({ message: "PAS não cadastrada." });
    return null;
  }
  return year;
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  await ensureSessionTable();
  await seed();

  const PgStore = connectPgSimple(session);
  app.use(
    session({
      store: new PgStore({
        conString: process.env.DATABASE_URL,
        // A tabela é criada por ensureSessionTable(); o pacote não acha o
        // table.sql dele dentro do build de produção.
        createTableIfMissing: false,
      }),
      secret: getSessionSecret(),
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        maxAge: 24 * 60 * 60 * 1000,
        sameSite: "lax",
      },
      proxy: process.env.NODE_ENV === "production",
    })
  );

  // Quem ainda usa a senha inicial (ou teve a senha resetada) precisa trocá-la
  // antes de gravar qualquer dado. Leitura continua liberada.
  app.use("/api", async (req, res, next) => {
    if (!req.session.accountId) return next();
    const account = await storage.getAccountById(req.session.accountId);
    // Conta desativada pelo administrador: a sessão aberta deixa de valer.
    if (!account || account.active !== 1) {
      delete req.session.accountId;
      return next();
    }
    if (req.method === "GET" || req.path.startsWith("/auth/")) return next();
    if (account.mustChangePassword === 1) {
      return res.status(428).json({
        message: "Troque sua senha antes de continuar. Use a opção Trocar senha.",
        mustChangePassword: true,
      });
    }
    return next();
  });

  // Por usuário e endereço, para quem erra a senha não travar o acesso dos outros;
  // e um teto por usuário, contra tentativas vindas de muitos endereços.
  const loginByAddress = createAttemptLimiter(10);
  const loginByUser = createAttemptLimiter(100);
  const passwordChecks = createAttemptLimiter(10);
  const TOO_MANY = "Muitas tentativas. Aguarde 15 minutos e tente de novo.";
  // Conferido quando o usuário não existe, para o tempo de resposta não revelar isso.
  const unknownUserHash = await bcrypt.hash(randomUUID(), 10);

  app.post("/api/auth/login", async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Usuário e senha são obrigatórios." });
    }

    const userKey = parsed.data.username.toLowerCase();
    const addressKey = `${userKey}|${req.ip}`;
    if (!loginByAddress.take(addressKey) || !loginByUser.take(userKey)) {
      console.warn(`Login bloqueado por excesso de tentativas: ${JSON.stringify(userKey)} de ${req.ip}`);
      return res.status(429).json({ message: TOO_MANY });
    }

    const account = await storage.getAccountByUsername(parsed.data.username);
    const valid = await bcrypt.compare(parsed.data.password, account?.passwordHash ?? unknownUserHash);
    if (!account || !valid) {
      return res.status(401).json({ message: "Credenciais inválidas." });
    }
    if (account.active !== 1) {
      return res.status(403).json({ message: "Este usuário foi desativado. Fale com o administrador." });
    }

    if (isGuessablePassword(account.username, parsed.data.password)) {
      return res.status(403).json({ message: "A senha inicial igual ao nome de usuário não vale mais. Peça ao administrador para resetar a sua senha." });
    }

    loginByAddress.clear(addressKey);
    loginByUser.clear(userKey);
    // Sessão nova a cada entrada: um identificador antigo não herda o acesso.
    await new Promise<void>((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
    req.session.accountId = account.id;
    await storage.createAuditLog({ accountId: account.id, action: "LOGIN" });
    const perms = await storage.getPermissionsByAccountId(account.id);
    return res.json({
      id: account.id,
      username: account.username,
      displayName: account.displayName,
      role: account.role,
      permissions: perms.map((p) => p.objectiveId),
      mustChangePassword: account.mustChangePassword === 1,
    });
  });

  app.post("/api/auth/logout", (req, res) => {
    req.session.destroy(() => {
      res.clearCookie("connect.sid");
      return res.json({ ok: true });
    });
  });

  app.get("/api/me", async (req, res) => {
    if (!req.session.accountId) {
      return res.status(401).json({ message: "Não autenticado." });
    }
    const account = await storage.getAccountById(req.session.accountId);
    if (!account) {
      return res.status(401).json({ message: "Conta não encontrada." });
    }
    const perms = await storage.getPermissionsByAccountId(account.id);
    return res.json({
      id: account.id,
      username: account.username,
      displayName: account.displayName,
      role: account.role,
      permissions: perms.map((p) => p.objectiveId),
      mustChangePassword: account.mustChangePassword === 1,
    });
  });

  app.post("/api/auth/change-password", async (req, res) => {
    if (!req.session.accountId) {
      return res.status(401).json({ message: "Não autenticado." });
    }

    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      const errors = parsed.error.flatten();
      const msg = Object.values(errors.fieldErrors).flat().join(" ") || Object.values(errors.formErrors).flat().join(" ") || "Dados inválidos.";
      return res.status(400).json({ message: msg });
    }

    const account = await storage.getAccountById(req.session.accountId);
    if (!account) {
      return res.status(401).json({ message: "Conta não encontrada." });
    }

    const checkKey = String(account.id);
    if (!passwordChecks.take(checkKey)) return res.status(429).json({ message: TOO_MANY });
    const validCurrent = await bcrypt.compare(parsed.data.currentPassword, account.passwordHash);
    if (!validCurrent) {
      return res.status(400).json({ message: "Senha atual incorreta." });
    }

    passwordChecks.clear(checkKey);
    if (isGuessablePassword(account.username, parsed.data.newPassword)) {
      return res.status(400).json({ message: "A senha não pode ser igual ao nome de usuário." });
    }

    const sameAsCurrent = await bcrypt.compare(parsed.data.newPassword, account.passwordHash);
    if (sameAsCurrent) {
      return res.status(400).json({ message: "A nova senha não pode ser igual à senha atual." });
    }

    const newHash = await bcrypt.hash(parsed.data.newPassword, 10);
    await storage.updateAccountPassword(account.id, newHash);
    // Quem estava com a senha antiga em outro aparelho precisa entrar de novo.
    await endSessions(account.id, req.sessionID);

    await storage.createAuditLog({
      accountId: account.id,
      action: "CHANGE_PASSWORD",
    });

    return res.json({ ok: true });
  });

  app.post("/api/admin/reset-password", async (req, res) => {
    if (!req.session.accountId) {
      return res.status(401).json({ message: "Não autenticado." });
    }
    const adminAccount = await storage.getAccountById(req.session.accountId);
    if (!adminAccount || adminAccount.role !== "ADMIN") {
      return res.status(403).json({ message: "Acesso negado." });
    }

    const { accountId, newPassword } = req.body;
    if (!accountId || typeof accountId !== "number") {
      return res.status(400).json({ message: "ID da conta é obrigatório." });
    }
    if (!newPassword || typeof newPassword !== "string" || newPassword.length < 8) {
      return res.status(400).json({ message: "A nova senha deve ter pelo menos 8 caracteres." });
    }

    const target = await storage.getAccountById(accountId);
    if (!target) {
      return res.status(404).json({ message: "Conta não encontrada." });
    }

    if (isGuessablePassword(target.username, newPassword)) {
      return res.status(400).json({ message: "A senha não pode ser igual ao nome de usuário." });
    }

    const hash = await bcrypt.hash(newPassword, 10);
    await storage.resetAccountPassword(accountId, hash);
    await endSessions(accountId, accountId === adminAccount.id ? req.sessionID : "");

    await storage.createAuditLog({
      accountId: adminAccount.id,
      action: "ADMIN_RESET_PASSWORD",
    });

    return res.json({ ok: true });
  });

  app.get("/api/document-links", async (_req, res) => {
    return res.json(await storage.getDocumentLinks());
  });

  app.put("/api/admin/document-links", async (req, res) => {
    if (!req.session.accountId) {
      return res.status(401).json({ message: "Não autenticado." });
    }
    const account = await storage.getAccountById(req.session.accountId);
    if (!account || account.role !== "ADMIN") {
      return res.status(403).json({ message: "Acesso negado." });
    }
    const parsed = documentLinksSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message || "Links inválidos." });
    }

    const links = await storage.upsertDocumentLinks(parsed.data);
    await storage.createAuditLog({
      accountId: account.id,
      action: "UPDATE_OFFICIAL_DOCUMENT_LINKS",
    });
    return res.json({ pmsUrl: links.pmsUrl });
  });

  // Ciclo 2021–2025 (rotas sem ano): só administração, Secretário e Auditoria.
  const historyOnly: RequestHandler = async (req, res, next) => {
    const account = await getAuthAccount(req);
    if (!account) return res.status(401).json({ message: "Não autenticado." });
    if (!canSeeHistory(account.role)) return res.status(403).json({ message: "O ciclo 2021–2025 é restrito à administração, ao Secretário de Saúde e à Auditoria." });
    return next();
  };
  app.use(["/api/directives", "/api/objectives", "/api/admin/archived-goals", "/api/admin/export/archived"], historyOnly);

  app.get("/api/directives", async (req, res) => {
    const tree = await storage.getDirectivesWithObjectives();
    let editableObjectiveIds: number[] = [];
    let editsAll = false;

    if (req.session.accountId) {
      const account = await storage.getAccountById(req.session.accountId);
      editsAll = canEditAll(account?.role);
      const perms = await storage.getPermissionsByAccountId(req.session.accountId);
      editableObjectiveIds = perms.map((p) => p.objectiveId);
    }

    const result = tree.map((d) => ({
      ...d,
      objectives: d.objectives.map((o) => ({
        ...o,
        canEdit: editsAll || editableObjectiveIds.includes(o.id),
      })),
    }));

    return res.json(result);
  });

  // Anos da PAS: cada ano é um cadastro. Rotas genéricas "/api/pas-<ano>/...".
  app.get("/api/pas-years", async (_req, res) => {
    const years = await storage.getPasYears();
    return res.json(years.map(({ year, planCycle, isCurrent, documentUrl }) => ({
      year, planCycle, isCurrent: isCurrent === 1, documentUrl,
    })));
  });

  const requireAdminAccount = async (req: Request, res: Response) => {
    const accountId = await requireAuth(req);
    if (!accountId) { res.status(401).json({ message: "Não autenticado." }); return null; }
    const account = await storage.getAccountById(accountId);
    if (!account || account.role !== "ADMIN") { res.status(403).json({ message: "Acesso restrito a administradores." }); return null; }
    return account;
  };

  app.post("/api/admin/pas-years", async (req, res) => {
    const account = await requireAdminAccount(req, res);
    if (!account) return;
    const parsed = createPasYearSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message || "Dados inválidos." });
    try {
      const { pasYear, copied } = await storage.createPasYear(parsed.data);
      await storage.createAuditLog({
        accountId: account.id,
        year: pasYear.year,
        action: "CREATE_PAS_YEAR",
        details: JSON.stringify({ copyFromYear: parsed.data.copyFromYear ?? null, ...copied }),
      });
      return res.status(201).json({ year: pasYear.year, planCycle: pasYear.planCycle, isCurrent: pasYear.isCurrent === 1, documentUrl: pasYear.documentUrl, copied });
    } catch (error) {
      if (error instanceof PasYearError) return res.status(error.status).json({ message: error.message });
      throw error;
    }
  });

  app.patch("/api/admin/pas-years/:year", async (req, res) => {
    const account = await requireAdminAccount(req, res);
    if (!account) return;
    const parsed = updatePasYearSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message || "Dados inválidos." });
    const updated = await storage.updatePasYear(Number(req.params.year), parsed.data);
    if (!updated) return res.status(404).json({ message: "PAS não cadastrada." });
    await storage.createAuditLog({ accountId: account.id, year: updated.year, action: "UPDATE_PAS_YEAR", details: JSON.stringify(parsed.data) });
    return res.json({ year: updated.year, planCycle: updated.planCycle, isCurrent: updated.isCurrent === 1, documentUrl: updated.documentUrl });
  });

  const getPasObjective = async (year: number, objectiveId: number) => {
    const tree = await storage.getDirectivesWithObjectives(pasCycleFor(year));
    return tree.flatMap((directive) => directive.objectives).find((objective) => objective.id === objectiveId);
  };

  registerTeamRoutes(app, { requireAdminAccount });
  registerFileRoutes(app, {
    requireAdminAccount,
    resolvePasYear,
    objectiveExists: async (year, objectiveId) => Boolean(await getPasObjective(year, objectiveId)),
    canEdit: canEditObjective,
  });
  registerPasExportRoutes(app, { resolvePasYear });
  registerPresentationRoutes(app, { resolvePasYear });

  app.get("/api/pas-:year/directives", async (req, res) => {
    const year = await resolvePasYear(req, res);
    if (year === null) return;
    const tree = await storage.getDirectivesWithObjectives(pasCycleFor(year));
    let editableObjectiveIds: number[] = [];
    let editsAll = false;
    if (req.session.accountId) {
      const account = await storage.getAccountById(req.session.accountId);
      editsAll = canEditAll(account?.role);
      const permissions = await storage.getPermissionsByAccountId(req.session.accountId);
      editableObjectiveIds = permissions.map((permission) => permission.objectiveId);
    }
    return res.json(tree.map((directive) => ({
      ...directive,
      objectives: directive.objectives.map((objective) => ({
        ...objective,
        canEdit: editsAll || editableObjectiveIds.includes(objective.id),
      })),
    })));
  });

  app.get("/api/pas-:year/objectives/:id/goals", async (req, res) => {
    const year = await resolvePasYear(req, res);
    if (year === null) return;
    const objectiveId = parseInt(req.params.id, 10);
    if (!await getPasObjective(year, objectiveId)) return res.status(404).json({ message: `Objetivo da PAS ${year} não encontrado.` });
    const templates = await storage.getGoalTemplatesByObjective(objectiveId, year);
    const results = await storage.getGoalResultsByObjective(objectiveId, year);
    const objectiveStatus = await storage.getObjectiveStatus(objectiveId, year);
    const canEdit = req.session.accountId ? await canEditObjective(req.session.accountId, objectiveId) : false;
    return res.json({
      canEdit,
      ...publicObjectiveView(Boolean(req.session.accountId), {
        templates, results,
        objectiveStatus: objectiveStatus
          ? { status: objectiveStatus.status, finalizedAt: objectiveStatus.finalizedAt, reviewedAt: objectiveStatus.reviewedAt, notes: objectiveStatus.notes, ragStatus: objectiveStatus.ragStatus, ragNotes: objectiveStatus.ragNotes }
          : { status: "DRAFT", finalizedAt: null, reviewedAt: null, notes: null, ragStatus: "DRAFT", ragNotes: null },
      }, deliveredResults(year)),
    });
  });

  // Situação financeira (SIOPS, Anexo 12 do RREO).
  registerFinanceRoutes(app, {
    requireAdminAccount,
    audit: async (accountId, year, action, details) => {
      await storage.createAuditLog({ accountId, year, action, details: JSON.stringify(details) });
    },
  });
  startSiopsScheduler();

  // Painel interativo: todas as metas do ano, já classificadas por período.
  app.get("/api/pas-:year/dashboard", async (req, res) => {
    const year = await resolvePasYear(req, res);
    if (year === null) return;
    const [tree, templates, results, statuses] = await Promise.all([
      storage.getDirectivesWithObjectives(pasCycleFor(year)),
      storage.getAllGoalTemplatesForYear(year),
      storage.getAllGoalResultsForYear(year),
      storage.getAllObjectiveStatuses(year),
    ]);
    const goals = buildDashboardGoals(tree, templates, results, statuses, year, Boolean(req.session.accountId));
    res.setHeader("Cache-Control", "no-store");
    return res.json({ year, generatedAt: new Date().toISOString(), goals });
  });

  app.put("/api/pas-:year/objectives/:id/goals", async (req, res) => {
    const year = await resolvePasYear(req, res);
    if (year === null) return;
    return createPasGoalUpdateHandler(year, {
      storage,
      requireAuth,
      objectiveExists: async (objectiveId) => Boolean(await getPasObjective(year, objectiveId)),
      canEdit: canEditObjective,
    })(req, res);
  });

  // Finalizar, desfazer e conferir: os RDQAs em ".../finalize", o RAG em ".../rag/finalize".
  for (const scope of ["", "rag/"] as const) {
    for (const [action, status] of [["finalize", "FINALIZED"], ["unfinalize", "DRAFT"], ["review", "REVIEWED"]] as const) {
      app.post(`/api/pas-:year/objectives/:id/${scope}${action}`, async (req, res) => {
        const year = await resolvePasYear(req, res);
        if (year === null) return;
        const accountId = await requireAuth(req);
        if (!accountId) return res.status(401).json({ message: "Não autenticado." });
        const objectiveId = parseInt(String(req.params.id), 10);
        if (!await getPasObjective(year, objectiveId)) return res.status(404).json({ message: `Objetivo da PAS ${year} não encontrado.` });
        if (!await canEditObjective(accountId, objectiveId)) return res.status(403).json({ message: "Sem permissão." });
        const period = scope ? "RAG" : "Q1";
        const existing = await storage.getObjectiveStatus(objectiveId, year);
        if (action === "review" && periodStatus(existing, period) !== "FINALIZED") {
          return res.status(400).json({ message: `O ${scope ? "RAG" : "objetivo"} precisa estar finalizado para ser conferido.` });
        }
        const finalized = status === "FINALIZED" ? { at: new Date(), by: accountId } : { at: null, by: null };
        const reviewed = status === "REVIEWED" ? { at: new Date(), by: accountId } : { at: null, by: null };
        const update: Partial<ObjectiveStatus> = scope
          ? {
              ragStatus: status, ragReviewedAt: reviewed.at, ragReviewedByAccountId: reviewed.by,
              ...(status !== "REVIEWED" && { ragFinalizedAt: finalized.at, ragFinalizedByAccountId: finalized.by }),
            }
          : {
              status, reviewedAt: reviewed.at, reviewedByAccountId: reviewed.by,
              ...(status !== "REVIEWED" && { finalizedAt: finalized.at, finalizedByAccountId: finalized.by }),
            };
        const saved = await storage.upsertObjectiveStatus(objectiveId, year, update);
        await storage.createAuditLog({ accountId, objectiveId, period, year, action: `PAS_${year}_${action.toUpperCase()}_${scope ? "RAG" : "OBJECTIVE"}` });
        return res.json({ status: periodStatus(saved, period) });
      });
    }
  }

  app.get("/api/objectives/:id/goals", async (req, res) => {
    const objectiveId = parseInt(req.params.id, 10);

    const objective = await storage.getObjectiveById(objectiveId);
    if (!objective) {
      return res.status(404).json({ message: "Objetivo não encontrado." });
    }

    const templates = await storage.getGoalTemplatesByObjective(objectiveId, REPORT_YEAR);
    const results = await storage.getGoalResultsByObjective(objectiveId, REPORT_YEAR);
    const objStatus = await storage.getObjectiveStatus(objectiveId, REPORT_YEAR);

    let canEdit = false;
    if (req.session.accountId) {
      canEdit = await canEditObjective(req.session.accountId, objectiveId);
    }

    return res.json({
      canEdit,
      templates,
      results,
      objectiveStatus: {
        status: objStatus?.status ?? "DRAFT",
        finalizedAt: objStatus?.finalizedAt ?? null,
        reviewedAt: objStatus?.reviewedAt ?? null,
        notes: objStatus?.notes ?? null,
      },
    });
  });

  app.put("/api/objectives/:id/goals", async (req, res) => {
    if (!req.session.accountId) {
      return res.status(401).json({ message: "Não autenticado." });
    }

    const objectiveId = parseInt(req.params.id, 10);

    const objStatus = await storage.getObjectiveStatus(objectiveId, REPORT_YEAR);
    if (objStatus && objStatus.status !== "DRAFT") {
      return res.status(423).json({ message: "Objetivo finalizado/conferido. Desfaça a finalização para editar." });
    }

    const hasPermission = await canEditObjective(req.session.accountId, objectiveId);
    if (!hasPermission) {
      return res.status(403).json({ message: "Sem permissão para editar este objetivo." });
    }

    const parsed = goalResultUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Dados inválidos.", errors: parsed.error.flatten() });
    }

    const activeTemplateIds = new Set(
      (await storage.getGoalTemplatesByObjective(objectiveId, REPORT_YEAR)).map((template) => template.id)
    );
    if (hasInactiveGoalUpdate(parsed.data.updates, activeTemplateIds)) {
      return res.status(423).json({ message: "Metas arquivadas não podem receber novos preenchimentos." });
    }

    const savedResults = await applyGoalResultUpdates(
      storage, parsed.data.updates, REPORT_YEAR, req.session.accountId
    );

    if (parsed.data.notes !== undefined) {
      await storage.upsertObjectiveStatus(objectiveId, REPORT_YEAR, {
        notes: parsed.data.notes ?? null,
      });
    }

    await storage.createAuditLog({
      accountId: req.session.accountId,
      objectiveId,
      period: "Q1",
      year: REPORT_YEAR,
      action: "UPSERT_GOAL_RESULTS",
      details: JSON.stringify({ count: savedResults.length, hasNotes: parsed.data.notes !== undefined }),
    });

    return res.json({ ok: true, savedAt: new Date().toISOString(), updatedCount: savedResults.length });
  });

  app.put("/api/objectives/:id/notes", async (req, res) => {
    if (!req.session.accountId) {
      return res.status(401).json({ message: "Não autenticado." });
    }

    const objectiveId = parseInt(req.params.id, 10);

    const objStatus = await storage.getObjectiveStatus(objectiveId, REPORT_YEAR);
    if (objStatus && objStatus.status !== "DRAFT") {
      return res.status(423).json({ message: "Objetivo finalizado/conferido. Desfaça a finalização para editar." });
    }

    const hasPermission = await canEditObjective(req.session.accountId, objectiveId);
    if (!hasPermission) {
      return res.status(403).json({ message: "Sem permissão para editar este objetivo." });
    }

    const notes = req.body.notes ?? null;
    if (notes !== null && (typeof notes !== "string" || notes.length > MAX_OBJECTIVE_NOTES_LENGTH)) {
      return res.status(400).json({ message: `As observações devem ter no máximo ${MAX_OBJECTIVE_NOTES_LENGTH.toLocaleString("pt-BR")} caracteres.` });
    }
    const updated = await storage.upsertObjectiveStatus(objectiveId, REPORT_YEAR, { notes });

    return res.json({ notes: updated.notes });
  });

  app.get("/api/objectives/:id/status", async (req, res) => {
    const objectiveId = parseInt(req.params.id, 10);
    const objStatus = await storage.getObjectiveStatus(objectiveId, REPORT_YEAR);
    return res.json(objStatus ? {
      year: REPORT_YEAR,
      status: objStatus.status,
      finalizedAt: objStatus.finalizedAt,
      reviewedAt: objStatus.reviewedAt,
      notes: objStatus.notes,
    } : {
      year: REPORT_YEAR,
      status: "DRAFT",
      finalizedAt: null,
      reviewedAt: null,
      notes: null,
    });
  });

  app.post("/api/objectives/:id/finalize", async (req, res) => {
    const objectiveId = parseInt(req.params.id, 10);
    const accountId = await requireAuth(req);
    if (!accountId) return res.status(401).json({ message: "Não autenticado." });

    const hasPermission = await canEditObjective(accountId, objectiveId);
    if (!hasPermission) return res.status(403).json({ message: "Sem permissão." });

    const existing = await storage.getObjectiveStatus(objectiveId, REPORT_YEAR);
    if (existing && (existing.status === "FINALIZED" || existing.status === "REVIEWED")) {
      return res.json({ status: existing.status, message: "Já finalizado." });
    }

    const updated = await storage.upsertObjectiveStatus(objectiveId, REPORT_YEAR, {
      status: "FINALIZED",
      finalizedAt: new Date(),
      finalizedByAccountId: accountId,
      reviewedAt: null,
      reviewedByAccountId: null,
    });

    await storage.createAuditLog({
      accountId,
      objectiveId,
      period: "Q1",
      year: REPORT_YEAR,
      action: "FINALIZE_OBJECTIVE",
    });

    return res.json({ status: updated.status, finalizedAt: updated.finalizedAt });
  });

  app.post("/api/objectives/:id/unfinalize", async (req, res) => {
    const objectiveId = parseInt(req.params.id, 10);
    const accountId = await requireAuth(req);
    if (!accountId) return res.status(401).json({ message: "Não autenticado." });

    const hasPermission = await canEditObjective(accountId, objectiveId);
    if (!hasPermission) return res.status(403).json({ message: "Sem permissão." });

    const updated = await storage.upsertObjectiveStatus(objectiveId, REPORT_YEAR, {
      status: "DRAFT",
      finalizedAt: null,
      finalizedByAccountId: null,
      reviewedAt: null,
      reviewedByAccountId: null,
    });

    await storage.createAuditLog({
      accountId,
      objectiveId,
      period: "Q1",
      year: REPORT_YEAR,
      action: "UNFINALIZE_OBJECTIVE",
    });

    return res.json({ status: updated.status });
  });

  app.post("/api/objectives/:id/review", async (req, res) => {
    const objectiveId = parseInt(req.params.id, 10);
    const accountId = await requireAuth(req);
    if (!accountId) return res.status(401).json({ message: "Não autenticado." });

    const hasPermission = await canEditObjective(accountId, objectiveId);
    if (!hasPermission) return res.status(403).json({ message: "Sem permissão." });

    const existing = await storage.getObjectiveStatus(objectiveId, REPORT_YEAR);
    if (!existing || existing.status !== "FINALIZED") {
      return res.status(400).json({ message: "O objetivo precisa estar finalizado para ser conferido." });
    }

    const updated = await storage.upsertObjectiveStatus(objectiveId, REPORT_YEAR, {
      status: "REVIEWED",
      reviewedAt: new Date(),
      reviewedByAccountId: accountId,
    });

    await storage.createAuditLog({
      accountId,
      objectiveId,
      period: "Q1",
      year: REPORT_YEAR,
      action: "REVIEW_OBJECTIVE",
    });

    return res.json({ status: updated.status, reviewedAt: updated.reviewedAt });
  });

  app.get("/api/objectives/:id/export/txt", async (req, res) => {
    const objectiveId = parseInt(req.params.id, 10);
    const accountId = await requireAuth(req);
    if (!accountId) return res.status(401).json({ message: "Não autenticado." });

    const hasPermission = await canEditObjective(accountId, objectiveId);
    if (!hasPermission) return res.status(403).json({ message: "Sem permissão." });

    const objStatus = await storage.getObjectiveStatus(objectiveId, REPORT_YEAR);
    if (!objStatus || objStatus.status === "DRAFT") {
      return res.status(400).json({ message: "Finalize o objetivo para exportar." });
    }

    const objective = await storage.getObjectiveById(objectiveId);
    if (!objective) return res.status(404).json({ message: "Objetivo não encontrado." });
    const directive = await storage.getDirectiveForObjective(objectiveId);
    const templates = await storage.getGoalTemplatesByObjective(objectiveId, REPORT_YEAR);
    const results = await storage.getGoalResultsByObjective(objectiveId, REPORT_YEAR);

    const statusLabel = objStatus.status === "FINALIZED" ? "FINALIZADO" : "CONFERIDO";
    const slug = objective.slug || "objetivo";

    const lines: string[] = [];
    lines.push(`RELATÓRIOS DE GESTÃO — ${REPORT_YEAR}`);
    lines.push(`Diretriz: ${directive?.name || ""}`);
    lines.push(`Objetivo: ${objective.name}`);
    lines.push(`Status: ${statusLabel}`);
    if (objStatus.notes) lines.push(`Observações: ${objStatus.notes.replace(/[\n\r]/g, " ")}`);
    lines.push(`Data/Hora de exportação: ${new Date().toISOString()}`);
    lines.push("");

    const headers = [
      "Nº", "Descrição da Meta", "Ações",
      "Indicador para monitoramento e avaliação",
      "Indicador (Linha-Base)", "Meta Plano (2022-2025)",
      "Unidade de Medida", "Q1", "Q2", "Q3", "RAG"
    ];
    lines.push(headers.join("\t"));

    for (const tmpl of templates) {
      const getResult = (period: string) => {
        const r = results.find((gr) => gr.goalTemplateId === tmpl.id && gr.period === period);
        return r?.resultValue || "";
      };
      const sanitize = (s: string) => (s || "").replace(/[\n\r\t]/g, " ");
      const row = [
        sanitize(tmpl.metaNo || ""), sanitize(tmpl.metaDescription), sanitize(tmpl.actions),
        sanitize(tmpl.monitoringIndicator), sanitize(tmpl.baselineIndicator),
        sanitize(tmpl.planTarget), sanitize(tmpl.unitOfMeasure),
        sanitize(getResult("Q1")), sanitize(getResult("Q2")),
        sanitize(getResult("Q3")), sanitize(getResult("RAG")),
      ];
      lines.push(row.join("\t"));
    }

    const content = lines.join("\n");
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="relatorios_gestao_${REPORT_YEAR}_${slug}.txt"`);
    return res.send(content);
  });

  app.get("/api/objectives/:id/export/xlsx", async (req, res) => {
    const objectiveId = parseInt(req.params.id, 10);
    const accountId = await requireAuth(req);
    if (!accountId) return res.status(401).json({ message: "Não autenticado." });
    if (!await canEditObjective(accountId, objectiveId)) {
      return res.status(403).json({ message: "Sem permissão." });
    }
    const objStatus = await storage.getObjectiveStatus(objectiveId, REPORT_YEAR);
    if (!objStatus || objStatus.status === "DRAFT") {
      return res.status(400).json({ message: "Finalize o objetivo para exportar." });
    }

    const objective = await storage.getObjectiveById(objectiveId);
    if (!objective) return res.status(404).json({ message: "Objetivo não encontrado." });
    const directive = await storage.getDirectiveForObjective(objectiveId);
    const templates = await storage.getGoalTemplatesByObjective(objectiveId, REPORT_YEAR);
    const results = await storage.getGoalResultsByObjective(objectiveId, REPORT_YEAR);
    const periods = ["Q1", "Q2", "Q3", "RAG"] as const;
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "SEMUS Varginha";
    workbook.created = new Date();
    const worksheet = workbook.addWorksheet("Resultados");
    worksheet.addRow([
      "Diretriz", "Objetivo", "Status", "Nº", "Descrição da meta",
      "Ações", "Indicador para monitoramento", "Indicador (linha-base)",
      "Meta do plano", "Unidade de medida", ...periods, "Observações do objetivo",
    ]);
    for (const template of templates) {
      worksheet.addRow([
        directive?.name || "",
        objective.name,
        objStatus.status === "FINALIZED" ? "FINALIZADO" : "CONFERIDO",
        template.metaNo || "",
        template.metaDescription,
        template.actions,
        template.monitoringIndicator,
        template.baselineIndicator,
        template.planTarget,
        template.unitOfMeasure,
        ...periods.map((period) =>
          results.find((result) =>
            result.goalTemplateId === template.id && result.period === period
          )?.resultValue || ""
        ),
        objStatus.notes || "",
      ]);
    }
    styleExportWorksheet(worksheet, [
      28, 32, 16, 14, 52, 52, 40, 24, 24, 18, 24, 24, 24, 24, 52,
    ]);
    return sendExcelWorkbook(
      res,
      workbook,
      `relatorios_gestao_${REPORT_YEAR}_${objective.slug || "objetivo"}.xlsx`
    );
  });

  app.get("/api/objectives/:id/export/pdf", async (req, res) => {
    const objectiveId = parseInt(req.params.id, 10);
    const accountId = await requireAuth(req);
    if (!accountId) return res.status(401).json({ message: "Não autenticado." });

    const hasPermission = await canEditObjective(accountId, objectiveId);
    if (!hasPermission) return res.status(403).json({ message: "Sem permissão." });

    const objStatus = await storage.getObjectiveStatus(objectiveId, REPORT_YEAR);
    if (!objStatus || objStatus.status === "DRAFT") {
      return res.status(400).json({ message: "Finalize o objetivo para exportar." });
    }

    const objective = await storage.getObjectiveById(objectiveId);
    if (!objective) return res.status(404).json({ message: "Objetivo não encontrado." });
    const directive = await storage.getDirectiveForObjective(objectiveId);
    const templates = await storage.getGoalTemplatesByObjective(objectiveId, REPORT_YEAR);
    const results = await storage.getGoalResultsByObjective(objectiveId, REPORT_YEAR);

    const statusLabel = objStatus.status === "FINALIZED" ? "FINALIZADO" : "CONFERIDO";
    const slug = objective.slug || "objetivo";

    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 30 });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="relatorios_gestao_${REPORT_YEAR}_${slug}.pdf"`);
    doc.pipe(res);

    renderObjectivePdf(doc, directive, objective, statusLabel, objStatus.notes, templates, results);
    doc.end();
  });

  app.get("/api/admin/summary", async (req, res) => {
    const accountId = await requireAuth(req);
    if (!accountId) return res.status(401).json({ message: "Não autenticado." });
    const account = await storage.getAccountById(accountId);
    if (!canEditAll(account?.role)) return res.status(403).json({ message: "Acesso restrito à administração e ao Secretário de Saúde." });

    const reportYear = await getAdminReportYear(req.query.year);
    const tree = await storage.getDirectivesWithObjectives(getCycleForReportYear(reportYear));
    const allStatuses = await storage.getAllObjectiveStatuses(reportYear);

    const allObjectives = tree.flatMap((d) =>
      d.objectives.map((o) => {
        const st = allStatuses.find((s) => s.objectiveId === o.id);
        return {
          id: o.id,
          directiveName: d.name,
          code: o.code,
          name: o.name,
          status: st?.status || "DRAFT",
          ragStatus: st?.ragStatus || "DRAFT",
          notes: st?.notes || null,
        };
      })
    );

    const counts = { DRAFT: 0, FINALIZED: 0, REVIEWED: 0 };
    for (const o of allObjectives) {
      counts[o.status as keyof typeof counts]++;
    }

    return res.json({ year: reportYear, objectives: allObjectives, counts });
  });

  app.get("/api/admin/archived-goals", async (req, res) => {
    const accountId = await requireAuth(req);
    if (!accountId) return res.status(401).json({ message: "Não autenticado." });

    const reportYear = req.query.year && req.query.year !== "all"
      ? await getAdminReportYear(req.query.year)
      : undefined;
    const history = await storage.getArchivedGoalHistory(reportYear);
    const items = mapArchivedGoalHistory(history);

    await storage.createAuditLog({
      accountId,
      year: reportYear,
      action: "VIEW_ARCHIVED_GOALS",
      details: JSON.stringify({ count: items.length, scope: reportYear || "all" }),
    });

    return res.json({ year: reportYear || null, total: items.length, items });
  });

  app.get("/api/admin/export/archived/txt", async (req, res) => {
    const accountId = await requireAuth(req);
    if (!accountId) return res.status(401).json({ message: "Não autenticado." });

    const reportYear = req.query.year && req.query.year !== "all"
      ? await getAdminReportYear(req.query.year)
      : undefined;
    const history = await storage.getArchivedGoalHistory(reportYear);
    const txt = renderArchivedGoalHistoryTxt(history, reportYear);

    await storage.createAuditLog({
      accountId,
      year: reportYear,
      action: "EXPORT_ARCHIVED_GOALS",
      details: JSON.stringify({ count: history.length, scope: reportYear || "all", format: "txt" }),
    });

    const filenameScope = reportYear || "todos";
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="resultados_historicos_${filenameScope}.txt"`);
    return res.send(txt);
  });

  app.get("/api/admin/export/archived/xlsx", async (req, res) => {
    const accountId = await requireAuth(req);
    if (!accountId) return res.status(401).json({ message: "Não autenticado." });

    const reportYear = req.query.year && req.query.year !== "all"
      ? await getAdminReportYear(req.query.year)
      : undefined;
    const history = await storage.getArchivedGoalHistory(reportYear);
    const workbook = renderArchivedGoalHistoryWorkbook(history);

    await storage.createAuditLog({
      accountId,
      year: reportYear,
      action: "EXPORT_ARCHIVED_GOALS",
      details: JSON.stringify({ count: history.length, scope: reportYear || "all", format: "xlsx" }),
    });

    const filenameScope = reportYear || "todos";
    return sendExcelWorkbook(
      res,
      workbook,
      `resultados_historicos_${filenameScope}.xlsx`
    );
  });

  app.get("/api/admin/export/archived/pdf", async (req, res) => {
    const accountId = await requireAuth(req);
    if (!accountId) return res.status(401).json({ message: "Não autenticado." });

    const reportYear = req.query.year && req.query.year !== "all"
      ? await getAdminReportYear(req.query.year)
      : undefined;
    const history = await storage.getArchivedGoalHistory(reportYear);
    const periods = ["Q1", "Q2", "Q3", "RAG"] as const;
    const doc = new PDFDocument({ size: "A4", margin: 36 });
    const filenameScope = reportYear || "todos";

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="resultados_historicos_${filenameScope}.pdf"`);
    doc.pipe(res);

    doc.font("Helvetica-Bold").fontSize(16).text("RESULTADOS HISTÓRICOS PRESERVADOS", { align: "center" });
    doc.moveDown(0.4);
    doc.font("Helvetica").fontSize(9)
      .text(`Escopo: ${reportYear || "Todos os ciclos"}`, { align: "center" })
      .text(`Gerado em: ${new Date().toLocaleString("pt-BR")}`, { align: "center" });
    doc.moveDown(1);

    if (history.length === 0) {
      doc.fontSize(11).text("Nenhum resultado histórico preservado foi encontrado para o ciclo selecionado.");
    }

    for (const { template, results, objective, directive } of history) {
      if (doc.y > 690) doc.addPage();
      doc.font("Helvetica-Bold").fontSize(11)
        .text(`${directive.cycle} | ${objective.code} | ${template.metaNo || "Sem código"}`);
      doc.font("Helvetica").fontSize(9)
        .text(directive.name)
        .text(`Objetivo: ${objective.name}`)
        .text(`Meta: ${template.metaDescription}`);
      if (template.actions) doc.text(`Ações: ${template.actions}`);
      if (template.monitoringIndicator) doc.text(`Indicador: ${template.monitoringIndicator}`);
      doc.text(`Linha-base: ${template.baselineIndicator || "Não informada"}`);
      doc.text(`Meta do plano: ${template.planTarget || "Não informada"} ${template.unitOfMeasure || ""}`);
      doc.text(`Situação do registro: ${template.archivedReason || (
        directive.cycle === "RDQA_2025"
          ? "Resultado preenchido no ciclo histórico 2021–2025."
          : template.year === 2026 && template.orderNum >= 0
            ? "Resultado da PAS 2026 recuperado e associado à meta atual."
            : "Meta substituída em sincronização anterior."
      )}`);
      doc.moveDown(0.3);

      for (const period of periods) {
        const result = results.find((item) => item.period === period);
        doc.font("Helvetica-Bold").text(`${period}:`, { continued: true });
        doc.font("Helvetica").text(` ${result?.resultValue || "Sem resultado"}`);
      }
      doc.moveDown(0.8);
      doc.strokeColor("#D1D5DB").moveTo(36, doc.y).lineTo(559, doc.y).stroke();
      doc.moveDown(0.8);
    }

    await storage.createAuditLog({
      accountId,
      year: reportYear,
      action: "EXPORT_ARCHIVED_GOALS",
      details: JSON.stringify({ count: history.length, scope: reportYear || "all", format: "pdf" }),
    });

    doc.end();
  });

  app.get("/api/admin/export/quarterly-actions/xlsx", async (req, res) => {
    const accountId = await requireAuth(req);
    if (!accountId) return res.status(401).json({ message: "Não autenticado." });
    const account = await storage.getAccountById(accountId);
    if (!canEditAll(account?.role)) {
      return res.status(403).json({ message: "Acesso restrito à administração e ao Secretário de Saúde." });
    }
    const rows = await storage.getQuarterlyActionReportRows();
    const workbook = buildQuarterlyActionReportWorkbook(rows);
    await storage.createAuditLog({
      accountId,
      action: "EXPORT_QUARTERLY_ACTION_REPORT",
      details: JSON.stringify({
        years: Array.from(new Set(rows.map((row) => row.template.year))),
        active: rows.filter((row) => row.template.orderNum >= 0).length,
        archivedWithResults: rows.filter((row) => row.template.orderNum < 0).length,
      }),
    });
    const reportYears = Array.from(new Set(rows.map((row) => row.template.year))).sort((a, b) => a - b);
    return sendExcelWorkbook(res, workbook, `relatorio_integral_acoes_Q1_Q2_${reportYears.join("_") || "pas"}.xlsx`);
  });

  app.get("/api/admin/export/txt", async (req, res) => {
    const accountId = await requireAuth(req);
    if (!accountId) return res.status(401).json({ message: "Não autenticado." });
    const account = await storage.getAccountById(accountId);
    if (!canEditAll(account?.role)) return res.status(403).json({ message: "Acesso restrito à administração e ao Secretário de Saúde." });

    const reportYear = await getAdminReportYear(req.query.year);
    const includeDraft = req.query.includeDraft === "1";
    const mode = (req.query.mode as string) || "full";
    const periodFilter = req.query.period as string | undefined;

    const { tree, allStatuses, allTemplates, allResults, allAttachments } = await loadAdminExport(reportYear, includeDraft, mode === "period" ? periodFilter : undefined);

    const lines: string[] = [];
    lines.push(`RELATÓRIOS DE GESTÃO — ${reportYear} (EXPORTAÇÃO ADMIN)`);
    lines.push(`Data/Hora: ${new Date().toISOString()}`);
    lines.push(`Incluir rascunhos: ${includeDraft ? "Sim" : "Não"}`);
    lines.push(`Modo: ${mode === "period" && periodFilter ? periodFilter : "Completo (Q1+Q2+Q3+RAG)"}`);
    lines.push("");

    const periodCols = mode === "period" && periodFilter ? [periodFilter] : ["Q1", "Q2", "Q3", "RAG"];

    const headers = [
      "Diretriz", "Objetivo", "Status", "Nº", "Order",
      "Descrição da Meta", "Ações", "Indicador monitoramento",
      "Indicador (Linha-Base)", "Meta Plano (2022-2025)",
      "Unidade de Medida", ...periodCols, "Observações Objetivo", "Links e anexos"
    ];
    lines.push(headers.join("\t"));

    const sanitize = (s: string) => (s || "").replace(/[\n\r\t]/g, " ");

    for (const d of tree) {
      for (const o of d.objectives) {
        const st = allStatuses.find((s) => s.objectiveId === o.id);
        const status = st?.status || "DRAFT";
        if (!includeDraft && status === "DRAFT") continue;

        const statusLabel = status === "DRAFT" ? "RASCUNHO" : status === "FINALIZED" ? "FINALIZADO" : "CONFERIDO";
        const templates = allTemplates.filter((t) => t.objectiveId === o.id);
        const notes = st?.notes || "";

        for (const tmpl of templates) {
          const periodValues = periodCols.map((p) => {
            const r = allResults.find((gr) => gr.goalTemplateId === tmpl.id && gr.period === p);
            return sanitize(r?.resultValue || "");
          });

          const evidence = [
            ...allResults.filter((item) => item.goalTemplateId === tmpl.id && periodCols.includes(item.period))
              .flatMap((item) => resultLinks(item).map(({ url }) => url)),
            ...allAttachments.filter((item) => item.goalTemplateId === tmpl.id && periodCols.includes(item.period))
              .map((item) => `${item.fileName}: ${attachmentUrl(siteUrl(req), item)}`),
          ];
          const row = [
            sanitize(d.name), sanitize(o.name), statusLabel,
            sanitize(tmpl.metaNo || ""), String(tmpl.orderNum),
            sanitize(tmpl.metaDescription), sanitize(tmpl.actions),
            sanitize(tmpl.monitoringIndicator), sanitize(tmpl.baselineIndicator),
            sanitize(tmpl.planTarget), sanitize(tmpl.unitOfMeasure),
            ...periodValues, sanitize(notes), sanitize(evidence.join(" | ")),
          ];
          lines.push(row.join("\t"));
        }
      }
    }

    const content = lines.join("\n");
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="relatorios_gestao_${reportYear}_admin.txt"`);
    return res.send(content);
  });

  app.get("/api/admin/export/xlsx", async (req, res) => {
    const accountId = await requireAuth(req);
    if (!accountId) return res.status(401).json({ message: "Não autenticado." });
    const account = await storage.getAccountById(accountId);
    if (!canEditAll(account?.role)) {
      return res.status(403).json({ message: "Acesso restrito à administração e ao Secretário de Saúde." });
    }

    const reportYear = await getAdminReportYear(req.query.year);
    const includeDraft = req.query.includeDraft === "1";
    const mode = req.query.mode === "period" ? "period" : "full";
    const periodFilter = req.query.period as string | undefined;
    const validPeriods = ["Q1", "Q2", "Q3", "RAG"];
    if (mode === "period" && !validPeriods.includes(periodFilter || "")) {
      return res.status(400).json({ message: "Período inválido para exportação." });
    }

    const { tree, allStatuses, allTemplates, allResults, allAttachments } = await loadAdminExport(reportYear, includeDraft, mode === "period" ? periodFilter : undefined);
    const periodCols = mode === "period"
      ? [periodFilter as string]
      : validPeriods;

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "SEMUS Varginha";
    workbook.created = new Date();
    const worksheet = workbook.addWorksheet(`Resultados ${reportYear}`);
    worksheet.addRow([
      "Diretriz", "Objetivo", "Status", "Nº", "Ordem",
      "Descrição da meta", "Ações", "Indicador para monitoramento",
      "Indicador (linha-base)", "Meta do plano", "Unidade de medida",
      ...periodCols, "Observações do objetivo",
    ]);

    const evidence: GoalEvidence[] = [];
    let exportedRows = 0;
    for (const directive of tree) {
      for (const objective of directive.objectives) {
        const statusRecord = allStatuses.find((status) => status.objectiveId === objective.id);
        const status = statusRecord?.status || "DRAFT";
        if (!includeDraft && status === "DRAFT") continue;

        const statusLabel =
          status === "DRAFT" ? "RASCUNHO" :
            status === "FINALIZED" ? "FINALIZADO" : "CONFERIDO";
        const templates = allTemplates.filter((template) => template.objectiveId === objective.id);
        evidence.push(...goalEvidence(objective.name, templates, allResults, allAttachments));
        for (const template of templates) {
          const periodValues = periodCols.map((period) =>
            allResults.find((result) =>
              result.goalTemplateId === template.id && result.period === period
            )?.resultValue || ""
          );
          worksheet.addRow([
            directive.name,
            objective.name,
            statusLabel,
            template.metaNo || "",
            template.orderNum,
            template.metaDescription,
            template.actions,
            template.monitoringIndicator,
            template.baselineIndicator,
            template.planTarget,
            template.unitOfMeasure,
            ...periodValues,
            statusRecord?.notes || "",
          ]);
          exportedRows++;
        }
      }
    }
    styleExportWorksheet(worksheet, [
      28, 32, 16, 14, 10, 52, 52, 40, 24, 24, 18,
      ...periodCols.map(() => 24), 52,
    ]);
    if (reportYear !== REPORT_YEAR) {
      const evidenceSheets: Array<{ sheet: ExcelJS.Worksheet; widths: number[] }> = [];
      await addEvidenceSheets(workbook, (name, columns) => {
        const sheet = workbook.addWorksheet(name);
        sheet.addRow(columns.map(([header]) => header));
        evidenceSheets.push({ sheet, widths: columns.map(([, width]) => width) });
        return sheet;
      }, {
        goals: evidence, periods: periodCols as ResultPeriod[], site: siteUrl(req), loadPhoto: photoLoader(() => res.destroyed),
      });
      for (const { sheet, widths } of evidenceSheets) styleExportWorksheet(sheet, widths);
    }

    await storage.createAuditLog({
      accountId,
      year: reportYear,
      action: "EXPORT_ADMIN_GOALS",
      details: JSON.stringify({
        count: exportedRows,
        includeDraft,
        mode,
        period: mode === "period" ? periodFilter : undefined,
        format: "xlsx",
      }),
    });

    return sendExcelWorkbook(
      res,
      workbook,
      `relatorios_gestao_${reportYear}_admin.xlsx`
    );
  });

  app.get("/api/admin/export/pdf", async (req, res) => {
    const accountId = await requireAuth(req);
    if (!accountId) return res.status(401).json({ message: "Não autenticado." });
    const account = await storage.getAccountById(accountId);
    if (!canEditAll(account?.role)) return res.status(403).json({ message: "Acesso restrito à administração e ao Secretário de Saúde." });

    const reportYear = await getAdminReportYear(req.query.year);
    const includeDraft = req.query.includeDraft === "1";
    const mode = (req.query.mode as string) || "full";
    const periodFilter = req.query.period as string | undefined;

    const { tree, allStatuses, allTemplates, allResults, allAttachments } = await loadAdminExport(reportYear, includeDraft, mode === "period" ? periodFilter : undefined);

    const loadPhoto = photoLoader(() => res.destroyed);
    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 30 });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="relatorios_gestao_${reportYear}_admin.pdf"`);
    doc.pipe(res);

    doc.fontSize(16).font("Helvetica-Bold").text(`RELATÓRIOS DE GESTÃO — ${reportYear}`, { align: "center" });
    doc.fontSize(10).font("Helvetica").text("Exportação Administrativa", { align: "center" });
    doc.moveDown(0.5);
    doc.text(`Data/Hora: ${new Date().toISOString()}`);
    doc.text(`Incluir rascunhos: ${includeDraft ? "Sim" : "Não"}`);
    doc.text(`Modo: ${mode === "period" && periodFilter ? periodFilter : "Completo"}`);
    doc.moveDown(1);

    doc.fontSize(11).font("Helvetica-Bold").text("Sumário por Diretriz", { underline: true });
    doc.moveDown(0.3);
    doc.fontSize(9).font("Helvetica");
    for (const d of tree) {
      const dirObjs = d.objectives.map((o) => {
        const st = allStatuses.find((s) => s.objectiveId === o.id);
        return { ...o, status: st?.status || "DRAFT" };
      });
      const included = dirObjs.filter((o) => includeDraft || o.status !== "DRAFT");
      if (included.length === 0) continue;
      doc.text(`${d.name}: ${included.length} objetivo(s)`);
      for (const o of included) {
        const label = o.status === "DRAFT" ? "RASCUNHO" : o.status === "FINALIZED" ? "FINALIZADO" : "CONFERIDO";
        doc.text(`   ${o.code} — ${o.name} [${label}]`);
      }
    }

    for (const d of tree) {
      for (const o of d.objectives) {
        const st = allStatuses.find((s) => s.objectiveId === o.id);
        const status = st?.status || "DRAFT";
        if (!includeDraft && status === "DRAFT") continue;

        const statusLabel = status === "DRAFT" ? "RASCUNHO" : status === "FINALIZED" ? "FINALIZADO" : "CONFERIDO";
        const templates = allTemplates.filter((t) => t.objectiveId === o.id);
        const objResults = allResults.filter((r) => templates.some((t) => t.id === r.goalTemplateId));

        doc.addPage();
        renderObjectivePdf(doc, d, o, statusLabel, st?.notes || null, templates, objResults, mode, periodFilter, reportYear);
        await renderGoalEvidence(doc, {
          goals: goalEvidence(o.name, templates, objResults, allAttachments),
          periods: (mode === "period" && periodFilter ? [periodFilter] : ["Q1", "Q2", "Q3", "RAG"]) as ResultPeriod[],
          site: siteUrl(req), loadPhoto,
        });
      }
    }

    doc.end();
  });

  return httpServer;
}

function renderObjectivePdf(
  doc: PDFKit.PDFDocument,
  directive: any,
  objective: any,
  statusLabel: string,
  notes: string | null,
  templates: any[],
  results: any[],
  mode?: string,
  periodFilter?: string,
  reportYear: number = REPORT_YEAR
) {
  doc.fontSize(14).font("Helvetica-Bold").text(`RELATÓRIOS DE GESTÃO — ${reportYear}`, { align: "center" });
  doc.moveDown(0.5);
  doc.fontSize(10).font("Helvetica");
  doc.text(`Diretriz: ${directive?.name || ""}`);
  doc.text(`Objetivo: ${objective.name}`);
  doc.text(`Status: ${statusLabel}`);
  if (notes) doc.text(`Observações: ${notes}`);
  doc.text(`Data/Hora: ${new Date().toISOString()}`);
  doc.moveDown(1);

  const periodCols = mode === "period" && periodFilter ? [periodFilter] : ["Q1", "Q2", "Q3", "RAG"];
  const baseWidths = [25, 120, 100, 90, 65, 40, 40];
  const periodWidth = 35;
  const colWidths = [...baseWidths, ...periodCols.map(() => periodWidth)];
  const baseHeaders = ["Nº", "Descrição", "Ações", "Indicador", "Linha-Base", "Meta", "Unid."];
  const colHeaders = [...baseHeaders, ...periodCols];
  const tableLeft = 30;
  const rowHeight = 14;

  function drawHeaderRow(y: number) {
    doc.fontSize(6).font("Helvetica-Bold");
    let x = tableLeft;
    for (let i = 0; i < colHeaders.length; i++) {
      doc.rect(x, y, colWidths[i], rowHeight).stroke();
      doc.text(colHeaders[i], x + 2, y + 3, { width: colWidths[i] - 4, height: rowHeight - 4, ellipsis: true });
      x += colWidths[i];
    }
    return y + rowHeight;
  }

  let currentY = drawHeaderRow(doc.y);
  doc.font("Helvetica").fontSize(5);

  for (const tmpl of templates) {
    const getResult = (period: string) => {
      const r = results.find((gr: any) => gr.goalTemplateId === tmpl.id && gr.period === period);
      return r?.resultValue || "";
    };
    const sanitize = (s: string) => (s || "").replace(/[\n\r]/g, " ").substring(0, 200);

    const cellValues = [
      sanitize(tmpl.metaNo || ""), sanitize(tmpl.metaDescription), sanitize(tmpl.actions),
      sanitize(tmpl.monitoringIndicator), sanitize(tmpl.baselineIndicator),
      sanitize(tmpl.planTarget), sanitize(tmpl.unitOfMeasure),
      ...periodCols.map((p) => sanitize(getResult(p))),
    ];

    const descHeight = Math.max(rowHeight, Math.ceil(doc.widthOfString(cellValues[1]) / (colWidths[1] - 4)) * 7 + 4);
    const actualHeight = Math.min(descHeight, 42);

    if (currentY + actualHeight > doc.page.height - 40) {
      doc.addPage();
      currentY = drawHeaderRow(30);
      doc.font("Helvetica").fontSize(5);
    }

    let x = tableLeft;
    for (let i = 0; i < cellValues.length; i++) {
      doc.rect(x, currentY, colWidths[i], actualHeight).stroke();
      doc.text(cellValues[i], x + 2, currentY + 2, { width: colWidths[i] - 4, height: actualHeight - 4, ellipsis: true });
      x += colWidths[i];
    }

    currentY += actualHeight;
  }
  doc.x = tableLeft;
  doc.y = currentY;
}
