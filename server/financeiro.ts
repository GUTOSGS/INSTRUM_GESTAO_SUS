/**
 * Situação financeira da saúde (SIOPS, Anexo 12 do RREO): gravação no banco,
 * atualização automática e rotas da tela /financeiro.
 *
 * Atualização automática gratuita: o Render (plano free) dorme sem acesso e não
 * tem cron grátis. Por isso o app confere ao iniciar, a cada 6 horas enquanto
 * está acordado e sempre que alguém abre a tela, e busca de novo no SIOPS
 * quando a última coleta tem mais de 24 horas. O administrador também pode
 * forçar com o botão "Atualizar do SIOPS".
 */
import type { Express, Request, Response } from "express";
import express from "express";
import { and, asc, eq, max } from "drizzle-orm";
import { db } from "./db";
import { siopsReports, type Account } from "@shared/schema";
import { BIMESTERS, DEFAULT_SIOPS_IBGE, DEFAULT_SIOPS_MUNICIPIO, type Bimester, type SiopsReport } from "@shared/siops";
import { fetchSiopsReport, parseSiopsReport, SiopsUnavailableError, type SiopsTarget } from "./siops";

const STALE_AFTER_MS = 24 * 60 * 60 * 1000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

export function siopsTarget(): SiopsTarget {
  return {
    ibge: (process.env.SIOPS_IBGE || DEFAULT_SIOPS_IBGE).replace(/\D/g, "").slice(0, 6),
    municipio: process.env.SIOPS_MUNICIPIO || DEFAULT_SIOPS_MUNICIPIO,
  };
}

export interface RefreshSummary {
  year: number;
  updated: number[];
  unchanged: number[];
  unavailable: number[];
  errors: Array<{ bimester: number; message: string }>;
  finishedAt: string;
}

const state: { running: Promise<RefreshSummary[]> | null; last: RefreshSummary[] | null; lastAttemptAt: number } = {
  running: null,
  last: null,
  lastAttemptAt: 0,
};

async function saveReport(ibge: string, report: SiopsReport, source: "SIOPS" | "ARQUIVO") {
  const values = {
    ibge,
    year: report.ano,
    bimester: report.bimestre,
    homologatedAt: report.homologadoEm,
    source,
    data: report,
    fetchedAt: new Date(),
  };
  await db
    .insert(siopsReports)
    .values(values)
    .onConflictDoUpdate({ target: [siopsReports.ibge, siopsReports.year, siopsReports.bimester], set: values });
}

async function storedReports(ibge: string, year: number) {
  return db
    .select()
    .from(siopsReports)
    .where(and(eq(siopsReports.ibge, ibge), eq(siopsReports.year, year)))
    .orderBy(asc(siopsReports.bimester));
}

/** Busca no SIOPS os bimestres do ano. Bimestres já homologados e iguais são só marcados como conferidos. */
export async function refreshYear(year: number): Promise<RefreshSummary> {
  const target = siopsTarget();
  const summary: RefreshSummary = { year, updated: [], unchanged: [], unavailable: [], errors: [], finishedAt: "" };
  const existing = new Map((await storedReports(target.ibge, year)).map((row) => [row.bimester, row]));
  const now = new Date();
  // Bimestre só existe depois que termina (o prazo de envio é 30 dias depois).
  const lastPossible = year < now.getFullYear() ? 6 : Math.min(6, Math.floor(now.getMonth() / 2));
  for (const bimester of BIMESTERS) {
    if (bimester > lastPossible) { summary.unavailable.push(bimester); continue; }
    try {
      const { report } = await fetchSiopsReport(target, year, bimester as Bimester);
      const previous = existing.get(bimester);
      if (previous && previous.source === "SIOPS" && previous.homologatedAt === report.homologadoEm) {
        await db.update(siopsReports).set({ fetchedAt: new Date() }).where(eq(siopsReports.id, previous.id));
        summary.unchanged.push(bimester);
      } else {
        await saveReport(target.ibge, report, "SIOPS");
        summary.updated.push(bimester);
      }
    } catch (error) {
      if (error instanceof SiopsUnavailableError) summary.unavailable.push(bimester);
      else summary.errors.push({ bimester, message: describeError(error) });
    }
  }
  summary.finishedAt = new Date().toISOString();
  return summary;
}

/** A página do SIOPS vem em ISO-8859-1; o navegador pode salvar em UTF-8. */
function decodeHtml(bytes: Buffer): string {
  const utf8 = new TextDecoder("utf-8").decode(bytes);
  return utf8.includes("\uFFFD") ? new TextDecoder("latin1").decode(bytes) : utf8;
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") return "O SIOPS demorou demais para responder.";
    const cause = (error as { cause?: { code?: string } }).cause?.code;
    if (cause) return `Não foi possível conectar ao SIOPS (${cause}).`;
    return error.message;
  }
  return String(error);
}

/** Atualiza o ano corrente e o anterior (que fecha o RAG). Uma execução por vez. */
export function refreshRecentYears(years?: number[]): Promise<RefreshSummary[]> {
  if (state.running) return state.running;
  const current = new Date().getFullYear();
  const list = years && years.length ? years : [current, current - 1];
  state.lastAttemptAt = Date.now();
  state.running = (async () => {
    const results: RefreshSummary[] = [];
    for (const year of list) results.push(await refreshYear(year));
    state.last = results;
    return results;
  })().finally(() => { state.running = null; });
  return state.running;
}

async function lastFetchAt(ibge: string): Promise<Date | null> {
  const [row] = await db.select({ value: max(siopsReports.fetchedAt) }).from(siopsReports).where(eq(siopsReports.ibge, ibge));
  return row?.value ?? null;
}

/** Dispara a coleta em segundo plano se a última tiver mais de 24 horas. */
export async function refreshIfStale(): Promise<void> {
  if (state.running || Date.now() - state.lastAttemptAt < 60 * 60 * 1000) return;
  const last = await lastFetchAt(siopsTarget().ibge);
  if (last && Date.now() - last.getTime() < STALE_AFTER_MS) return;
  refreshRecentYears().then(
    (results) => console.log(`[siops] coleta automática: ${JSON.stringify(results.map(({ year, updated, unchanged, errors }) => ({ year, updated, unchanged, errors: errors.length })))}`),
    (error) => console.error("[siops] coleta automática falhou:", error),
  );
}

export function startSiopsScheduler(): void {
  if (process.env.SIOPS_AUTO_REFRESH === "0") return;
  const check = () => refreshIfStale().catch((error) => console.error("[siops] verificação falhou:", error));
  setTimeout(check, 30_000).unref();
  setInterval(check, CHECK_EVERY_MS).unref();
}

export function registerFinanceRoutes(
  app: Express,
  deps: {
    requireAdminAccount: (req: Request, res: Response) => Promise<Account | null>;
    audit: (accountId: number, year: number, action: string, details: unknown) => Promise<void>;
  },
): void {
  app.get("/api/financeiro", async (req, res) => {
    const target = siopsTarget();
    const year = Number(req.query.ano) || new Date().getFullYear();
    const [rows, yearRows, last] = await Promise.all([
      storedReports(target.ibge, year),
      db.selectDistinct({ year: siopsReports.year }).from(siopsReports).where(eq(siopsReports.ibge, target.ibge)),
      lastFetchAt(target.ibge),
    ]);
    refreshIfStale().catch(() => undefined);
    res.setHeader("Cache-Control", "no-store");
    return res.json({
      ibge: target.ibge,
      municipio: target.municipio,
      year,
      years: yearRows.map((row) => row.year).sort((a, b) => b - a),
      lastFetchAt: last,
      refreshing: Boolean(state.running),
      lastRefresh: state.last,
      reports: rows.map((row) => ({
        bimester: row.bimester,
        homologatedAt: row.homologatedAt,
        source: row.source,
        fetchedAt: row.fetchedAt,
        data: row.data,
      })),
    });
  });

  app.post("/api/admin/financeiro/atualizar", async (req, res) => {
    const account = await deps.requireAdminAccount(req, res);
    if (!account) return;
    const year = Number(req.body?.ano);
    const years = Number.isInteger(year) && year >= 2013 && year <= 2099 ? [year] : undefined;
    const results = await refreshRecentYears(years);
    await deps.audit(account.id, years?.[0] ?? new Date().getFullYear(), "SIOPS_REFRESH", results);
    return res.json({ results });
  });

  // Plano B: o administrador salva a página do SIOPS (Ctrl+S) e envia o arquivo.
  app.post(
    "/api/admin/financeiro/importar",
    express.raw({ type: () => true, limit: "5mb" }),
    async (req, res) => {
      const account = await deps.requireAdminAccount(req, res);
      if (!account) return;
      const raw = Buffer.isBuffer(req.body) ? decodeHtml(req.body) : "";
      if (!raw) return res.status(400).json({ message: "Envie o arquivo HTML salvo da página do SIOPS." });
      let report: SiopsReport;
      try {
        report = parseSiopsReport(raw);
      } catch (error) {
        return res.status(400).json({ message: describeError(error) });
      }
      const target = siopsTarget();
      if (report.municipio && report.municipio.toUpperCase() !== target.municipio.toUpperCase()) {
        return res.status(400).json({ message: `O arquivo é do município "${report.municipio}", não de ${target.municipio}.` });
      }
      await saveReport(target.ibge, report, "ARQUIVO");
      await deps.audit(account.id, report.ano, "SIOPS_IMPORT", { bimester: report.bimestre, homologadoEm: report.homologadoEm });
      return res.json({ year: report.ano, bimester: report.bimestre, homologatedAt: report.homologadoEm });
    },
  );
}
