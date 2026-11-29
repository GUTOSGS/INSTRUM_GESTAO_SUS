import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getQueryFn } from "@/lib/queryClient";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Archive,
  CalendarClock,
  Download,
  FileSearch,
  LockKeyhole,
  Search,
} from "lucide-react";
import { usePasYears } from "@/lib/pas-years";

interface ArchivedGoalResult {
  period: "Q1" | "Q2" | "Q3" | "RAG";
  resultValue: string;
  updatedAt: string | null;
}

interface ArchivedGoal {
  id: number;
  year: number;
  cycle: string;
  directiveName: string;
  objectiveId: number;
  objectiveCode: string;
  objectiveName: string;
  originalCode: string | null;
  metaDescription: string;
  actions: string;
  monitoringIndicator: string;
  baselineIndicator: string;
  planTarget: string;
  unitOfMeasure: string;
  archivedAt: string | null;
  archivedReason: string;
  results: ArchivedGoalResult[];
}

interface ArchivedGoalsResponse {
  year: number | null;
  total: number;
  items: ArchivedGoal[];
}

const PERIODS = ["Q1", "Q2", "Q3", "RAG"] as const;

function cycleLabel(cycle: string, year: number) {
  if (cycle.startsWith("PAS_")) return `PAS ${year}`;
  if (cycle === "RDQA_2025") return "Ciclo 2021–2025";
  return cycle.replaceAll("_", " ");
}

function formatArchiveDate(value: string | null) {
  if (!value) return "Registro do ciclo histórico";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

export default function AdminArchivedGoalsPanel() {
  const { data: pasYears } = usePasYears();
  const [year, setYear] = useState("all");
  const [search, setSearch] = useState("");
  const { data, isLoading } = useQuery<ArchivedGoalsResponse>({
    queryKey: [`/api/admin/archived-goals?year=${year}`],
    queryFn: getQueryFn({ on401: "returnNull" }),
  });

  const items = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase("pt-BR");
    if (!normalizedSearch) return data?.items || [];
    return (data?.items || []).filter((item) =>
      [
        item.directiveName,
        item.objectiveCode,
        item.objectiveName,
        item.originalCode,
        item.metaDescription,
        item.archivedReason,
      ].some((value) => value?.toLocaleLowerCase("pt-BR").includes(normalizedSearch))
    );
  }, [data?.items, search]);

  const handleExport = (format: "txt" | "pdf" | "xlsx") => {
    window.open(`/api/admin/export/archived/${format}?year=${year}`, "_blank");
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-56 w-full" />
      </div>
    );
  }

  if (!data) {
    return <p className="text-sm text-muted-foreground">Não foi possível carregar o histórico arquivado.</p>;
  }

  return (
    <div className="space-y-4 sm:space-y-6" data-testid="admin-archived-goals">
      <Card className="p-4 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Archive className="h-5 w-5 text-primary" />
              <h3 className="text-lg font-semibold">Histórico de resultados preenchidos</h3>
            </div>
            <p className="max-w-2xl text-sm text-muted-foreground">
              Consulta somente para leitura do ciclo 2021–2025, dos resultados recuperados da PAS 2026 e das metas substituídas.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              variant="outline"
              className="h-11 lg:h-10"
              onClick={() => handleExport("txt")}
              data-testid="button-export-archived-txt"
            >
              <Download className="mr-2 h-4 w-4" />
              Exportar TXT
            </Button>
            <Button
              variant="outline"
              className="h-11 lg:h-10"
              onClick={() => handleExport("pdf")}
              data-testid="button-export-archived-pdf"
            >
              <Download className="mr-2 h-4 w-4" />
              Exportar PDF
            </Button>
            <Button
              variant="outline"
              className="h-11 lg:h-10"
              onClick={() => handleExport("xlsx")}
              data-testid="button-export-archived-xlsx"
            >
              <Download className="mr-2 h-4 w-4" />
              Exportar Excel
            </Button>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-[220px_1fr]">
          <div className="space-y-1.5">
            <Label htmlFor="archived-year">Ciclo</Label>
            <Select value={year} onValueChange={setYear}>
              <SelectTrigger id="archived-year" className="h-11" data-testid="select-archived-year">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os ciclos</SelectItem>
                <SelectItem value="2025">Ciclo 2021–2025</SelectItem>
                {(pasYears ?? []).map((item) => (
                  <SelectItem key={item.year} value={String(item.year)}>PAS {item.year}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="archived-search">Pesquisar</Label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="archived-search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Código, objetivo, meta ou motivo..."
                className="h-11 pl-9"
                data-testid="input-archived-search"
              />
            </div>
          </div>
        </div>
      </Card>

      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {items.length} {items.length === 1 ? "meta encontrada" : "metas encontradas"}
        </p>
        <Badge variant="secondary" className="gap-1">
          <LockKeyhole className="h-3 w-3" />
          Somente leitura
        </Badge>
      </div>

      {items.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-2 p-10 text-center">
          <FileSearch className="h-8 w-8 text-muted-foreground" />
          <p className="font-medium">Nenhuma meta arquivada encontrada</p>
          <p className="text-sm text-muted-foreground">
            Não há resultados preservados para o ciclo e a pesquisa selecionados.
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          {items.map((item) => (
            <Card key={item.id} className="overflow-hidden">
              <div className="border-b bg-muted/30 p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge>{cycleLabel(item.cycle, item.year)}</Badge>
                      <Badge variant="outline">{item.objectiveCode}</Badge>
                      <Badge variant="secondary">
                        Código original: {item.originalCode || "não informado"}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">{item.directiveName}</p>
                    <h4 className="font-semibold leading-snug">{item.objectiveName}</h4>
                  </div>
                  <div className="shrink-0 text-xs text-muted-foreground sm:text-right">
                    <div className="flex items-center gap-1.5 sm:justify-end">
                      <CalendarClock className="h-3.5 w-3.5" />
                      {item.archivedAt ? "Arquivada em " : ""}
                      {formatArchiveDate(item.archivedAt)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-5 p-4 sm:p-5">
                <div className="grid gap-4 lg:grid-cols-2">
                  <div>
                    <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Meta</p>
                    <p className="text-sm">{item.metaDescription || "Sem descrição registrada."}</p>
                  </div>
                  <div>
                      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Situação do registro</p>
                    <p className="text-sm">{item.archivedReason}</p>
                  </div>
                  {item.actions && (
                    <div>
                      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Ações</p>
                      <p className="whitespace-pre-wrap text-sm">{item.actions}</p>
                    </div>
                  )}
                  {item.monitoringIndicator && (
                    <div>
                      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Indicador</p>
                      <p className="text-sm">{item.monitoringIndicator}</p>
                    </div>
                  )}
                </div>

                <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Resultados preservados</p>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {PERIODS.map((period) => {
                      const result = item.results.find((entry) => entry.period === period);
                      return (
                        <div key={period} className="rounded-md border p-3">
                          <p className="mb-1 text-xs font-semibold text-muted-foreground">{period}</p>
                          <p className="min-h-5 whitespace-pre-wrap text-sm">
                            {result?.resultValue || "Sem resultado"}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}