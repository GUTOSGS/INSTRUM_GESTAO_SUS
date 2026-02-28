import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { upsertEntrySchema, loginSchema, goalResultUpdateSchema } from "@shared/schema";
import { REPORT_YEAR } from "@shared/config";
import bcrypt from "bcrypt";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import { seed } from "./seed";
import PDFDocument from "pdfkit";

declare module "express-session" {
  interface SessionData {
    accountId?: number;
  }
}

async function requireAuth(req: any): Promise<number | null> {
  return req.session.accountId || null;
}

async function requirePermission(req: any, objectiveId: number): Promise<{ accountId: number } | null> {
  const accountId = await requireAuth(req);
  if (!accountId) return null;
  const perms = await storage.getPermissionsByAccountId(accountId);
  if (!perms.some((p) => p.objectiveId === objectiveId)) return null;
  return { accountId };
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  await seed();

  const PgStore = connectPgSimple(session);
  app.use(
    session({
      store: new PgStore({
        conString: process.env.DATABASE_URL,
        createTableIfMissing: true,
      }),
      secret: process.env.SESSION_SECRET || "semus-fallback-secret",
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        secure: false,
        maxAge: 24 * 60 * 60 * 1000,
        sameSite: "lax",
      },
    })
  );

  app.post("/api/auth/login", async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Usuário e senha são obrigatórios." });
    }

    const account = await storage.getAccountByUsername(parsed.data.username);
    if (!account) {
      return res.status(401).json({ message: "Credenciais inválidas." });
    }

    const valid = await bcrypt.compare(parsed.data.password, account.passwordHash);
    if (!valid) {
      return res.status(401).json({ message: "Credenciais inválidas." });
    }

    req.session.accountId = account.id;
    const perms = await storage.getPermissionsByAccountId(account.id);
    return res.json({
      id: account.id,
      username: account.username,
      permissions: perms.map((p) => p.objectiveId),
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
      permissions: perms.map((p) => p.objectiveId),
    });
  });

  app.get("/api/directives", async (req, res) => {
    const tree = await storage.getDirectivesWithObjectives();
    let editableObjectiveIds: number[] = [];

    if (req.session.accountId) {
      const perms = await storage.getPermissionsByAccountId(req.session.accountId);
      editableObjectiveIds = perms.map((p) => p.objectiveId);
    }

    const result = tree.map((d) => ({
      ...d,
      objectives: d.objectives.map((o) => ({
        ...o,
        canEdit: editableObjectiveIds.includes(o.id),
      })),
    }));

    return res.json(result);
  });

  app.get("/api/objectives/:id/entries", async (req, res) => {
    const objectiveId = parseInt(req.params.id, 10);
    const yearParam = req.query.year ? parseInt(req.query.year as string, 10) : REPORT_YEAR;

    if (yearParam !== REPORT_YEAR) {
      return res.status(400).json({ message: `Este sistema está configurado para ${REPORT_YEAR}.` });
    }

    const objective = await storage.getObjectiveById(objectiveId);
    if (!objective) {
      return res.status(404).json({ message: "Objetivo não encontrado." });
    }

    const entryList = await storage.getEntriesByObjective(objectiveId, REPORT_YEAR);
    return res.json(entryList);
  });

  app.put("/api/objectives/:id/entries/:period", async (req, res) => {
    if (!req.session.accountId) {
      return res.status(401).json({ message: "Não autenticado." });
    }

    const objectiveId = parseInt(req.params.id, 10);
    const period = req.params.period as "Q1" | "Q2" | "Q3" | "RAG";
    const yearParam = req.query.year ? parseInt(req.query.year as string, 10) : REPORT_YEAR;

    if (yearParam !== REPORT_YEAR) {
      return res.status(400).json({ message: `Este sistema está configurado para ${REPORT_YEAR}.` });
    }

    if (!["Q1", "Q2", "Q3", "RAG"].includes(period)) {
      return res.status(400).json({ message: "Período inválido." });
    }

    const objStatus = await storage.getObjectiveStatus(objectiveId, REPORT_YEAR);
    if (objStatus && objStatus.status !== "DRAFT") {
      return res.status(423).json({ message: "Objetivo finalizado/conferido. Desfaça a finalização para editar." });
    }

    const perms = await storage.getPermissionsByAccountId(req.session.accountId);
    const canEdit = perms.some((p) => p.objectiveId === objectiveId);
    if (!canEdit) {
      return res.status(403).json({ message: "Sem permissão para editar este objetivo." });
    }

    const parsed = upsertEntrySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Dados inválidos.", errors: parsed.error.flatten() });
    }

    const account = await storage.getAccountById(req.session.accountId);
    const entry = await storage.upsertEntry(
      objectiveId,
      REPORT_YEAR,
      period,
      parsed.data,
      account?.username || "unknown"
    );

    await storage.createAuditLog({
      accountId: req.session.accountId,
      objectiveId,
      period,
      year: REPORT_YEAR,
      action: "UPSERT_ENTRY",
      details: JSON.stringify(parsed.data),
    });

    return res.json(entry);
  });

  app.get("/api/objectives/:id/goals", async (req, res) => {
    const objectiveId = parseInt(req.params.id, 10);
    const yearParam = req.query.year ? parseInt(req.query.year as string, 10) : REPORT_YEAR;

    if (yearParam !== REPORT_YEAR) {
      return res.status(400).json({ message: `Este sistema está configurado para ${REPORT_YEAR}.` });
    }

    const objective = await storage.getObjectiveById(objectiveId);
    if (!objective) {
      return res.status(404).json({ message: "Objetivo não encontrado." });
    }

    const templates = await storage.getGoalTemplatesByObjective(objectiveId, REPORT_YEAR);
    const results = await storage.getGoalResultsByObjective(objectiveId, REPORT_YEAR);
    const objStatus = await storage.getObjectiveStatus(objectiveId, REPORT_YEAR);

    let canEdit = false;
    if (req.session.accountId) {
      const perms = await storage.getPermissionsByAccountId(req.session.accountId);
      canEdit = perms.some((p) => p.objectiveId === objectiveId);
    }

    return res.json({
      templates,
      results,
      canEdit,
      objectiveStatus: objStatus ? {
        status: objStatus.status,
        finalizedAt: objStatus.finalizedAt,
        reviewedAt: objStatus.reviewedAt,
      } : { status: "DRAFT", finalizedAt: null, reviewedAt: null },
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

    const perms = await storage.getPermissionsByAccountId(req.session.accountId);
    const canEdit = perms.some((p) => p.objectiveId === objectiveId);
    if (!canEdit) {
      return res.status(403).json({ message: "Sem permissão para editar este objetivo." });
    }

    const parsed = goalResultUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Dados inválidos.", errors: parsed.error.flatten() });
    }

    const savedResults = [];
    for (const update of parsed.data.updates) {
      for (const [period, value] of Object.entries(update.results)) {
        const result = await storage.upsertGoalResult(
          update.goalTemplateId,
          REPORT_YEAR,
          period as "Q1" | "Q2" | "Q3" | "RAG",
          value,
          req.session.accountId
        );
        savedResults.push(result);
      }
    }

    await storage.createAuditLog({
      accountId: req.session.accountId,
      objectiveId,
      period: "Q1",
      year: REPORT_YEAR,
      action: "UPSERT_GOAL_RESULTS",
      details: JSON.stringify({ count: savedResults.length }),
    });

    return res.json({ saved: savedResults.length });
  });

  app.get("/api/objectives/:id/status", async (req, res) => {
    const objectiveId = parseInt(req.params.id, 10);
    const objStatus = await storage.getObjectiveStatus(objectiveId, REPORT_YEAR);
    return res.json(objStatus ? {
      year: REPORT_YEAR,
      status: objStatus.status,
      finalizedAt: objStatus.finalizedAt,
      reviewedAt: objStatus.reviewedAt,
    } : {
      year: REPORT_YEAR,
      status: "DRAFT",
      finalizedAt: null,
      reviewedAt: null,
    });
  });

  app.post("/api/objectives/:id/finalize", async (req, res) => {
    const objectiveId = parseInt(req.params.id, 10);
    const auth = await requirePermission(req, objectiveId);
    if (!auth) {
      return res.status(req.session.accountId ? 403 : 401).json({ message: req.session.accountId ? "Sem permissão." : "Não autenticado." });
    }

    const existing = await storage.getObjectiveStatus(objectiveId, REPORT_YEAR);
    if (existing && (existing.status === "FINALIZED" || existing.status === "REVIEWED")) {
      return res.json({ status: existing.status, message: "Já finalizado." });
    }

    const updated = await storage.upsertObjectiveStatus(objectiveId, REPORT_YEAR, {
      status: "FINALIZED",
      finalizedAt: new Date(),
      finalizedByAccountId: auth.accountId,
      reviewedAt: null,
      reviewedByAccountId: null,
    });

    await storage.createAuditLog({
      accountId: auth.accountId,
      objectiveId,
      period: "Q1",
      year: REPORT_YEAR,
      action: "FINALIZE_OBJECTIVE",
    });

    return res.json({ status: updated.status, finalizedAt: updated.finalizedAt });
  });

  app.post("/api/objectives/:id/unfinalize", async (req, res) => {
    const objectiveId = parseInt(req.params.id, 10);
    const auth = await requirePermission(req, objectiveId);
    if (!auth) {
      return res.status(req.session.accountId ? 403 : 401).json({ message: req.session.accountId ? "Sem permissão." : "Não autenticado." });
    }

    const updated = await storage.upsertObjectiveStatus(objectiveId, REPORT_YEAR, {
      status: "DRAFT",
      finalizedAt: null,
      finalizedByAccountId: null,
      reviewedAt: null,
      reviewedByAccountId: null,
    });

    await storage.createAuditLog({
      accountId: auth.accountId,
      objectiveId,
      period: "Q1",
      year: REPORT_YEAR,
      action: "UNFINALIZE_OBJECTIVE",
    });

    return res.json({ status: updated.status });
  });

  app.post("/api/objectives/:id/review", async (req, res) => {
    const objectiveId = parseInt(req.params.id, 10);
    const auth = await requirePermission(req, objectiveId);
    if (!auth) {
      return res.status(req.session.accountId ? 403 : 401).json({ message: req.session.accountId ? "Sem permissão." : "Não autenticado." });
    }

    const existing = await storage.getObjectiveStatus(objectiveId, REPORT_YEAR);
    if (!existing || existing.status !== "FINALIZED") {
      return res.status(400).json({ message: "O objetivo precisa estar finalizado para ser conferido." });
    }

    const updated = await storage.upsertObjectiveStatus(objectiveId, REPORT_YEAR, {
      status: "REVIEWED",
      reviewedAt: new Date(),
      reviewedByAccountId: auth.accountId,
    });

    await storage.createAuditLog({
      accountId: auth.accountId,
      objectiveId,
      period: "Q1",
      year: REPORT_YEAR,
      action: "REVIEW_OBJECTIVE",
    });

    return res.json({ status: updated.status, reviewedAt: updated.reviewedAt });
  });

  app.get("/api/objectives/:id/export/txt", async (req, res) => {
    const objectiveId = parseInt(req.params.id, 10);
    const auth = await requirePermission(req, objectiveId);
    if (!auth) {
      return res.status(req.session.accountId ? 403 : 401).json({ message: req.session.accountId ? "Sem permissão." : "Não autenticado." });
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

    const statusLabel = objStatus.status === "FINALIZED" ? "FINALIZADO" : "CONFERIDO";
    const slug = objective.slug || objective.name.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");

    const lines: string[] = [];
    lines.push(`RELATÓRIOS DE GESTÃO — ${REPORT_YEAR}`);
    lines.push(`Diretriz: ${directive?.name || ""}`);
    lines.push(`Objetivo: ${objective.name}`);
    lines.push(`Status: ${statusLabel}`);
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
        const r = results.find(
          (gr) => gr.goalTemplateId === tmpl.id && gr.period === period
        );
        return r?.resultValue || "";
      };

      const sanitize = (s: string) => (s || "").replace(/[\n\r\t]/g, " ");

      const row = [
        sanitize(tmpl.metaNo || ""),
        sanitize(tmpl.metaDescription),
        sanitize(tmpl.actions),
        sanitize(tmpl.monitoringIndicator),
        sanitize(tmpl.baselineIndicator),
        sanitize(tmpl.planTarget),
        sanitize(tmpl.unitOfMeasure),
        sanitize(getResult("Q1")),
        sanitize(getResult("Q2")),
        sanitize(getResult("Q3")),
        sanitize(getResult("RAG")),
      ];
      lines.push(row.join("\t"));
    }

    const content = lines.join("\n");
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="relatorios_gestao_${REPORT_YEAR}_${slug}.txt"`);
    return res.send(content);
  });

  app.get("/api/objectives/:id/export/pdf", async (req, res) => {
    const objectiveId = parseInt(req.params.id, 10);
    const auth = await requirePermission(req, objectiveId);
    if (!auth) {
      return res.status(req.session.accountId ? 403 : 401).json({ message: req.session.accountId ? "Sem permissão." : "Não autenticado." });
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

    const statusLabel = objStatus.status === "FINALIZED" ? "FINALIZADO" : "CONFERIDO";
    const slug = objective.slug || objective.name.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");

    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 30 });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="relatorios_gestao_${REPORT_YEAR}_${slug}.pdf"`);
    doc.pipe(res);

    doc.fontSize(14).font("Helvetica-Bold").text(`RELATÓRIOS DE GESTÃO — ${REPORT_YEAR}`, { align: "center" });
    doc.moveDown(0.5);
    doc.fontSize(10).font("Helvetica");
    doc.text(`Diretriz: ${directive?.name || ""}`);
    doc.text(`Objetivo: ${objective.name}`);
    doc.text(`Status: ${statusLabel}`);
    doc.text(`Data/Hora: ${new Date().toISOString()}`);
    doc.moveDown(1);

    const colWidths = [25, 120, 100, 90, 65, 40, 40, 35, 35, 35, 35];
    const colHeaders = ["Nº", "Descrição", "Ações", "Indicador", "Linha-Base", "Meta", "Unid.", "Q1", "Q2", "Q3", "RAG"];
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
        const r = results.find(
          (gr) => gr.goalTemplateId === tmpl.id && gr.period === period
        );
        return r?.resultValue || "";
      };

      const sanitize = (s: string) => (s || "").replace(/[\n\r]/g, " ").substring(0, 200);

      const cellValues = [
        sanitize(tmpl.metaNo || ""),
        sanitize(tmpl.metaDescription),
        sanitize(tmpl.actions),
        sanitize(tmpl.monitoringIndicator),
        sanitize(tmpl.baselineIndicator),
        sanitize(tmpl.planTarget),
        sanitize(tmpl.unitOfMeasure),
        sanitize(getResult("Q1")),
        sanitize(getResult("Q2")),
        sanitize(getResult("Q3")),
        sanitize(getResult("RAG")),
      ];

      const descHeight = Math.max(
        rowHeight,
        Math.ceil(doc.widthOfString(cellValues[1]) / (colWidths[1] - 4)) * 7 + 4
      );
      const actualHeight = Math.min(descHeight, 42);

      if (currentY + actualHeight > doc.page.height - 40) {
        doc.addPage();
        currentY = drawHeaderRow(30);
        doc.font("Helvetica").fontSize(5);
      }

      let x = tableLeft;
      for (let i = 0; i < cellValues.length; i++) {
        doc.rect(x, currentY, colWidths[i], actualHeight).stroke();
        doc.text(cellValues[i], x + 2, currentY + 2, {
          width: colWidths[i] - 4,
          height: actualHeight - 4,
          ellipsis: true,
        });
        x += colWidths[i];
      }

      currentY += actualHeight;
    }

    doc.end();
  });

  return httpServer;
}
