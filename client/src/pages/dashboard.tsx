import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, Download, FilterX, Printer, Search, X, ExternalLink, Info } from "lucide-react";
import { usePasYears, currentPasYear, pasObjectivePath } from "@/lib/pas-years";
import { SITUATIONS, SITUATION_LABELS, type Situation } from "@shared/goal-classification";

type Period = "Q1" | "Q2" | "Q3" | "RAG";
const PERIODS: Period[] = ["Q1", "Q2", "Q3", "RAG"];
const PERIOD_LABELS: Record<Period, string> = { Q1: "RDQA 1", Q2: "RDQA 2", Q3: "RDQA 3", RAG: "RAG (anual)" };
const PERIOD_SHORT: Record<Period, string> = { Q1: "RDQA 1", Q2: "RDQA 2", Q3: "RDQA 3", RAG: "RAG" };
const PERIOD_MONTHS: Record<Period, string> = { Q1: "jan–abr", Q2: "mai–ago", Q3: "set–dez", RAG: "ano" };

/** Cores das situações (validadas para daltonismo; ordem fixa, como no consolidado). */
const SITUATION_COLORS: Record<Situation, string> = {
  ATINGIDA: "#008a5e",
  NAO_ATINGIDA: "#e8772e",
  SEM_APURACAO: "#2f7fd8",
  POSSIVEL_NSA: "#d95f9e",
  SEM_RESULTADO: "#8c6d1f",
  REQUER_VALIDACAO: "#6a4ce2",
};
const PERIOD_COLORS: Record<Period, string> = { Q1: "#004552", Q2: "#00a888", Q3: "#2f7fd8", RAG: "#8c6d1f" };
const MUTED = "#d4d8dc";

interface PeriodCell {
  result: string;
  situation: Situation | null;
  parameter: number | null;
  justification: string;
  updatedAt: string | null;
  /** Período em rascunho visto sem login: o resultado não é enviado. */
  hidden: boolean;
}
interface DashboardGoal {
  id: number;
  code: string;
  description: string;
  indicator: string;
  unit: string;
  target: string;
  sector: string;
  programmed: boolean;
  nature: "CUMULATIVA" | "NAO_CUMULATIVA";
  lowerIsBetter: boolean;
  directiveId: number;
  directiveLabel: string;
  directiveName: string;
  directiveNumber: number;
  objectiveId: number;
  objectiveLabel: string;
  objectiveName: string;
  objectiveStatus: string;
  periods: Record<Period, PeriodCell>;
}
interface DashboardData {
  year: number;
  generatedAt: string;
  goals: DashboardGoal[];
}

interface Filters {
  period: Period;
  directive: number | null;
  objective: number | null;
  sector: string | null;
  situation: Situation | "NAO_PROGRAMADA" | null;
  search: string;
}

const pct = (part: number, total: number) => (total > 0 ? (part / total) * 100 : 0);
const fmtPct = (value: number) => `${value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const fmtNum = (value: number | null) =>
  value === null ? "" : value.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

function readFiltersFromUrl(): Partial<Filters> & { year?: number } {
  const params = new URLSearchParams(window.location.search);
  const num = (key: string) => (params.get(key) ? Number(params.get(key)) : null);
  const period = params.get("periodo") as Period | null;
  const situation = params.get("situacao") as Filters["situation"];
  return {
    year: num("ano") ?? undefined,
    period: period && PERIODS.includes(period) ? period : undefined,
    directive: num("diretriz"),
    objective: num("objetivo"),
    sector: params.get("setor"),
    situation: situation && ([...SITUATIONS, "NAO_PROGRAMADA"] as string[]).includes(situation) ? situation : null,
    search: params.get("busca") ?? "",
  };
}

const SHOW_SITUATION_KEY = "painel:mostrar-situacao";

/** O link manda; sem indicação nele, vale a última escolha feita neste navegador. */
function readShowSituation(): boolean {
  const fromUrl = new URLSearchParams(window.location.search).get("mostrar_situacao");
  if (fromUrl !== null) return fromUrl !== "0";
  try {
    return window.localStorage.getItem(SHOW_SITUATION_KEY) !== "0";
  } catch {
    return true;
  }
}

function countSituations(goals: DashboardGoal[], period: Period) {
  const counts = Object.fromEntries(SITUATIONS.map((s) => [s, 0])) as Record<Situation, number>;
  let programmed = 0;
  for (const goal of goals) {
    const situation = goal.periods[period].situation;
    if (!goal.programmed || !situation) continue;
    programmed++;
    counts[situation]++;
  }
  // `programmed` conta só as que têm situação publicada; `planned`, todas as programadas.
  const planned = goals.filter((goal) => goal.programmed).length;
  return { counts, programmed, planned, total: goals.length, notProgrammed: goals.length - planned };
}

/** Linha de gráfico 100% empilhado: percentuais + contagens por situação. */
function stackedRow(name: string, goals: DashboardGoal[], period: Period, extra: Record<string, unknown> = {}) {
  const { counts, programmed } = countSituations(goals, period);
  const row: Record<string, unknown> = { name, n: programmed, ...extra };
  for (const s of SITUATIONS) {
    row[s] = pct(counts[s], programmed);
    row[`${s}_n`] = counts[s];
  }
  return row;
}

function SituationBadge({ situation, programmed, hidden }: { situation: Situation | null; programmed: boolean; hidden: boolean }) {
  if (programmed && hidden) {
    return <span className="inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground">Em preenchimento</span>;
  }
  if (!programmed || !situation) {
    return <span className="inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground">Não programada</span>;
  }
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] font-medium">
      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: SITUATION_COLORS[situation] }} aria-hidden />
      {SITUATION_LABELS[situation]}
    </span>
  );
}

function StackTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-md border bg-background p-2 text-xs shadow-md">
      <p className="mb-1 font-semibold">{row.fullName ?? label} <span className="font-normal text-muted-foreground">(n={row.n})</span></p>
      {SITUATIONS.filter((s) => row[`${s}_n`] > 0).map((s) => (
        <div key={s} className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: SITUATION_COLORS[s] }} />
          <span className="flex-1">{SITUATION_LABELS[s]}</span>
          <span className="tabular-nums">{row[`${s}_n`]} ({fmtPct(row[s])})</span>
        </div>
      ))}
      <p className="mt-1 text-[10px] text-muted-foreground">Clique para filtrar</p>
    </div>
  );
}

function SituationLegend({ selected, onSelect }: { selected: Filters["situation"]; onSelect: (s: Situation) => void }) {
  return (
    <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 pt-2 text-xs">
      {SITUATIONS.map((s) => (
        <button
          key={s}
          type="button"
          onClick={() => onSelect(s)}
          className={`flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-muted ${selected && selected !== s ? "opacity-40" : ""}`}
          data-testid={`legend-${s}`}
        >
          <span className="h-3 w-3 rounded-sm" style={{ background: SITUATION_COLORS[s] }} />
          {SITUATION_LABELS[s]}
        </button>
      ))}
    </div>
  );
}

function KpiTile({ label, value, sub, color, active, onClick, testId }: {
  label: string; value: string; sub?: string; color?: string; active?: boolean; onClick?: () => void; testId: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      data-testid={testId}
      className={`rounded-xl border bg-card p-3 text-left shadow-sm transition ${onClick ? "hover:border-primary/50 hover:shadow" : ""} ${active ? "ring-2 ring-primary" : ""}`}
    >
      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {color && <span className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />}
        {label}
      </div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </button>
  );
}

function csvEscape(value: unknown) {
  const text = String(value ?? "").replace(/\r?\n/g, " ");
  return /[;"]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export default function DashboardPage() {
  const [, navigate] = useLocation();
  const initial = useMemo(readFiltersFromUrl, []);
  const { data: pasYears, isLoading: yearsLoading } = usePasYears();
  const [year, setYear] = useState<number | null>(initial.year ?? null);
  const activeYear = year ?? currentPasYear(pasYears);
  const [showSituation, setShowSituation] = useState(readShowSituation);
  const [filters, setFilters] = useState<Filters>({
    period: initial.period ?? "Q1",
    directive: initial.directive ?? null,
    objective: initial.objective ?? null,
    sector: initial.sector ?? null,
    // Com a situação oculta, só o recorte "Não programadas" continua valendo.
    situation: showSituation || initial.situation === "NAO_PROGRAMADA" ? initial.situation ?? null : null,
    search: initial.search ?? "",
  });
  const [sortKey, setSortKey] = useState<"code" | "situation">("code");
  const [periodChosen, setPeriodChosen] = useState(Boolean(initial.period));

  const { data, isLoading, error } = useQuery<DashboardData>({
    queryKey: [`/api/pas-${activeYear}/dashboard`],
    enabled: activeYear !== null,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const goals = data?.goals ?? [];
  const hiddenGoals = goals.filter((g) => g.periods[filters.period].hidden).length;
  const anyHidden = goals.some((g) => PERIODS.some((p) => g.periods[p].hidden));

  // Abre no último período com algum resultado preenchido.
  useEffect(() => {
    if (periodChosen || goals.length === 0) return;
    const latest = [...PERIODS].reverse().find((p) => goals.some((g) => g.periods[p].result.trim()));
    if (latest) setFilters((f) => ({ ...f, period: latest }));
  }, [goals, periodChosen]);

  // Filtros ficam na URL: o link do painel já abre com o mesmo recorte.
  useEffect(() => {
    const params = new URLSearchParams();
    if (activeYear) params.set("ano", String(activeYear));
    params.set("periodo", filters.period);
    if (filters.directive) params.set("diretriz", String(filters.directive));
    if (filters.objective) params.set("objetivo", String(filters.objective));
    if (filters.sector) params.set("setor", filters.sector);
    if (filters.situation) params.set("situacao", filters.situation);
    if (filters.search) params.set("busca", filters.search);
    params.set("mostrar_situacao", showSituation ? "1" : "0");
    window.history.replaceState(null, "", `/painel?${params.toString()}`);
  }, [filters, activeYear, showSituation]);

  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const toggle = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    setFilters((f) => {
      const next = { ...f, [key]: f[key] === value ? null : value };
      if (key === "directive" && next.directive !== f.directive) next.objective = null;
      return next;
    });
  const changeShowSituation = (show: boolean) => {
    setShowSituation(show);
    try {
      window.localStorage.setItem(SHOW_SITUATION_KEY, show ? "1" : "0");
    } catch {
      // Navegador sem armazenamento: a escolha vale só para esta visita.
    }
    if (!show) {
      // Filtro e ordenação por situação revelariam o que foi ocultado.
      setSortKey("code");
      setFilters((f) => (f.situation && f.situation !== "NAO_PROGRAMADA" ? { ...f, situation: null } : f));
    }
  };
  const setPeriod = (period: Period) => { setPeriodChosen(true); set({ period }); };

  const directives = useMemo(() => {
    const map = new Map<number, { id: number; label: string; name: string; number: number }>();
    for (const g of goals) map.set(g.directiveId, { id: g.directiveId, label: g.directiveLabel, name: g.directiveName, number: g.directiveNumber });
    return Array.from(map.values()).sort((a, b) => a.number - b.number);
  }, [goals]);
  const objectives = useMemo(() => {
    const map = new Map<number, { id: number; label: string; name: string; directiveId: number }>();
    for (const g of goals) map.set(g.objectiveId, { id: g.objectiveId, label: g.objectiveLabel, name: g.objectiveName, directiveId: g.directiveId });
    return Array.from(map.values());
  }, [goals]);
  const sectors = useMemo(() => Array.from(new Set(goals.map((g) => g.sector).filter(Boolean))).sort(), [goals]);

  /** Aplica todos os filtros, exceto os listados (cada gráfico ignora a própria dimensão). */
  const applyFilters = (skip: Array<keyof Filters> = []) => {
    const q = filters.search.trim().toLowerCase();
    return goals.filter((g) => {
      if (!skip.includes("directive") && filters.directive && g.directiveId !== filters.directive) return false;
      if (!skip.includes("objective") && filters.objective && g.objectiveId !== filters.objective) return false;
      if (!skip.includes("sector") && filters.sector && g.sector !== filters.sector) return false;
      if (!skip.includes("search") && q && !`${g.code} ${g.description} ${g.indicator}`.toLowerCase().includes(q)) return false;
      if (!skip.includes("situation") && filters.situation) {
        const s = g.periods[filters.period].situation;
        if (filters.situation === "NAO_PROGRAMADA" ? g.programmed : s !== filters.situation) return false;
      }
      return true;
    });
  };

  const filtered = useMemo(() => applyFilters(), [goals, filters]);
  const forKpis = useMemo(() => applyFilters(["situation"]), [goals, filters]);
  const kpi = countSituations(forKpis, filters.period);
  const kpiFilled = kpi.programmed - kpi.counts.SEM_RESULTADO;

  const periodRows = useMemo(() => {
    const base = applyFilters(["situation"]);
    return PERIODS.map((p) => {
      const row = stackedRow(PERIOD_SHORT[p], base, p, { period: p, fullName: `${PERIOD_LABELS[p]} (${PERIOD_MONTHS[p]})` });
      // Período ainda sem nenhum lançamento: barra cinza, sem situações.
      if ((row.SEM_RESULTADO_n as number) === row.n) {
        for (const s of SITUATIONS) row[s] = 0;
        row.vazio = 100;
      }
      return row;
    });
  }, [goals, filters]);

  const directiveRows = useMemo(() => {
    const base = applyFilters(["directive", "objective", "situation"]).filter((g) => !g.periods[filters.period].hidden);
    return directives.map((d) =>
      stackedRow(`${d.label}`, base.filter((g) => g.directiveId === d.id), filters.period, { id: d.id, fullName: `${d.label} · ${d.name}` })
    ).filter((row) => (row.n as number) > 0 || base.some((g) => g.directiveId === row.id));
  }, [goals, filters, directives]);

  const objectiveRows = useMemo(() => {
    const base = applyFilters(["objective", "situation"]).filter((g) => PERIODS.some((p) => !g.periods[p].hidden));
    return objectives
      .filter((o) => base.some((g) => g.objectiveId === o.id))
      .map((o) => {
        const own = base.filter((g) => g.objectiveId === o.id);
        const row: Record<string, unknown> = { id: o.id, name: `${o.label} ${o.name}`, short: o.label, fullName: `${o.label} · ${o.name}` };
        for (const p of PERIODS) {
          const c = countSituations(own, p);
          row[p] = pct(c.counts.ATINGIDA, c.programmed);
          row[`${p}_n`] = c.counts.ATINGIDA;
          row.n = c.planned;
        }
        return row;
      });
  }, [goals, filters, objectives]);

  const evolutionRows = useMemo(() => {
    const base = applyFilters(["situation"]);
    return PERIODS.map((p) => {
      const c = countSituations(base, p);
      const filled = c.programmed - c.counts.SEM_RESULTADO;
      return {
        name: PERIOD_SHORT[p],
        atingidas: filled > 0 ? pct(c.counts.ATINGIDA, c.programmed) : null,
        preenchidas: filled > 0 ? pct(filled, c.programmed) : null,
        hasData: filled > 0,
      };
    });
  }, [goals, filters]);
  const periodsWithData = new Set(PERIODS.filter((p, i) => evolutionRows[i].hasData));

  const exportCsv = () => {
    const header = [
      "Diretriz", "Objetivo", "Código", "Meta", "Indicador", "Unidade", `Meta ${activeYear}`, "Natureza", "Menor é melhor",
      ...PERIODS.flatMap((p) => [
        `${PERIOD_SHORT[p]} resultado`, `${PERIOD_SHORT[p]} parâmetro`,
        ...(showSituation ? [`${PERIOD_SHORT[p]} situação`] : []),
        `${PERIOD_SHORT[p]} justificativa`,
      ]),
    ];
    const lines = filtered.map((g) => [
      `${g.directiveLabel} · ${g.directiveName}`, `${g.objectiveLabel} ${g.objectiveName}`, g.code, g.description, g.indicator, g.unit,
      g.target, g.nature === "CUMULATIVA" ? "Cumulativa" : "Não cumulativa", g.lowerIsBetter ? "Sim" : "Não",
      ...PERIODS.flatMap((p) => {
        const cell = g.periods[p];
        const situation = g.programmed ? (cell.situation ? SITUATION_LABELS[cell.situation] : cell.hidden ? "Em preenchimento" : "") : "Não programada";
        return [cell.result, fmtNum(cell.parameter), ...(showSituation ? [situation] : []), cell.justification];
      }),
    ]);
    const csv = "﻿" + [header, ...lines].map((row) => row.map(csvEscape).join(";")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `painel_pas_${activeYear}_${filters.period}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const [showAll, setShowAll] = useState(false);
  const tableRows = useMemo(() => {
    const rows = [...filtered];
    if (sortKey === "situation") {
      const order = (g: DashboardGoal) => (g.programmed && g.periods[filters.period].situation ? SITUATIONS.indexOf(g.periods[filters.period].situation!) : 99);
      rows.sort((a, b) => order(b) - order(a));
    }
    return rows;
  }, [filtered, sortKey, filters.period]);
  const visibleRows = showAll ? tableRows : tableRows.slice(0, 50);

  const hasFilters = Boolean(filters.directive || filters.objective || filters.sector || filters.situation || filters.search);
  const chips: Array<{ label: string; clear: () => void }> = [];
  if (filters.directive) chips.push({ label: directives.find((d) => d.id === filters.directive)?.label ?? "Diretriz", clear: () => set({ directive: null, objective: null }) });
  if (filters.objective) chips.push({ label: `Objetivo ${objectives.find((o) => o.id === filters.objective)?.label ?? ""}`, clear: () => set({ objective: null }) });
  if (filters.sector) chips.push({ label: filters.sector, clear: () => set({ sector: null }) });
  if (filters.situation) chips.push({ label: filters.situation === "NAO_PROGRAMADA" ? "Não programadas" : SITUATION_LABELS[filters.situation], clear: () => set({ situation: null }) });
  if (filters.search) chips.push({ label: `“${filters.search}”`, clear: () => set({ search: "" }) });

  if (yearsLoading || (activeYear !== null && isLoading)) {
    return (
      <div className="mx-auto max-w-7xl space-y-4 px-3 py-6 sm:px-4">
        <Skeleton className="h-10 w-72" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-24" />)}</div>
        <Skeleton className="h-72" />
      </div>
    );
  }
  if (activeYear === null || error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p className="text-muted-foreground">{error ? "Não foi possível carregar o painel." : "Nenhuma PAS cadastrada."}</p>
        <Button variant="secondary" className="mt-4" onClick={() => navigate("/")}>Voltar</Button>
      </div>
    );
  }

  const periodLabel = `${PERIOD_LABELS[filters.period]} ${activeYear}`;

  return (
    <div className="dashboard-root mx-auto max-w-7xl space-y-4 px-3 py-4 sm:px-4 sm:py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Button variant="ghost" size="sm" className="-ml-2 mb-1 print:hidden" onClick={() => navigate("/")}>
            <ArrowLeft className="mr-1 h-4 w-4" /> Início
          </Button>
          <h2 className="text-xl font-semibold sm:text-2xl">Painel de metas da PAS {activeYear}</h2>
          <p className="text-sm text-muted-foreground">
            {showSituation
              ? "Situação das metas por quadrimestre (RDQA) e no RAG, com os critérios do Consolidado PAS/RDQA."
              : "Resultados das metas por quadrimestre (RDQA) e no RAG."}
            {data?.generatedAt && <> Dados de {new Date(data.generatedAt).toLocaleString("pt-BR")}.</>}
          </p>
        </div>
        <div className="flex gap-2 print:hidden">
          <Button variant="secondary" size="sm" onClick={exportCsv} data-testid="button-export-csv">
            <Download className="mr-1 h-4 w-4" /> Exportar planilha (CSV)
          </Button>
          <Button variant="secondary" size="sm" onClick={() => window.print()} data-testid="button-print">
            <Printer className="mr-1 h-4 w-4" /> Imprimir / PDF
          </Button>
        </div>
      </div>

      {/* Filtros */}
      <Card className="sticky top-[57px] z-40 space-y-2 p-3 print:static">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-6">
          <Select value={String(activeYear)} onValueChange={(v) => { setYear(Number(v)); setPeriodChosen(false); set({ directive: null, objective: null }); }}>
            <SelectTrigger data-testid="filter-year"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(pasYears ?? []).map((y) => <SelectItem key={y.year} value={String(y.year)}>PAS {y.year}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={filters.period} onValueChange={(v) => setPeriod(v as Period)}>
            <SelectTrigger data-testid="filter-period"><SelectValue /></SelectTrigger>
            <SelectContent>
              {PERIODS.map((p) => <SelectItem key={p} value={p}>{PERIOD_LABELS[p]} · {PERIOD_MONTHS[p]}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={filters.directive ? String(filters.directive) : "all"} onValueChange={(v) => set({ directive: v === "all" ? null : Number(v), objective: null })}>
            <SelectTrigger data-testid="filter-directive"><SelectValue placeholder="Diretriz" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as diretrizes</SelectItem>
              {directives.map((d) => <SelectItem key={d.id} value={String(d.id)}>{d.label} · {d.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={filters.objective ? String(filters.objective) : "all"} onValueChange={(v) => set({ objective: v === "all" ? null : Number(v) })}>
            <SelectTrigger data-testid="filter-objective"><SelectValue placeholder="Objetivo" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os objetivos</SelectItem>
              {objectives.filter((o) => !filters.directive || o.directiveId === filters.directive).map((o) => (
                <SelectItem key={o.id} value={String(o.id)}>{o.label} · {o.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {showSituation && (
            <Select value={filters.situation ?? "all"} onValueChange={(v) => set({ situation: v === "all" ? null : (v as Filters["situation"]) })}>
              <SelectTrigger data-testid="filter-situation"><SelectValue placeholder="Situação" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as situações</SelectItem>
                {SITUATIONS.map((s) => <SelectItem key={s} value={s}>{SITUATION_LABELS[s]}</SelectItem>)}
                <SelectItem value="NAO_PROGRAMADA">Não programadas</SelectItem>
              </SelectContent>
            </Select>
          )}
          {sectors.length > 0 ? (
            <Select value={filters.sector ?? "all"} onValueChange={(v) => set({ sector: v === "all" ? null : v })}>
              <SelectTrigger data-testid="filter-sector"><SelectValue placeholder="Setor" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os setores</SelectItem>
                {sectors.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
          ) : (
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={filters.search} onChange={(e) => set({ search: e.target.value })} placeholder="Buscar meta…" className="pl-8" data-testid="filter-search" />
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label
            className="flex cursor-pointer items-center gap-2 py-1 pr-2 text-sm font-medium print:hidden"
            title="Desmarque para esconder se a meta foi atingida, não atingida, requer validação etc. Vale para a tela, a impressão/PDF e a planilha."
          >
            <Checkbox checked={showSituation} onCheckedChange={(v) => changeShowSituation(v === true)} data-testid="checkbox-show-situation" />
            Mostrar situação das metas
          </label>
          {sectors.length > 0 && (
            <div className="relative w-56">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={filters.search} onChange={(e) => set({ search: e.target.value })} placeholder="Buscar meta…" className="h-8 pl-8" />
            </div>
          )}
          {chips.map((chip) => (
            <Badge key={chip.label} variant="secondary" className="gap-1 pr-1">
              {chip.label}
              <button type="button" onClick={chip.clear} aria-label={`Remover filtro ${chip.label}`} className="rounded hover:bg-background"><X className="h-3 w-3" /></button>
            </Badge>
          ))}
          {hasFilters && (
            <Button variant="ghost" size="sm" className="h-7" onClick={() => set({ directive: null, objective: null, sector: null, situation: null, search: "" })} data-testid="button-clear-filters">
              <FilterX className="mr-1 h-3.5 w-3.5" /> Limpar filtros
            </Button>
          )}
        </div>
      </Card>

      {hiddenGoals > 0 && (
        <Card className="flex gap-2 p-3 text-sm" data-testid="banner-draft-hidden">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <p>
            Neste período, {hiddenGoals} de {goals.length} metas são de objetivos ainda em preenchimento. Os resultados delas
            aparecem aqui quando o objetivo for finalizado e, até lá, ficam fora dos percentuais. Quem é da equipe vê tudo ao entrar.
          </p>
        </Card>
      )}

      {/* KPIs */}
      <div className={`grid grid-cols-2 gap-3 ${showSituation ? "sm:grid-cols-4 lg:grid-cols-8" : "sm:grid-cols-3"}`}>
        <KpiTile testId="kpi-total" label="Metas" value={String(kpi.total)} sub={`${kpi.planned} programadas (${fmtPct(pct(kpi.planned, kpi.total))})`} />
        <KpiTile
          testId="kpi-nao-programadas" label="Não programadas" value={String(kpi.notProgrammed)} sub={fmtPct(pct(kpi.notProgrammed, kpi.total))}
          active={filters.situation === "NAO_PROGRAMADA"} onClick={() => toggle("situation", "NAO_PROGRAMADA")}
        />
        {!showSituation && (
          <KpiTile testId="kpi-preenchidas" label="Com resultado preenchido" value={fmtPct(pct(kpiFilled, kpi.programmed))} sub={`${kpiFilled} de ${kpi.programmed}`} />
        )}
        {showSituation && SITUATIONS.map((s) => (
          <KpiTile
            key={s} testId={`kpi-${s}`} label={SITUATION_LABELS[s]} color={SITUATION_COLORS[s]}
            value={fmtPct(pct(kpi.counts[s], kpi.programmed))} sub={`${kpi.counts[s]} de ${kpi.programmed}`}
            active={filters.situation === s} onClick={() => toggle("situation", s)}
          />
        ))}
      </div>

      <div className={`grid gap-4 ${showSituation ? "lg:grid-cols-2" : ""}`}>
        {/* Situação por período */}
        {showSituation && (
          <Card className="p-4">
            <h3 className="font-semibold">Situação das programadas por período</h3>
            <p className="mb-2 text-xs text-muted-foreground">Clique em um período para analisá-lo; clique em uma cor para filtrar a situação.</p>
            <ResponsiveContainer width="100%" height={230}>
              <BarChart data={periodRows} layout="vertical" margin={{ left: 8, right: 16 }} barCategoryGap={10}>
                <CartesianGrid horizontal={false} stroke="#eceff1" />
                <XAxis type="number" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={64} tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                <Tooltip content={<StackTooltip />} cursor={{ fill: "rgba(0,69,82,0.06)" }} />
                {SITUATIONS.map((s) => (
                  <Bar
                    key={s} dataKey={s} stackId="a" fill={SITUATION_COLORS[s]} stroke="#fff" strokeWidth={2} isAnimationActive={false}
                    onClick={(row: any) => { setPeriod(row.period); toggle("situation", s); }} className="cursor-pointer"
                  >
                    {periodRows.map((row) => (
                      <Cell
                        key={String(row.period)}
                        fillOpacity={(row.period === filters.period ? 1 : 0.45) * (filters.situation && filters.situation !== s ? 0.35 : 1)}
                      />
                    ))}
                    <LabelList dataKey={s} position="center" formatter={(v: number) => (v >= 9 ? fmtPct(v) : "")} style={{ fill: "#fff", fontSize: 11, fontWeight: 600 }} />
                  </Bar>
                ))}
                <Bar dataKey="vazio" stackId="a" fill={MUTED} isAnimationActive={false} onClick={(row: any) => setPeriod(row.period)} className="cursor-pointer">
                  <LabelList dataKey="vazio" position="center" formatter={(v: number) => (v ? (anyHidden ? "Ainda sem resultados publicados" : "Ainda sem resultados lançados") : "")} style={{ fill: "#4b5560", fontSize: 11 }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            <SituationLegend selected={filters.situation === "NAO_PROGRAMADA" ? null : filters.situation} onSelect={(s) => toggle("situation", s)} />
          </Card>
        )}

        {/* Evolução */}
        <Card className="p-4">
          <h3 className="font-semibold">Evolução ao longo do ano</h3>
          <p className="mb-2 text-xs text-muted-foreground">{showSituation ? "Percentual de metas programadas atingidas e com resultado preenchido em cada período." : "Percentual de metas programadas com resultado preenchido em cada período."}</p>
          <ResponsiveContainer width="100%" height={230}>
            <LineChart data={evolutionRows} margin={{ left: 8, right: 32, top: 20 }}>
              <CartesianGrid vertical={false} stroke="#eceff1" />
              <XAxis dataKey="name" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} padding={{ left: 24, right: 24 }} />
              <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11 }} axisLine={false} tickLine={false} width={40} />
              <Tooltip formatter={(v: any, name: string) => [v === null || v === undefined ? "sem resultados" : fmtPct(Number(v)), name]} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {showSituation && (
                <Line type="linear" dataKey="atingidas" name="Atingidas" stroke={SITUATION_COLORS.ATINGIDA} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: "#fff" }} activeDot={{ r: 6 }} isAnimationActive={false}>
                  <LabelList dataKey="atingidas" position="top" formatter={(v: number | null) => (v ? fmtPct(v) : "")} style={{ fontSize: 11 }} />
                </Line>
              )}
              <Line type="linear" dataKey="preenchidas" name="Com resultado preenchido" stroke="#5b6670" strokeDasharray="4 3" strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: "#fff" }} isAnimationActive={false}>
                {!showSituation && <LabelList dataKey="preenchidas" position="top" formatter={(v: number | null) => (v ? fmtPct(v) : "")} style={{ fontSize: 11 }} />}
              </Line>
            </LineChart>
          </ResponsiveContainer>
        </Card>

        {/* Por diretriz */}
        {showSituation && (
          <Card className="p-4">
            <h3 className="font-semibold">Situação por diretriz · {periodLabel}</h3>
            <p className="mb-2 text-xs text-muted-foreground">Percentuais sobre as programadas de cada diretriz. Clique em uma barra para filtrar a diretriz.</p>
            <ResponsiveContainer width="100%" height={Math.max(200, directiveRows.length * 40 + 30)}>
              <BarChart data={directiveRows} layout="vertical" margin={{ left: 8, right: 16 }} barCategoryGap={8}>
                <CartesianGrid horizontal={false} stroke="#eceff1" />
                <XAxis type="number" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={96} tick={{ fontSize: 12 }} tickFormatter={(v, i) => `${v} (n=${directiveRows[i]?.n ?? 0})`} axisLine={false} tickLine={false} />
                <Tooltip content={<StackTooltip />} cursor={{ fill: "rgba(0,69,82,0.06)" }} />
                {SITUATIONS.map((s) => (
                  <Bar key={s} dataKey={s} stackId="a" fill={SITUATION_COLORS[s]} stroke="#fff" strokeWidth={2} isAnimationActive={false}
                    onClick={(row: any) => toggle("directive", row.id)} className="cursor-pointer">
                    {directiveRows.map((row) => (
                      <Cell key={String(row.id)} fillOpacity={(filters.directive && filters.directive !== row.id ? 0.3 : 1) * (filters.situation && filters.situation !== s ? 0.35 : 1)} />
                    ))}
                    <LabelList dataKey={s} position="center" formatter={(v: number) => (v >= 10 ? fmtPct(v) : "")} style={{ fill: "#fff", fontSize: 11, fontWeight: 600 }} />
                  </Bar>
                ))}
              </BarChart>
            </ResponsiveContainer>
            <SituationLegend selected={filters.situation === "NAO_PROGRAMADA" ? null : filters.situation} onSelect={(s) => toggle("situation", s)} />
          </Card>
        )}

        {/* Alcance por objetivo */}
        {showSituation && (
          <Card className="p-4">
            <h3 className="font-semibold">Metas atingidas por objetivo</h3>
            <p className="mb-2 text-xs text-muted-foreground">Percentual de programadas atingidas em cada RDQA. Clique em um objetivo para filtrar.</p>
            <ResponsiveContainer width="100%" height={Math.max(220, objectiveRows.length * 34 + 60)}>
              <BarChart data={objectiveRows} layout="vertical" margin={{ left: 8, right: 40 }} barCategoryGap={6} barGap={2}>
                <CartesianGrid horizontal={false} stroke="#eceff1" />
                <XAxis type="number" domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 11 }} tickFormatter={(v: string) => (v.length > 24 ? `${v.slice(0, 23)}…` : v)} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: "rgba(0,69,82,0.06)" }}
                  content={({ active, payload }: any) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload;
                    return (
                      <div className="rounded-md border bg-background p-2 text-xs shadow-md">
                        <p className="mb-1 font-semibold">{row.fullName} <span className="font-normal text-muted-foreground">(n={row.n})</span></p>
                        {PERIODS.filter((p) => periodsWithData.has(p)).map((p) => (
                          <div key={p} className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: PERIOD_COLORS[p] }} />
                            <span className="flex-1">{PERIOD_SHORT[p]}</span>
                            <span className="tabular-nums">{row[`${p}_n`]} ({fmtPct(row[p])})</span>
                          </div>
                        ))}
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {PERIODS.filter((p) => periodsWithData.has(p)).map((p) => (
                  <Bar key={p} dataKey={p} name={PERIOD_SHORT[p]} fill={PERIOD_COLORS[p]} radius={[0, 4, 4, 0]} isAnimationActive={false}
                    onClick={(row: any) => toggle("objective", row.id)} className="cursor-pointer">
                    {objectiveRows.map((row) => (
                      <Cell key={String(row.id)} fillOpacity={filters.objective && filters.objective !== row.id ? 0.3 : 1} />
                    ))}
                  </Bar>
                ))}
              </BarChart>
            </ResponsiveContainer>
          </Card>
        )}
      </div>

      {/* Tabela */}
      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold">Metas · {periodLabel}</h3>
            <p className="text-xs text-muted-foreground">{filtered.length} meta(s) no recorte atual. Clique no código para abrir o objetivo.</p>
          </div>
          {showSituation && (
            <div className="flex items-center gap-2 print:hidden">
              <span className="text-xs text-muted-foreground">Ordenar por</span>
              <Button size="sm" variant={sortKey === "code" ? "default" : "secondary"} className="h-7" onClick={() => setSortKey("code")}>Código</Button>
              <Button size="sm" variant={sortKey === "situation" ? "default" : "secondary"} className="h-7" onClick={() => setSortKey("situation")}>Situação</Button>
            </div>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm" data-testid="table-goals">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2 pr-2">Código</th>
                <th className="py-2 pr-2">Meta e indicador</th>
                <th className="py-2 pr-2">Meta {activeYear}</th>
                <th className="py-2 pr-2">Parâmetro</th>
                <th className="py-2 pr-2">Resultado</th>
                {showSituation && <th className="py-2 pr-2">Situação</th>}
                <th className="py-2">Justificativa</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((g) => {
                const cell = g.periods[filters.period];
                return (
                  <tr key={g.id} className="border-b align-top last:border-0 hover:bg-muted/40">
                    <td className="py-2 pr-2 font-medium">
                      <button type="button" className="inline-flex items-center gap-1 text-primary hover:underline" onClick={() => navigate(pasObjectivePath(activeYear, g.objectiveId))}>
                        {g.code || "—"} <ExternalLink className="h-3 w-3 print:hidden" />
                      </button>
                    </td>
                    <td className="max-w-md py-2 pr-2">
                      <p className="line-clamp-2">{g.description}</p>
                      <p className="line-clamp-1 text-xs text-muted-foreground">{g.indicator}</p>
                    </td>
                    <td className="py-2 pr-2 whitespace-nowrap">
                      {g.target || "—"} <span className="text-xs text-muted-foreground">{g.unit}</span>
                      <div className="text-[10px] text-muted-foreground">
                        {g.nature === "CUMULATIVA" ? "cumulativa" : "não cumulativa"}{g.lowerIsBetter ? " · menor é melhor" : ""}
                      </div>
                    </td>
                    <td className="py-2 pr-2 tabular-nums">{fmtNum(cell.parameter) || "—"}</td>
                    <td className="py-2 pr-2">{cell.result || <span className="text-muted-foreground">{!showSituation && g.programmed && cell.hidden ? "Em preenchimento" : "—"}</span>}</td>
                    {showSituation && <td className="py-2 pr-2"><SituationBadge situation={cell.situation} programmed={g.programmed} hidden={cell.hidden} /></td>}
                    <td className="max-w-xs py-2 text-xs text-muted-foreground"><p className="line-clamp-3">{cell.justification}</p></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {tableRows.length > 50 && (
          <div className="mt-3 text-center print:hidden">
            <Button variant="secondary" size="sm" onClick={() => setShowAll((v) => !v)}>
              {showAll ? "Mostrar só as 50 primeiras" : `Mostrar todas as ${tableRows.length} metas`}
            </Button>
          </div>
        )}
      </Card>

      {showSituation && (
        <Card className="flex gap-2 p-4 text-xs text-muted-foreground">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-1">
            <p><b>Como a situação é calculada.</b> Metas não cumulativas (percentuais, coberturas, razões, situação 0/1) comparam o resultado direto com a meta anual. Metas cumulativas (contagens) usam a meta anual ÷ 3 em cada RDQA e a meta anual no RAG. Nas metas em que menor é melhor, atinge quem fica igual ou abaixo do parâmetro.</p>
            <p>Campo vazio = Sem resultado. "Sem apuração" e "NSA" são situações distintas de zero. Resultado com texto misturado ou meta sem número comparável aparece como Requer validação. Meta anual vazia ou 0 = Não programada, fora do cálculo de alcance.</p>
            <p>A classificação é automática e apoia a análise; ela não substitui a conferência das entregas.</p>
          </div>
        </Card>
      )}
    </div>
  );
}
