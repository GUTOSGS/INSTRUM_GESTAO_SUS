import { Fragment, useMemo, useState, useEffect } from "react";
import { FollowUpSummary } from "@/components/goal-follow-up";
import { useQuery } from "@tanstack/react-query";
import { useParams, useLocation, useSearch } from "wouter";
import { getQueryFn } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ArrowLeft,
  FileDown,
  AlertTriangle,
  CheckCircle2,
  Target,
} from "lucide-react";
import type { GoalTemplate, GoalResult } from "@shared/schema";
import { useAuth } from "@/lib/auth";
import { isRagTab, pasObjectivePath, pasYearFromPath } from "@/lib/pas-years";

interface DirectiveTree {
  id: number;
  name: string;
  objectives: {
    id: number;
    code: string;
    name: string;
  }[];
}

interface GoalsData {
  templates: GoalTemplate[];
  results: GoalResult[];
  objectiveStatus: {
    status: string;
    ragStatus?: string;
  };
}

const PERIODS = ["Q1", "Q2", "Q3", "RAG"] as const;
const QUARTERS = ["Q1", "Q2", "Q3"] as const;
type Period = typeof PERIODS[number];
/** O Tailwind só inclui classes escritas por extenso. */
const GRID = { 3: "grid-cols-3", 4: "grid-cols-4" } as Record<number, string>;

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);
  return isMobile;
}

export default function ConferenciaPage() {
  const params = useParams<{ id: string }>();
  const objectiveId = parseInt(params.id, 10);
  const [, navigate] = useLocation();
  const pasYear = pasYearFromPath(window.location.pathname);
  const isPas = pasYear !== null;
  const apiPrefix = isPas ? `/api/pas-${pasYear}` : "/api";
  const { seesHistory } = useAuth();
  const search = useSearch();
  const isRag = isPas && isRagTab(search);
  // Na PAS, os RDQAs e o RAG são conferidos em separado; no RAG, os RDQAs aparecem para comparar.
  const periods: readonly Period[] = isPas && !isRag ? QUARTERS : PERIODS;
  const required: readonly Period[] = isRag ? ["RAG"] : periods;
  const objectivePath = isPas ? pasObjectivePath(pasYear, objectiveId, isRag) : `/objective/${objectiveId}`;
  const isMobile = useIsMobile();

  const { data: tree } = useQuery<DirectiveTree[]>({
    queryKey: [`${apiPrefix}/directives`],
  });

  const { data: goalsData, isLoading } = useQuery<GoalsData>({
    queryKey: [apiPrefix, "objectives", objectiveId, "goals"],
    queryFn: getQueryFn({ on401: "returnNull" }),
    enabled: isPas || seesHistory,
    gcTime: 0,
  });

  const objective = tree
    ?.flatMap((d) =>
      d.objectives.map((o) => ({ ...o, directiveName: d.name }))
    )
    .find((o) => o.id === objectiveId);

  const stats = useMemo(() => {
    if (!goalsData?.templates) return null;
    const totalRows = goalsData.templates.length;
    const counts: Record<string, number> = { Q1: 0, Q2: 0, Q3: 0, RAG: 0 };
    const pendencias: { actions: string; missing: string[] }[] =
      [];

    for (const tmpl of goalsData.templates) {
      const missing: string[] = [];
      for (const p of periods) {
        const result = goalsData.results?.find(
          (r) => r.goalTemplateId === tmpl.id && r.period === p
        );
        if (result?.resultValue && result.resultValue.trim() !== "") {
          counts[p]++;
        } else if (required.includes(p)) {
          missing.push(p);
        }
      }
      if (missing.length > 0) {
        pendencias.push({
          actions: tmpl.actions || tmpl.metaDescription || "",
          missing,
        });
      }
    }

    return { totalRows, counts, pendencias };
  }, [goalsData, isPas, isRag]);

  const handleExport = (format: "txt" | "pdf") => {
    if (isPas) return;
    window.open(
      `/api/objectives/${objectiveId}/export/${format}`,
      "_blank"
    );
  };

  const isDraft =
    ((isRag ? goalsData?.objectiveStatus?.ragStatus : goalsData?.objectiveStatus?.status) ?? "DRAFT") === "DRAFT";

  if (isLoading) {
    return (
      <div className="mx-auto max-w-7xl px-3 sm:px-4 py-6">
        <Skeleton className="h-8 w-64 mb-4" />
        <Skeleton className="h-48 w-full mb-4" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  if (isDraft && !isLoading) {
    return (
      <div className="mx-auto max-w-4xl px-3 sm:px-4 py-16 text-center">
        <AlertTriangle className="h-12 w-12 text-amber-500 mx-auto mb-4" />
        <h2 className="text-xl font-bold mb-2">
          {isRag ? "RAG ainda não finalizado" : "Objetivo ainda não finalizado"}
        </h2>
        <p className="text-muted-foreground mb-4">
          Finalize {isRag ? "o RAG" : "o objetivo"} para acessar a página de conferência.
        </p>
        <Button
          variant="secondary"
          className="h-11"
          onClick={() => navigate(objectivePath)}
          data-testid="button-back-draft"
        >
          <ArrowLeft className="h-4 w-4 mr-1" /> Voltar ao Objetivo
        </Button>
      </div>
    );
  }

  const mobileConfCards = goalsData?.templates.map((tmpl) => {
    const getVal = (p: string) => {
      const r = goalsData.results?.find(
        (gr) => gr.goalTemplateId === tmpl.id && gr.period === p
      );
      return r?.resultValue || "";
    };

    return (
      <Card key={tmpl.id} className="p-3" data-testid={`card-conf-${tmpl.id}`}>
        <div className="min-w-0 flex-1 mb-2">
            {tmpl.metaDescription && (
              <p className="font-medium text-xs text-primary mb-0.5">
                {tmpl.metaDescription}
              </p>
            )}
            {tmpl.actions && (
              <p className="text-xs text-foreground">{tmpl.actions}</p>
            )}
        </div>
        <div className={`grid ${GRID[periods.length]} gap-1.5 mt-2`}>
          {periods.map((p) => {
            const val = getVal(p);
            return (
              <div
                key={p}
                className={`text-center p-2 rounded text-xs ${val ? "bg-blue-50 dark:bg-blue-950/30" : "bg-amber-50 dark:bg-amber-950/30"}`}
              >
                <p className="text-[10px] text-muted-foreground mb-0.5">{p}</p>
                <p className="font-medium">
                  {val || <span className="text-muted-foreground">—</span>}
                </p>
              </div>
            );
          })}
        </div>
        <div className="mt-2 space-y-2">
          {periods.map((p) => (
            <FollowUpSummary
              key={p}
              period={p}
              result={goalsData.results?.find((gr) => gr.goalTemplateId === tmpl.id && gr.period === p)}
            />
          ))}
        </div>
      </Card>
    );
  });

  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-4 py-4 sm:py-6">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => navigate(objectivePath)}
        className="mb-3 sm:mb-4 h-10"
        data-testid="button-back-conferencia"
      >
        <ArrowLeft className="h-4 w-4 mr-1" /> Voltar ao Objetivo
      </Button>

      {objective && (
        <div className="mb-4 sm:mb-6">
          <p className="text-xs sm:text-sm text-muted-foreground mb-1">
            {objective.directiveName}
          </p>
          <h2
            className="text-base sm:text-xl font-bold mb-2 leading-tight"
            data-testid="text-conferencia-title"
          >
            Conferência{isRag && ` do RAG ${pasYear}`} — {objective.name}
          </h2>
        </div>
      )}

      {stats && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 mb-4 sm:mb-6">
          <Card className="p-3 sm:p-4">
            <h4 className="font-semibold text-sm mb-3 flex items-center gap-2">
              <Target className="h-4 w-4" /> Resumo
            </h4>
            <div className="space-y-2 text-sm">
              <p>
                Total de linhas (metas):{" "}
                <span className="font-bold" data-testid="text-total-rows">
                  {stats.totalRows}
                </span>
              </p>
              <div className={`grid ${GRID[periods.length]} gap-1.5 sm:gap-2`}>
                {periods.map((p) => (
                  <div
                    key={p}
                    className="text-center p-1.5 sm:p-2 rounded bg-muted/50"
                  >
                    <p className="text-[10px] sm:text-xs text-muted-foreground">
                      {p}
                    </p>
                    <p className="font-bold text-sm" data-testid={`text-filled-${p}`}>
                      {stats.counts[p]}/{stats.totalRows}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </Card>

          <Card className="p-3 sm:p-4">
            <h4 className="font-semibold text-sm mb-3 flex items-center gap-2">
              {stats.pendencias.length > 0 ? (
                <>
                  <AlertTriangle className="h-4 w-4 text-amber-500" />{" "}
                  Pendências ({stats.pendencias.length})
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" /> Sem
                  pendências
                </>
              )}
            </h4>
            {stats.pendencias.length > 0 ? (
              <div
                className="max-h-48 overflow-y-auto space-y-1.5 text-xs"
                data-testid="list-pendencias"
              >
                {stats.pendencias.slice(0, 30).map((p, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-1.5 sm:gap-2 p-1.5 rounded bg-amber-50 dark:bg-amber-950/30"
                  >
                    <span className="text-muted-foreground truncate hidden sm:inline">
                      {p.actions.substring(0, 80)}
                    </span>
                    <span className="shrink-0 font-medium text-amber-600">
                      faltando {p.missing.join(", ")}
                    </span>
                  </div>
                ))}
                {stats.pendencias.length > 30 && (
                  <p className="text-muted-foreground text-center">
                    ...e mais {stats.pendencias.length - 30}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-sm text-emerald-600">
                {isRag ? "Todas as metas têm resultado no RAG." : "Todos os períodos estão preenchidos."}
              </p>
            )}
          </Card>
        </div>
      )}

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 mb-4">
        {!isPas && <Button
          onClick={() => handleExport("txt")}
          variant="outline"
          size="sm"
          className="h-11 sm:h-9"
          data-testid="button-export-txt-conf"
        >
          <FileDown className="h-4 w-4 mr-1" /> Exportar TXT
        </Button>}
        {!isPas && <Button
          onClick={() => handleExport("pdf")}
          variant="outline"
          size="sm"
          className="h-11 sm:h-9"
          data-testid="button-export-pdf-conf"
        >
          <FileDown className="h-4 w-4 mr-1" /> Exportar PDF
        </Button>}
      </div>

      {isMobile ? (
        <div className="space-y-2" data-testid="conferencia-mobile-cards">
          {mobileConfCards}
        </div>
      ) : (
        <div className="overflow-x-auto border rounded-lg">
          <table className="w-full text-sm" data-testid="table-conferencia">
            <thead>
              <tr className="bg-muted/50 border-b">
                <th className="text-left px-3 py-2 font-medium min-w-[200px]">
                  Meta / Ações
                </th>
                <th className="text-left px-3 py-2 font-medium min-w-[120px]">
                  Indicador
                </th>
                <th className="text-left px-3 py-2 font-medium w-24">
                  Linha-Base
                </th>
                <th className="text-left px-3 py-2 font-medium w-20">Meta</th>
                <th className="text-left px-3 py-2 font-medium w-16">Unid.</th>
                {periods.map((p) => (
                  <th key={p} className="text-center px-3 py-2 font-medium w-20 bg-blue-50 dark:bg-blue-950">{p}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {goalsData?.templates.map((tmpl) => {
                const getVal = (p: string) => {
                  const r = goalsData.results?.find(
                    (gr) => gr.goalTemplateId === tmpl.id && gr.period === p
                  );
                  return r?.resultValue || "";
                };

                return (
                  <Fragment key={tmpl.id}>
                  <tr
                    className="border-b hover:bg-muted/30"
                    data-testid={`row-conf-${tmpl.id}`}
                  >
                    <td className="px-3 py-2">
                      {tmpl.metaDescription && (
                        <p className="font-medium text-xs text-primary mb-0.5">
                          {tmpl.metaDescription}
                        </p>
                      )}
                      {tmpl.actions && (
                        <p className="text-xs">{tmpl.actions}</p>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">
                      {tmpl.monitoringIndicator}
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">
                      {tmpl.baselineIndicator}
                    </td>
                    <td className="px-3 py-2 text-xs font-medium">
                      {tmpl.planTarget}
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">
                      {tmpl.unitOfMeasure}
                    </td>
                    {periods.map((p) => {
                      const val = getVal(p);
                      return (
                        <td
                          key={p}
                          className={`px-3 py-2 text-center text-xs ${val ? "bg-blue-50/50 dark:bg-blue-950/30" : "bg-amber-50/50 dark:bg-amber-950/30"}`}
                        >
                          {val || (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                  {periods.some((p) => goalsData.results?.some((gr) => gr.goalTemplateId === tmpl.id && gr.period === p && (gr.justification || gr.actionsDone || gr.pendingIssues || gr.nextSteps || gr.evidence))) && (
                    <tr className="border-b" data-testid={`row-conf-follow-up-${tmpl.id}`}>
                      <td colSpan={5 + periods.length} className="px-3 pb-3 pt-0">
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 rounded-md bg-muted/30 p-2">
                          {periods.map((p) => (
                            <FollowUpSummary
                              key={p}
                              period={p}
                              result={goalsData.results?.find((gr) => gr.goalTemplateId === tmpl.id && gr.period === p)}
                            />
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
