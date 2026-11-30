import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, ExternalLink, Info, Printer, RefreshCw, Upload } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import {
  ASPS_MINIMUM_PERCENT,
  BIMESTER_LABELS,
  SUBFUNCTION_LABELS,
  economicCategoryTotals,
  officialAspsPercent,
  officialPhase,
  type Bimester,
  type ExpenseLine,
  type RevenueLine,
  type SiopsReport,
} from "@shared/siops";

interface StoredReport {
  bimester: Bimester;
  homologatedAt: string | null;
  source: "SIOPS" | "ARQUIVO";
  fetchedAt: string;
  data: SiopsReport;
}
interface RefreshSummary {
  year: number;
  updated: number[];
  unchanged: number[];
  unavailable: number[];
  errors: Array<{ bimester: number; message: string }>;
}
interface FinanceData {
  ibge: string;
  municipio: string;
  year: number;
  years: number[];
  lastFetchAt: string | null;
  refreshing: boolean;
  lastRefresh: RefreshSummary[] | null;
  reports: StoredReport[];
}

const SIOPS_PAGE = "http://siops.datasus.gov.br/consleirespfiscal.php";
const PHASE_COLORS = { empenhada: "#004552", liquidada: "#00a888", paga: "#2f7fd8" } as const;
const PHASE_LABELS = { empenhada: "Empenhada", liquidada: "Liquidada", paga: "Paga" } as const;
const QUADRIMESTERS: Array<{ label: string; months: string; bimester: Bimester }> = [
  { label: "RDQA 1", months: "jan–abr", bimester: 2 },
  { label: "RDQA 2", months: "jan–ago", bimester: 4 },
  { label: "RDQA 3 / RAG", months: "jan–dez", bimester: 6 },
];

const brl = (value: number | null | undefined) =>
  value === null || value === undefined ? "—" : value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const brlShort = (value: number | null | undefined) => {
  if (value === null || value === undefined) return "—";
  const abs = Math.abs(value);
  if (abs >= 1e9) return `R$ ${(value / 1e9).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} bi`;
  if (abs >= 1e6) return `R$ ${(value / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  if (abs >= 1e3) return `R$ ${(value / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mil`;
  return brl(value);
};
const pctText = (value: number | null | undefined) =>
  value === null || value === undefined ? "—" : `${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
const ratio = (part: number | null | undefined, total: number | null | undefined) =>
  part === null || part === undefined || !total ? null : (part / total) * 100;
const dateTime = (value: string | null) => (value ? new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "nunca");
const shortLabel = (line: ExpenseLine) => (line.chave in SUBFUNCTION_LABELS ? SUBFUNCTION_LABELS[line.chave as keyof typeof SUBFUNCTION_LABELS] : line.rotulo);
const cleanLabel = (text: string) =>
  text.replace(/\s*-?\s*\([IVXL]+\)\s*(=.*)?$/i, "").replace(/\s+/g, " ").trim();

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "ok" | "alert" }) {
  return (
    <div className="rounded-xl border bg-card p-3 shadow-sm">
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone === "alert" ? "text-[#c2410c]" : ""}`}>{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function MoneyTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border bg-background p-2 text-xs shadow-md">
      <p className="mb-1 font-semibold">{payload[0].payload.fullName ?? label}</p>
      {payload.map((item: any) => (
        <div key={item.dataKey} className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: item.color }} />
          <span className="flex-1">{item.name}</span>
          <span className="tabular-nums">{brl(item.value)}</span>
        </div>
      ))}
    </div>
  );
}

function RevenueTable({ title, lines, total }: { title: string; lines: RevenueLine[]; total: RevenueLine | null }) {
  const rows = total ? [...lines, total] : lines;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="py-2 pr-2 font-medium">{title}</th>
            <th className="py-2 px-2 text-right font-medium">Previsão atualizada</th>
            <th className="py-2 px-2 text-right font-medium">Realizada até o bimestre</th>
            <th className="py-2 pl-2 text-right font-medium">% realizado</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((line, index) => {
            const strong = line === total || /\([IVXL]+\)/.test(line.rotulo);
            return (
              <tr key={`${line.rotulo}-${index}`} className={`border-b last:border-0 ${strong ? "font-semibold" : ""}`}>
                <td className={`py-1.5 pr-2 ${strong ? "" : "pl-3 text-muted-foreground"}`}>{cleanLabel(line.rotulo)}</td>
                <td className="py-1.5 px-2 text-right tabular-nums">{brl(line.previsaoAtualizada)}</td>
                <td className="py-1.5 px-2 text-right tabular-nums">{brl(line.realizada)}</td>
                <td className="py-1.5 pl-2 text-right tabular-nums">{pctText(line.percentual)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function FinanceiroPage() {
  const [, navigate] = useLocation();
  const { isAdmin } = useAuth();
  const { toast } = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const initialYear = Number(new URLSearchParams(window.location.search).get("ano")) || new Date().getFullYear();
  const [year, setYear] = useState(initialYear);
  const [bimester, setBimester] = useState<Bimester | null>(null);

  const { data, isLoading, error } = useQuery<FinanceData>({ queryKey: [`/api/financeiro?ano=${year}`] });

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("ano", String(year));
    window.history.replaceState(null, "", url);
  }, [year]);

  const reports = data?.reports ?? [];
  const byBimester = useMemo(() => new Map(reports.map((r) => [r.bimester, r])), [reports]);
  useEffect(() => {
    if (!reports.length) { setBimester(null); return; }
    if (!bimester || !byBimester.has(bimester)) setBimester(reports[reports.length - 1].bimester);
  }, [reports, byBimester, bimester]);

  const selected = bimester ? byBimester.get(bimester) ?? null : null;
  const report = selected?.data ?? null;

  const invalidate = () => queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/api/financeiro") });

  const refresh = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/admin/financeiro/atualizar", { ano: year })).json() as Promise<{ results: RefreshSummary[] }>,
    onSuccess: ({ results }) => {
      invalidate();
      const r = results[0];
      const problems = r.errors.map((e) => `${e.bimester}º bim: ${e.message}`).join(" · ");
      toast({
        title: r.errors.length && !r.updated.length && !r.unchanged.length ? "Não foi possível consultar o SIOPS" : "SIOPS consultado",
        description: [
          r.updated.length ? `Atualizados: ${r.updated.map((b) => `${b}º`).join(", ")} bimestre.` : "",
          r.unchanged.length ? `Sem mudança: ${r.unchanged.map((b) => `${b}º`).join(", ")}.` : "",
          problems ? `Falhas: ${problems}. Use "Importar página do SIOPS" se persistir.` : "",
        ].filter(Boolean).join(" ") || "Nenhum bimestre disponível ainda.",
        variant: r.errors.length && !r.updated.length && !r.unchanged.length ? "destructive" : "default",
      });
    },
    onError: (e: Error) => toast({ title: "Falha ao atualizar", description: e.message, variant: "destructive" }),
  });

  const importFile = useMutation({
    mutationFn: async (file: File) => {
      const res = await fetch("/api/admin/financeiro/importar", {
        method: "POST",
        body: await file.arrayBuffer(),
        headers: { "Content-Type": "application/octet-stream" },
        credentials: "include",
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || res.statusText);
      return body as { year: number; bimester: Bimester; homologatedAt: string | null };
    },
    onSuccess: (r) => {
      invalidate();
      setYear(r.year);
      setBimester(r.bimester);
      toast({ title: "Página do SIOPS importada", description: `${r.bimester}º bimestre de ${r.year}${r.homologatedAt ? `, homologado em ${r.homologatedAt}` : ""}.` });
    },
    onError: (e: Error) => toast({ title: "Arquivo não aceito", description: e.message, variant: "destructive" }),
  });

  const yearOptions = useMemo(() => {
    const current = new Date().getFullYear();
    return Array.from(new Set([current, current - 1, current - 2, ...(data?.years ?? []), year])).sort((a, b) => b - a);
  }, [data?.years, year]);

  // Série do % aplicado em ASPS por bimestre.
  const aspsSeries = reports.map((r) => ({
    name: `${r.bimester}º bim`,
    empenhada: r.data.apuracao.percentual.empenhada,
    liquidada: r.data.apuracao.percentual.liquidada,
  }));

  const subfunctionRows = report
    ? report.despesasTotais.linhas
        .filter((line) => (line.dotacaoAtualizada ?? 0) > 0 || (line.empenhada ?? 0) > 0)
        .map((line) => ({ name: shortLabel(line), fullName: shortLabel(line), empenhada: line.empenhada, liquidada: line.liquidada, paga: line.paga }))
    : [];

  const phase = report ? officialPhase(report.bimestre) : "liquidada";
  const official = report ? officialAspsPercent(report) : null;
  const transfers = report?.receitasAdicionais;
  const union = transfers?.linhas.find((l) => /Uni[aã]o/i.test(l.rotulo));
  const state = transfers?.linhas.find((l) => /Estado/i.test(l.rotulo));
  const categories = report ? economicCategoryTotals(report) : null;
  const findLine = (lines: ExpenseLine[], key: ExpenseLine["chave"]) => lines.find((l) => l.chave === key) ?? null;

  return (
    <div className="mx-auto max-w-6xl space-y-4 px-3 py-4 sm:px-4 print:max-w-none">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Button variant="ghost" size="sm" className="-ml-2 mb-1 print:hidden" onClick={() => navigate("/")}>
            <ArrowLeft className="mr-1 h-4 w-4" /> Início
          </Button>
          <h2 className="text-xl font-semibold">Situação financeira da saúde</h2>
          <p className="text-sm text-muted-foreground">
            SIOPS · Anexo 12 do RREO (receitas e despesas com ações e serviços públicos de saúde) · {data?.municipio ?? "Varginha"} (IBGE {data?.ibge ?? "317070"})
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Select value={String(year)} onValueChange={(v) => { setYear(Number(v)); setBimester(null); }}>
            <SelectTrigger className="w-28" data-testid="select-year"><SelectValue /></SelectTrigger>
            <SelectContent>
              {yearOptions.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
            </SelectContent>
          </Select>
          {isAdmin && (
            <>
              <Button size="sm" onClick={() => refresh.mutate()} disabled={refresh.isPending} data-testid="button-siops-refresh">
                <RefreshCw className={`mr-1 h-4 w-4 ${refresh.isPending ? "animate-spin" : ""}`} />
                {refresh.isPending ? "Consultando o SIOPS..." : "Atualizar do SIOPS"}
              </Button>
              <Button size="sm" variant="outline" onClick={() => fileInput.current?.click()} disabled={importFile.isPending} data-testid="button-siops-import">
                <Upload className="mr-1 h-4 w-4" /> Importar página do SIOPS
              </Button>
              <input
                ref={fileInput}
                type="file"
                accept=".html,.htm,text/html"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) importFile.mutate(file);
                  e.target.value = "";
                }}
              />
            </>
          )}
          <Button size="sm" variant="outline" onClick={() => window.print()}>
            <Printer className="mr-1 h-4 w-4" /> Imprimir
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>Última consulta ao SIOPS: {dateTime(data?.lastFetchAt ?? null)}{data?.refreshing ? " (atualizando agora...)" : ""}</span>
        {selected && (
          <span>
            Período exibido: {selected.data.rotuloPeriodo}
            {selected.homologatedAt ? `, dados homologados em ${selected.homologatedAt}` : ""}
            {selected.source === "ARQUIVO" ? " (importado de arquivo)" : ""}
          </span>
        )}
        <a href={SIOPS_PAGE} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline print:hidden">
          Conferir no SIOPS <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      {isLoading && <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24" />)}</div>}
      {error && <Card className="p-4 text-sm text-destructive">Não foi possível carregar: {(error as Error).message}</Card>}

      {data && !reports.length && (
        <Card className="space-y-2 p-4 text-sm">
          <p className="font-medium">Ainda não há dados do SIOPS de {year} no sistema.</p>
          <p className="text-muted-foreground">
            O app consulta o SIOPS sozinho uma vez por dia{data.refreshing ? " e está consultando agora: recarregue a página em um minuto" : ""}.
            {isAdmin ? " Você pode usar \"Atualizar do SIOPS\" para buscar já." : " Um administrador pode buscar agora."}
          </p>
        </Card>
      )}

      {reports.length > 0 && (
        <div className="flex flex-wrap gap-2 print:hidden" role="tablist" aria-label="Bimestre">
          {reports.map((r) => (
            <Button
              key={r.bimester}
              size="sm"
              variant={r.bimester === bimester ? "default" : "outline"}
              onClick={() => setBimester(r.bimester)}
              data-testid={`tab-bimester-${r.bimester}`}
            >
              {BIMESTER_LABELS[r.bimester]}
            </Button>
          ))}
        </div>
      )}

      {report && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi
              label="Aplicado em ASPS (LC 141)"
              value={pctText(official)}
              sub={`Mínimo ${ASPS_MINIMUM_PERCENT}% · base: despesa ${PHASE_LABELS[phase].toLowerCase()}`}
              tone={official !== null && official < ASPS_MINIMUM_PERCENT ? "alert" : "ok"}
            />
            <Kpi
              label="Valor aplicado em ASPS"
              value={brlShort(report.apuracao.valorAplicado[phase])}
              sub={`Mínimo exigido ${brlShort(report.apuracao.minimo)} · excedente ${brlShort(report.apuracao.diferenca[phase])}`}
            />
            <Kpi
              label="Receita base (impostos + transf.)"
              value={brlShort(report.receitasBase.total?.realizada)}
              sub={`${pctText(report.receitasBase.total?.percentual)} da previsão atualizada`}
            />
            <Kpi
              label="Transferências para a saúde"
              value={brlShort(transfers?.total?.realizada)}
              sub={`União ${brlShort(union?.realizada)} · Estado ${brlShort(state?.realizada)}`}
            />
            <Kpi
              label="Despesa total com saúde"
              value={brlShort(report.despesasTotais.total?.[phase])}
              sub={`${PHASE_LABELS[phase]} · ${pctText(ratio(report.despesasTotais.total?.[phase], report.despesasTotais.total?.dotacaoAtualizada))} da dotação atualizada`}
            />
            <Kpi
              label="Executada com recursos próprios"
              value={brlShort(report.despesasTotais.recursosProprios?.[phase])}
              sub={`${pctText(ratio(report.despesasTotais.recursosProprios?.[phase], report.despesasTotais.total?.[phase]))} da despesa total com saúde`}
            />
            <Kpi
              label="Empenhado / liquidado / pago"
              value={brlShort(report.despesasTotais.total?.empenhada)}
              sub={`Liquidado ${brlShort(report.despesasTotais.total?.liquidada)} · pago ${brlShort(report.despesasTotais.total?.paga)}`}
            />
            <Kpi
              label="Restos a pagar não processados"
              value={brlShort(report.despesasTotais.total?.restosAPagar)}
              sub="Empenhado e ainda não liquidado"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            <Card className="p-4">
              <h3 className="font-semibold">Percentual aplicado em ASPS por bimestre</h3>
              <p className="mb-2 text-xs text-muted-foreground">Acumulado no ano. Linha tracejada: mínimo de 15% (LC 141/2012).</p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={aspsSeries} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} domain={[0, (max: number) => Math.max(20, Math.ceil(max / 5) * 5)]} tickFormatter={(v) => `${v}%`} width={44} />
                    <Tooltip formatter={(v: number) => pctText(v)} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <ReferenceLine y={ASPS_MINIMUM_PERCENT} stroke="#c2410c" strokeDasharray="6 4" label={{ value: "15%", position: "insideBottomRight", fontSize: 11, fill: "#c2410c" }} />
                    <Line type="monotone" dataKey="liquidada" name="Despesa liquidada" stroke={PHASE_COLORS.liquidada} strokeWidth={2} dot />
                    <Line type="monotone" dataKey="empenhada" name="Despesa empenhada" stroke={PHASE_COLORS.empenhada} strokeWidth={2} dot />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-4">
              <h3 className="font-semibold">Despesa total com saúde por subfunção</h3>
              <p className="mb-2 text-xs text-muted-foreground">Recursos próprios e transferidos, acumulado até o {report.rotuloPeriodo.toLowerCase()}.</p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={subfunctionRows} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => brlShort(v).replace("R$ ", "")} />
                    <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11 }} />
                    <Tooltip content={<MoneyTooltip />} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    {(["empenhada", "liquidada", "paga"] as const).map((key) => (
                      <Bar key={key} dataKey={key} name={PHASE_LABELS[key]} fill={PHASE_COLORS[key]} radius={[0, 3, 3, 0]} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <Card className="p-4">
            <h3 className="font-semibold">Despesas por subfunção e origem do recurso</h3>
            <p className="mb-2 text-xs text-muted-foreground">
              Valores {PHASE_LABELS[phase].toLowerCase()}s acumulados. "Recursos próprios (ASPS)" entra no cálculo dos 15%; "Transferências e outras" são pagas com recursos da União, do Estado e outros (não computadas no mínimo).
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-2 font-medium">Subfunção</th>
                    <th className="py-2 px-2 text-right font-medium">Dotação atualizada</th>
                    <th className="py-2 px-2 text-right font-medium">Empenhada</th>
                    <th className="py-2 px-2 text-right font-medium">Liquidada</th>
                    <th className="py-2 px-2 text-right font-medium">Paga</th>
                    <th className="py-2 px-2 text-right font-medium">% liquidado</th>
                    <th className="py-2 px-2 text-right font-medium">Recursos próprios (ASPS)</th>
                    <th className="py-2 pl-2 text-right font-medium">Transferências e outras</th>
                  </tr>
                </thead>
                <tbody>
                  {[...report.despesasTotais.linhas, ...(report.despesasTotais.total ? [report.despesasTotais.total] : [])].map((line) => {
                    const isTotal = line.chave === "total";
                    const own = isTotal ? report.despesasAsps.total : findLine(report.despesasAsps.linhas, line.chave);
                    const other = isTotal ? report.despesasNaoComputadas.total : findLine(report.despesasNaoComputadas.linhas, line.chave);
                    return (
                      <tr key={line.rotulo} className={`border-b last:border-0 ${isTotal ? "font-semibold" : ""}`}>
                        <td className="py-1.5 pr-2">{isTotal ? "Total" : shortLabel(line)}</td>
                        <td className="py-1.5 px-2 text-right tabular-nums">{brl(line.dotacaoAtualizada)}</td>
                        <td className="py-1.5 px-2 text-right tabular-nums">{brl(line.empenhada)}</td>
                        <td className="py-1.5 px-2 text-right tabular-nums">{brl(line.liquidada)}</td>
                        <td className="py-1.5 px-2 text-right tabular-nums">{brl(line.paga)}</td>
                        <td className="py-1.5 px-2 text-right tabular-nums">{pctText(ratio(line.liquidada, line.dotacaoAtualizada))}</td>
                        <td className="py-1.5 px-2 text-right tabular-nums">{brl(own?.[phase])}</td>
                        <td className="py-1.5 pl-2 text-right tabular-nums">{brl(other?.[phase])}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 [&>*]:min-w-0">
            <Card className="p-4 lg:col-span-1">
              <h3 className="font-semibold">Correntes x capital</h3>
              <p className="mb-2 text-xs text-muted-foreground">
                Aproxima os blocos de financiamento: Manutenção (custeio) e Estruturação (investimento).
              </p>
              {categories && (
                <table className="w-full text-sm">
                  <tbody>
                    {(["correntes", "capital"] as const).map((kind) => (
                      <tr key={kind} className="border-b last:border-0">
                        <td className="py-1.5 pr-2">{kind === "correntes" ? "Despesas correntes" : "Despesas de capital"}</td>
                        <td className="py-1.5 pl-2 text-right tabular-nums">{brl(categories[kind][phase])}</td>
                        <td className="py-1.5 pl-2 text-right text-xs tabular-nums text-muted-foreground">
                          {pctText(ratio(categories[kind][phase], (categories.correntes[phase] ?? 0) + (categories.capital[phase] ?? 0)))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
            <Card className="p-4 lg:col-span-2">
              <h3 className="font-semibold">Quadrimestres (RDQA)</h3>
              <p className="mb-2 text-xs text-muted-foreground">Valores acumulados no ano até o fim de cada quadrimestre.</p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="py-2 pr-2 font-medium">Relatório</th>
                      <th className="py-2 px-2 text-right font-medium">% ASPS</th>
                      <th className="py-2 px-2 text-right font-medium">Receita base</th>
                      <th className="py-2 px-2 text-right font-medium">Transferências saúde</th>
                      <th className="py-2 pl-2 text-right font-medium">Despesa total saúde</th>
                    </tr>
                  </thead>
                  <tbody>
                    {QUADRIMESTERS.map((q) => {
                      const r = byBimester.get(q.bimester)?.data;
                      const p = officialPhase(q.bimester);
                      return (
                        <tr key={q.label} className="border-b last:border-0">
                          <td className="py-1.5 pr-2">{q.label} <span className="text-xs text-muted-foreground">({q.months})</span></td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{r ? pctText(officialAspsPercent(r)) : "—"}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{r ? brlShort(r.receitasBase.total?.realizada) : "—"}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{r ? brlShort(r.receitasAdicionais.total?.realizada) : "—"}</td>
                          <td className="py-1.5 pl-2 text-right tabular-nums">{r ? brlShort(r.despesasTotais.total?.[p]) : "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          <Card className="space-y-4 p-4">
            <h3 className="font-semibold">Receitas</h3>
            <RevenueTable title="Impostos e transferências constitucionais (base do mínimo)" lines={report.receitasBase.linhas} total={report.receitasBase.total} />
            <RevenueTable title="Receitas adicionais para a saúde (não entram na base)" lines={report.receitasAdicionais.linhas} total={report.receitasAdicionais.total} />
          </Card>

          <Card className="flex gap-2 p-4 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-1">
              <p>
                Fonte: SIOPS (Ministério da Saúde), Demonstrativo da Lei de Responsabilidade Fiscal, Anexo 12 do RREO, conforme dados declarados e homologados pelo município.
                O app consulta o SIOPS automaticamente uma vez por dia (e quando um administrador clica em "Atualizar do SIOPS").
              </p>
              <p>
                Regra da LC 141/2012: nos cinco primeiros bimestres o cumprimento é acompanhado pela despesa liquidada; no 6º bimestre (exercício), pela empenhada,
                descontados os restos a pagar sem disponibilidade financeira.
              </p>
              {selected?.homologatedAt && <Badge variant="outline">Homologado em {selected.homologatedAt}</Badge>}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
