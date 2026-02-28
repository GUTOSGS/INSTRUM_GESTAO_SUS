import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { upsertEntrySchema, loginSchema, goalResultUpdateSchema } from "@shared/schema";
import { REPORT_YEAR } from "@shared/config";
import bcrypt from "bcrypt";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import { seed } from "./seed";

declare module "express-session" {
  interface SessionData {
    accountId?: number;
  }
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

    const year = REPORT_YEAR;

    if (!["Q1", "Q2", "Q3", "RAG"].includes(period)) {
      return res.status(400).json({ message: "Período inválido." });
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
      year,
      period,
      parsed.data,
      account?.username || "unknown"
    );

    await storage.createAuditLog({
      accountId: req.session.accountId,
      objectiveId,
      period,
      year,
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

    let canEdit = false;
    if (req.session.accountId) {
      const perms = await storage.getPermissionsByAccountId(req.session.accountId);
      canEdit = perms.some((p) => p.objectiveId === objectiveId);
    }

    return res.json({ templates, results, canEdit });
  });

  app.put("/api/objectives/:id/goals", async (req, res) => {
    if (!req.session.accountId) {
      return res.status(401).json({ message: "Não autenticado." });
    }

    const objectiveId = parseInt(req.params.id, 10);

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

  return httpServer;
}
