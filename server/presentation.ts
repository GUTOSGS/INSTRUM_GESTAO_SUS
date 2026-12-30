/**
 * Apresentação do Conselho: quais dados entram e quem pode gerar
 * (administração e perfis de consulta, como o do Secretário de Saúde).
 */
import type { Express, Request, Response } from "express";
import { and, asc, eq, lte } from "drizzle-orm";
import {
  GOAL_FOLLOW_UP_FIELDS, GOAL_FOLLOW_UP_FIELD_NAMES, pasCycleFor, periodStatus, siopsReports, type Account,
} from "@shared/schema";
import { REPORT_BIMESTER } from "@shared/siops";
import { DASHBOARD_PERIODS, buildDashboardGoals, type DashboardPeriod } from "./dashboard";
import { db } from "./db";
import { listAttachments } from "./files";
import { siopsTarget } from "./financeiro";
import { PERIOD_NAMES, buildDeckHtml, deckContentSecurityPolicy, type DeckFollowUp, type DeckPhoto } from "./presentation-html";
import { deliveredResults } from "./public-view";
import { storage } from "./storage";

export interface PresentationStatus {
  period: DashboardPeriod;
  total: number;
  finalized: number;
  /** O período já foi entregue no DigiSUS (os valores entregues entram mesmo sem finalizar). */
  delivered: boolean;
  pending: Array<{ id: number; label: string; name: string }>;
  photos: number;
  /** Fotos de objetivos ainda não finalizados. */
  draftPhotos: number;
  financeBimester: number | null;
}

const load = async (year: number) => {
  const [tree, templates, results, statuses] = await Promise.all([
    storage.getDirectivesWithObjectives(pasCycleFor(year)),
    storage.getAllGoalTemplatesForYear(year),
    storage.getAllGoalResultsForYear(year),
    storage.getAllObjectiveStatuses(year),
  ]);
  return { tree, templates, results, statuses };
};
type Loaded = Awaited<ReturnType<typeof load>>;

/** No RAG entram as fotos do ano; no RDQA, as do quadrimestre. Cada uma segue a situação do período em que foi anexada. */
async function loadPhotos({ templates, statuses }: Loaded, year: number) {
  const objectiveOf = new Map(templates.map((template) => [template.id, template.objectiveId]));
  return (await listAttachments(templates.map((template) => template.id), year))
    .filter((file) => file.mimeType.startsWith("image/"))
    .map((file) => ({
      ...file,
      draft: periodStatus(statuses.find((item) => item.objectiveId === objectiveOf.get(file.goalTemplateId)), file.period) === "DRAFT",
    }));
}
const inPeriod = (period: DashboardPeriod) => (file: { period: string }) => period === "RAG" || file.period === period;

async function financeReports(year: number) {
  return db.select().from(siopsReports).where(and(
    eq(siopsReports.ibge, siopsTarget().ibge), eq(siopsReports.year, year), lte(siopsReports.bimester, 6),
  )).orderBy(asc(siopsReports.bimester));
}
const lastReport = (rows: Awaited<ReturnType<typeof financeReports>>, period: DashboardPeriod) =>
  rows.filter((row) => row.bimester <= REPORT_BIMESTER[period]).pop() ?? null;

export function registerPresentationRoutes(app: Express, deps: {
  resolvePasYear: (req: Request, res: Response) => Promise<number | null>;
}) {
  const requireViewer = async (req: Request, res: Response): Promise<Account | null> => {
    const account = req.session.accountId ? await storage.getAccountById(req.session.accountId) : undefined;
    if (!account) { res.status(401).json({ message: "Faça login para gerar a apresentação." }); return null; }
    if (account.role === "EDITOR") {
      res.status(403).json({ message: "A apresentação do Conselho é gerada pela administração e pelo Secretário de Saúde." });
      return null;
    }
    return account;
  };

  app.get("/api/pas-:year/apresentacao/situacao", async (req, res) => {
    const year = await deps.resolvePasYear(req, res);
    if (year === null || !await requireViewer(req, res)) return;
    const [loaded, reports] = await Promise.all([load(year), financeReports(year)]);
    const photos = await loadPhotos(loaded, year);
    const goals = buildDashboardGoals(loaded.tree, loaded.templates, [], loaded.statuses, year, true);
    const objectives = Array.from(new Map(goals.map((goal) => [goal.objectiveId, goal])).values());
    const delivered = deliveredResults(year).periods;
    const summary = DASHBOARD_PERIODS.map((period): PresentationStatus => {
      const pending = objectives.filter((goal) =>
        periodStatus(loaded.statuses.find((item) => item.objectiveId === goal.objectiveId), period) === "DRAFT");
      const own = photos.filter(inPeriod(period));
      return {
        period, total: objectives.length, finalized: objectives.length - pending.length, delivered: delivered.has(period),
        pending: pending.map((goal) => ({ id: goal.objectiveId, label: goal.objectiveLabel, name: goal.objectiveName })),
        photos: own.length, draftPhotos: own.filter((file) => file.draft).length,
        financeBimester: lastReport(reports, period)?.bimester ?? null,
      };
    });
    res.setHeader("Cache-Control", "no-store");
    return res.json(summary);
  });

  /** ?periodo=Q1|Q2|Q3|RAG; situacao, justificativas, fotos e financeiro: 0 desliga; rascunhos: 1 liga. */
  app.get("/api/pas-:year/apresentacao", async (req, res) => {
    const year = await deps.resolvePasYear(req, res);
    if (year === null) return;
    const account = await requireViewer(req, res);
    if (!account) return;
    const period = String(req.query.periodo) as DashboardPeriod;
    if (!DASHBOARD_PERIODS.includes(period)) return res.status(400).json({ message: "Escolha o RDQA 1, 2, 3 ou o RAG." });
    const on = (name: string) => req.query[name] !== "0";
    const drafts = req.query.rascunhos === "1";

    const loaded = await load(year);
    // Sem rascunhos vale a mesma regra do público: objetivo finalizado, ou o valor já entregue no DigiSUS.
    const goals = buildDashboardGoals(loaded.tree, loaded.templates, loaded.results, loaded.statuses, year, drafts);
    if (goals.length === 0) return res.status(404).json({ message: `Não há metas cadastradas na PAS ${year}.` });
    const statusOf = new Map(loaded.statuses.map((item) => [item.objectiveId, item]));
    const isOpen = (objectiveId: number) => drafts || periodStatus(statusOf.get(objectiveId), period) !== "DRAFT";
    const delivered = deliveredResults(year);

    const saved = new Map(loaded.results.filter((item) => item.period === period).map((item) => [item.goalTemplateId, item]));
    const validationNotes = new Map(loaded.templates.map((template) => [template.id, template.validationNotes]));
    const followUps = new Map<number, DeckFollowUp>();
    for (const goal of goals) {
      const row = isOpen(goal.objectiveId) ? saved.get(goal.id) : undefined;
      const official = isOpen(goal.objectiveId) ? undefined : delivered.byCode.get(goal.code)?.[period];
      const followUp: DeckFollowUp = { justification: official?.justification ?? "", actionsDone: "", pendingIssues: "", nextSteps: "", evidence: "" };
      if (row) for (const name of GOAL_FOLLOW_UP_FIELD_NAMES) {
        const { column } = GOAL_FOLLOW_UP_FIELDS[name];
        followUp[column] = row[column];
      }
      // O motivo de "Requer validação" foi carregado como pendência; é nota interna, não vai ao Conselho.
      const internal = validationNotes.get(goal.id)?.[period]?.trim();
      if (internal && followUp.pendingIssues.trim() === internal) followUp.pendingIssues = "";
      followUps.set(goal.id, followUp);
    }
    const notes = new Map(loaded.statuses.filter((item) => isOpen(item.objectiveId))
      .map((item) => [item.objectiveId, (period === "RAG" ? item.ragNotes : item.notes) ?? ""]));
    const photos: DeckPhoto[] = on("fotos")
      ? (await loadPhotos(loaded, year)).filter(inPeriod(period)).filter((file) => drafts || !file.draft)
        .map((file) => ({ id: file.id, goalId: file.goalTemplateId, caption: file.fileName }))
      : [];
    const finance = on("financeiro") ? lastReport(await financeReports(year), period)?.data ?? null : null;
    const preview = drafts && goals.some((goal) => periodStatus(statusOf.get(goal.objectiveId), period) === "DRAFT");

    const html = buildDeckHtml({
      year, period, goals, followUps, notes, photos, finance, preview,
      showSituation: on("situacao"), showJustifications: on("justificativas"), generatedAt: new Date(),
    });
    await storage.createAuditLog({
      accountId: account.id, year, period, action: "EXPORT_PRESENTATION", details: JSON.stringify({ drafts, relatorio: PERIOD_NAMES[period] }),
    });
    let photoOrigin = "";
    try { photoOrigin = process.env.AWS_ENDPOINT_URL_S3 ? new URL(process.env.AWS_ENDPOINT_URL_S3).origin : ""; } catch { /* endereço inválido */ }
    res.setHeader("Content-Security-Policy", deckContentSecurityPolicy(photoOrigin));
    res.setHeader("Cache-Control", "no-store");
    return res.type("html").send(html);
  });
}
