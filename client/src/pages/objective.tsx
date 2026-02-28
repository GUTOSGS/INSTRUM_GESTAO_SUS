import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, useLocation } from "wouter";
import { useAuth } from "@/lib/auth";
import { apiRequest, queryClient, getQueryFn } from "@/lib/queryClient";
import { LoginModal } from "@/components/login-modal";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import {
  ArrowLeft,
  Save,
  Loader2,
  CalendarDays,
  Lock,
  PenLine,
  CheckCircle2,
  Clock,
  CircleDashed,
  Target,
  FileText,
  FileDown,
  ShieldCheck,
  Undo2,
  LockKeyhole,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { Entry, UpsertEntry, GoalTemplate, GoalResult } from "@shared/schema";

interface DirectiveTree {
  id: number;
  name: string;
  slug: string;
  objectives: {
    id: number;
    directiveId: number;
    code: string;
    name: string;
    slug: string;
    canEdit: boolean;
  }[];
}

const REPORT_YEAR = 2025;
const PERIODS = ["Q1", "Q2", "Q3", "RAG"] as const;
const STATUSES = [
  { value: "NAO_INICIADO", label: "Não Iniciado", icon: CircleDashed, color: "text-muted-foreground" },
  { value: "EM_ANDAMENTO", label: "Em Andamento", icon: Clock, color: "text-amber-500" },
  { value: "CONCLUIDO", label: "Concluído", icon: CheckCircle2, color: "text-emerald-500" },
] as const;

interface GoalsData {
  templates: GoalTemplate[];
  results: GoalResult[];
  canEdit: boolean;
  objectiveStatus: {
    status: "DRAFT" | "FINALIZED" | "REVIEWED";
    finalizedAt: string | null;
    reviewedAt: string | null;
  };
}

const OBJ_STATUS_LABELS: Record<string, { label: string; variant: "default" | "secondary" | "outline" | "destructive"; icon: any }> = {
  DRAFT: { label: "Em edição", variant: "secondary", icon: PenLine },
  FINALIZED: { label: "Finalizado", variant: "default", icon: LockKeyhole },
  REVIEWED: { label: "Conferido", variant: "default", icon: ShieldCheck },
};

export default function ObjectivePage() {
  const params = useParams<{ id: string }>();
  const objectiveId = parseInt(params.id, 10);
  const [, navigate] = useLocation();
  const { user, canEdit: userCanEdit } = useAuth();
  const { toast } = useToast();
  const [loginOpen, setLoginOpen] = useState(false);
  const [activePeriod, setActivePeriod] = useState<string>("Q1");
  const [formData, setFormData] = useState<Record<string, UpsertEntry>>({});
  const [goalFormData, setGoalFormData] = useState<Record<string, Record<string, string>>>({});

  const { data: tree } = useQuery<DirectiveTree[]>({
    queryKey: ["/api/directives"],
  });

  const { data: entries, isLoading: entriesLoading } = useQuery<Entry[]>({
    queryKey: ["/api/objectives", objectiveId.toString(), `entries?year=${REPORT_YEAR}`],
    queryFn: getQueryFn({ on401: "returnNull" }),
  });

  const { data: goalsData, isLoading: goalsLoading } = useQuery<GoalsData>({
    queryKey: ["/api/objectives", objectiveId, "goals"],
    queryFn: getQueryFn({ on401: "returnNull" }),
  });

  const objective = tree
    ?.flatMap((d) => d.objectives.map((o) => ({ ...o, directiveName: d.name })))
    .find((o) => o.id === objectiveId);

  const canEditPermission = user ? userCanEdit(objectiveId) : false;
  const objStatus = goalsData?.objectiveStatus?.status || "DRAFT";
  const isLocked = objStatus !== "DRAFT";
  const canEdit = canEditPermission && !isLocked;
  const hasGoals = (goalsData?.templates?.length ?? 0) > 0;

  useEffect(() => {
    if (entries) {
      const map: Record<string, UpsertEntry> = {};
      for (const period of PERIODS) {
        const entry = entries.find((e) => e.period === period);
        map[period] = {
          status: entry?.status || "NAO_INICIADO",
          resultado: entry?.resultado || "",
          evidencias: entry?.evidencias || "",
          observacoes: entry?.observacoes || "",
        };
      }
      setFormData(map);
    }
  }, [entries]);

  useEffect(() => {
    if (goalsData?.templates) {
      const map: Record<string, Record<string, string>> = {};
      for (const tmpl of goalsData.templates) {
        const key = tmpl.id.toString();
        map[key] = {};
        for (const p of PERIODS) {
          const existing = goalsData.results?.find(
            (r) => r.goalTemplateId === tmpl.id && r.period === p
          );
          map[key][p] = existing?.resultValue || "";
        }
      }
      setGoalFormData(map);
    }
  }, [goalsData]);

  const saveMutation = useMutation({
    mutationFn: async ({ period, data }: { period: string; data: UpsertEntry }) => {
      const res = await apiRequest(
        "PUT",
        `/api/objectives/${objectiveId}/entries/${period}?year=${REPORT_YEAR}`,
        data
      );
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["/api/objectives", objectiveId.toString()],
      });
      toast({ title: "Salvo com sucesso", description: `Dados do período ${activePeriod} atualizados.` });
    },
    onError: (err: Error) => {
      toast({ title: "Erro ao salvar", description: err.message, variant: "destructive" });
    },
  });

  const goalSaveMutation = useMutation({
    mutationFn: async () => {
      const updates = Object.entries(goalFormData).map(([templateId, periodValues]) => ({
        goalTemplateId: parseInt(templateId, 10),
        results: periodValues,
      }));
      const res = await apiRequest("PUT", `/api/objectives/${objectiveId}/goals`, { updates });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/objectives", objectiveId, "goals"] });
      toast({ title: "Metas salvas", description: "Resultados das metas atualizados com sucesso." });
    },
    onError: (err: Error) => {
      toast({ title: "Erro ao salvar metas", description: err.message, variant: "destructive" });
    },
  });

  const finalizeMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/objectives/${objectiveId}/finalize`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/objectives", objectiveId, "goals"] });
      toast({ title: "Objetivo finalizado", description: "Os resultados foram travados." });
    },
    onError: (err: Error) => {
      toast({ title: "Erro", description: err.message, variant: "destructive" });
    },
  });

  const unfinalizeMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/objectives/${objectiveId}/unfinalize`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/objectives", objectiveId, "goals"] });
      toast({ title: "Finalização desfeita", description: "Você pode editar novamente." });
    },
    onError: (err: Error) => {
      toast({ title: "Erro", description: err.message, variant: "destructive" });
    },
  });

  const reviewMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/objectives/${objectiveId}/review`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/objectives", objectiveId, "goals"] });
      toast({ title: "Objetivo conferido", description: "Marcado como conferido." });
    },
    onError: (err: Error) => {
      toast({ title: "Erro", description: err.message, variant: "destructive" });
    },
  });

  const handleSave = () => {
    if (!user) { setLoginOpen(true); return; }
    const data = formData[activePeriod];
    if (data) saveMutation.mutate({ period: activePeriod, data });
  };

  const handleGoalSave = () => {
    if (!user) { setLoginOpen(true); return; }
    goalSaveMutation.mutate();
  };

  const handleExport = (format: "txt" | "pdf") => {
    window.open(`/api/objectives/${objectiveId}/export/${format}`, "_blank");
  };

  const updateField = (period: string, field: keyof UpsertEntry, value: string) => {
    setFormData((prev) => ({ ...prev, [period]: { ...prev[period], [field]: value } }));
  };

  const updateGoalField = (templateId: number, period: string, value: string) => {
    setGoalFormData((prev) => ({
      ...prev,
      [templateId.toString()]: { ...prev[templateId.toString()], [period]: value },
    }));
  };

  const getEntryForPeriod = (period: string) => entries?.find((e) => e.period === period);

  const getPeriodStatusIcon = (period: string) => {
    const entry = getEntryForPeriod(period);
    const status = entry?.status || "NAO_INICIADO";
    const s = STATUSES.find((st) => st.value === status);
    if (!s) return null;
    const Icon = s.icon;
    return <Icon className={`h-3.5 w-3.5 ${s.color}`} />;
  };

  const groupedTemplates = useMemo(() => {
    if (!goalsData?.templates) return [];
    const groups: { metaNo: string; metaDescription: string; items: GoalTemplate[] }[] = [];
    let current: typeof groups[0] | null = null;

    for (const tmpl of goalsData.templates) {
      if (!current || current.metaNo !== (tmpl.metaNo || "")) {
        current = { metaNo: tmpl.metaNo || "", metaDescription: tmpl.metaDescription || "", items: [tmpl] };
        groups.push(current);
      } else {
        current.items.push(tmpl);
      }
    }
    return groups;
  }, [goalsData?.templates]);

  if (!objective && !entriesLoading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-center">
        <p className="text-muted-foreground">Objetivo não encontrado.</p>
        <Button variant="secondary" className="mt-4" onClick={() => navigate("/")}>Voltar</Button>
      </div>
    );
  }

  const statusInfo = OBJ_STATUS_LABELS[objStatus] || OBJ_STATUS_LABELS.DRAFT;
  const StatusIcon = statusInfo.icon;

  return (
    <>
      <div className="mx-auto max-w-7xl px-4 py-6">
        <Button variant="ghost" size="sm" onClick={() => navigate("/")} className="mb-4" data-testid="button-back">
          <ArrowLeft className="h-4 w-4 mr-1" /> Voltar
        </Button>

        {objective ? (
          <div className="mb-6">
            <p className="text-sm text-muted-foreground mb-1">{objective.directiveName}</p>
            <div className="flex items-center gap-3 flex-wrap">
              <Badge variant="outline">{objective.code}</Badge>
              <h2 className="text-xl font-bold" data-testid="text-objective-title">{objective.name}</h2>
              <Badge variant={statusInfo.variant} className="gap-1" data-testid="badge-objective-status">
                <StatusIcon className="h-3 w-3" />
                {statusInfo.label}
              </Badge>
              {canEditPermission && !isLocked && (
                <Badge variant="default" className="ml-auto gap-1">
                  <PenLine className="h-3 w-3" /> Pode editar
                </Badge>
              )}
              {isLocked && canEditPermission && (
                <Badge variant="secondary" className="ml-auto gap-1">
                  <Lock className="h-3 w-3" /> Travado
                </Badge>
              )}
            </div>
          </div>
        ) : (
          <div className="mb-6 space-y-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-8 w-96" />
          </div>
        )}

        <div className="flex items-center gap-2 mb-4 flex-wrap">
          <CalendarDays className="h-4 w-4 text-muted-foreground" />
          <Badge variant="secondary" data-testid="badge-year">Ano {REPORT_YEAR}</Badge>
        </div>

        {canEditPermission && (
          <div className="flex items-center gap-2 mb-6 flex-wrap" data-testid="status-actions">
            {objStatus === "DRAFT" && (
              <Button
                onClick={() => finalizeMutation.mutate()}
                disabled={finalizeMutation.isPending}
                variant="default"
                size="sm"
                data-testid="button-finalize"
              >
                {finalizeMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <LockKeyhole className="h-4 w-4 mr-1" />}
                Finalizar Objetivo
              </Button>
            )}
            {objStatus === "FINALIZED" && (
              <>
                <Button onClick={() => reviewMutation.mutate()} disabled={reviewMutation.isPending} variant="default" size="sm" data-testid="button-review">
                  {reviewMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <ShieldCheck className="h-4 w-4 mr-1" />}
                  Marcar como Conferido
                </Button>
                <Button onClick={() => navigate(`/objective/${objectiveId}/conferencia`)} variant="outline" size="sm" data-testid="button-conferencia">
                  <FileText className="h-4 w-4 mr-1" /> Conferir
                </Button>
                <Button onClick={() => handleExport("txt")} variant="outline" size="sm" data-testid="button-export-txt">
                  <FileDown className="h-4 w-4 mr-1" /> Exportar TXT
                </Button>
                <Button onClick={() => handleExport("pdf")} variant="outline" size="sm" data-testid="button-export-pdf">
                  <FileDown className="h-4 w-4 mr-1" /> Exportar PDF
                </Button>
                <Button onClick={() => unfinalizeMutation.mutate()} disabled={unfinalizeMutation.isPending} variant="ghost" size="sm" data-testid="button-unfinalize">
                  {unfinalizeMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Undo2 className="h-4 w-4 mr-1" />}
                  Desfazer finalização
                </Button>
              </>
            )}
            {objStatus === "REVIEWED" && (
              <>
                <Button onClick={() => navigate(`/objective/${objectiveId}/conferencia`)} variant="outline" size="sm" data-testid="button-conferencia">
                  <FileText className="h-4 w-4 mr-1" /> Conferir
                </Button>
                <Button onClick={() => handleExport("txt")} variant="outline" size="sm" data-testid="button-export-txt">
                  <FileDown className="h-4 w-4 mr-1" /> Exportar TXT
                </Button>
                <Button onClick={() => handleExport("pdf")} variant="outline" size="sm" data-testid="button-export-pdf">
                  <FileDown className="h-4 w-4 mr-1" /> Exportar PDF
                </Button>
                <Button onClick={() => unfinalizeMutation.mutate()} disabled={unfinalizeMutation.isPending} variant="ghost" size="sm" data-testid="button-unfinalize">
                  {unfinalizeMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Undo2 className="h-4 w-4 mr-1" />}
                  Desfazer finalização
                </Button>
              </>
            )}
          </div>
        )}

        {hasGoals && (
          <div className="mb-8">
            <div className="flex items-center gap-2 mb-4">
              <Target className="h-5 w-5 text-primary" />
              <h3 className="text-lg font-semibold">Metas e Resultados</h3>
              {canEdit && (
                <Button onClick={handleGoalSave} disabled={goalSaveMutation.isPending} size="sm" className="ml-auto" data-testid="button-save-goals">
                  {goalSaveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Save className="h-4 w-4 mr-1" />}
                  Salvar Metas
                </Button>
              )}
              {isLocked && canEditPermission && (
                <p className="ml-auto text-xs text-muted-foreground flex items-center gap-1">
                  <Lock className="h-3 w-3" /> Edição travada
                </p>
              )}
            </div>

            <div className="overflow-x-auto border rounded-lg">
              <table className="w-full text-sm" data-testid="table-goals">
                <thead>
                  <tr className="bg-muted/50 border-b">
                    <th className="text-left px-3 py-2 font-medium w-12">Nº</th>
                    <th className="text-left px-3 py-2 font-medium min-w-[250px]">Meta / Ações</th>
                    <th className="text-left px-3 py-2 font-medium min-w-[150px]">Indicador</th>
                    <th className="text-left px-3 py-2 font-medium w-24">Linha-Base</th>
                    <th className="text-left px-3 py-2 font-medium w-20">Meta</th>
                    <th className="text-left px-3 py-2 font-medium w-16">Unid.</th>
                    <th className="text-center px-3 py-2 font-medium w-20 bg-blue-50 dark:bg-blue-950">Q1</th>
                    <th className="text-center px-3 py-2 font-medium w-20 bg-blue-50 dark:bg-blue-950">Q2</th>
                    <th className="text-center px-3 py-2 font-medium w-20 bg-blue-50 dark:bg-blue-950">Q3</th>
                    <th className="text-center px-3 py-2 font-medium w-20 bg-blue-50 dark:bg-blue-950">RAG</th>
                  </tr>
                </thead>
                <tbody>
                  {groupedTemplates.map((group) =>
                    group.items.map((tmpl, idx) => {
                      const vals = goalFormData[tmpl.id.toString()] || {};
                      const showMetaHeader = idx === 0 && group.metaDescription;
                      return (
                        <TooltipProvider key={tmpl.id}>
                          <tr className="border-b hover:bg-muted/30 transition-colors" data-testid={`row-goal-${tmpl.id}`}>
                            <td className="px-3 py-2 text-muted-foreground align-top">{idx === 0 ? group.metaNo : ""}</td>
                            <td className="px-3 py-2 align-top">
                              {showMetaHeader && <p className="font-medium text-xs text-primary mb-1">{group.metaDescription}</p>}
                              {tmpl.actions && <p className="text-xs text-foreground leading-relaxed">{tmpl.actions}</p>}
                            </td>
                            <td className="px-3 py-2 align-top">
                              {tmpl.monitoringIndicator && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <p className="text-xs text-muted-foreground line-clamp-2 cursor-help">{tmpl.monitoringIndicator}</p>
                                  </TooltipTrigger>
                                  <TooltipContent className="max-w-sm"><p>{tmpl.monitoringIndicator}</p></TooltipContent>
                                </Tooltip>
                              )}
                            </td>
                            <td className="px-3 py-2 align-top text-xs text-muted-foreground">
                              {tmpl.baselineIndicator && (
                                <Tooltip>
                                  <TooltipTrigger asChild><span className="cursor-help line-clamp-2">{tmpl.baselineIndicator}</span></TooltipTrigger>
                                  <TooltipContent className="max-w-sm"><p>{tmpl.baselineIndicator}</p></TooltipContent>
                                </Tooltip>
                              )}
                            </td>
                            <td className="px-3 py-2 align-top text-xs font-medium">{tmpl.planTarget}</td>
                            <td className="px-3 py-2 align-top text-xs text-muted-foreground">{tmpl.unitOfMeasure}</td>
                            {PERIODS.map((p) => (
                              <td key={p} className="px-1 py-1 align-top bg-blue-50/50 dark:bg-blue-950/30">
                                <Input
                                  value={vals[p] || ""}
                                  onChange={(e) => updateGoalField(tmpl.id, p, e.target.value)}
                                  disabled={!canEdit}
                                  className="h-8 text-xs text-center"
                                  placeholder="—"
                                  data-testid={`input-goal-${tmpl.id}-${p}`}
                                />
                              </td>
                            ))}
                          </tr>
                        </TooltipProvider>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {!canEditPermission && !user && (
              <div className="flex items-center justify-center py-3 mt-2">
                <Button variant="outline" size="sm" onClick={() => setLoginOpen(true)} data-testid="button-login-goals">
                  Faça login para editar as metas
                </Button>
              </div>
            )}
          </div>
        )}

        {goalsLoading && (
          <div className="mb-8 space-y-2">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-64 w-full" />
          </div>
        )}

        <div className="mb-4">
          <h3 className="text-lg font-semibold mb-4">Relatório Geral do Período</h3>
        </div>

        <Tabs value={activePeriod} onValueChange={setActivePeriod}>
          <TabsList className="grid w-full grid-cols-4 mb-4 max-w-md" data-testid="tabs-period">
            {PERIODS.map((p) => (
              <TabsTrigger key={p} value={p} className="gap-1.5" data-testid={`tab-${p}`}>
                {getPeriodStatusIcon(p)} {p}
              </TabsTrigger>
            ))}
          </TabsList>

          {PERIODS.map((period) => {
            const currentFormData = formData[period] || { status: "NAO_INICIADO", resultado: "", evidencias: "", observacoes: "" };
            const entry = getEntryForPeriod(period);

            return (
              <TabsContent key={period} value={period}>
                {entriesLoading ? (
                  <Card className="p-6 space-y-4">
                    <Skeleton className="h-10 w-48" />
                    <Skeleton className="h-24 w-full" />
                    <Skeleton className="h-24 w-full" />
                    <Skeleton className="h-24 w-full" />
                  </Card>
                ) : (
                  <Card className="p-6" data-testid={`card-period-${period}`}>
                    <div className="space-y-5">
                      <div className="space-y-2">
                        <Label htmlFor={`status-${period}`}>Status</Label>
                        <Select value={currentFormData.status} onValueChange={(v) => updateField(period, "status", v)} disabled={!canEdit}>
                          <SelectTrigger id={`status-${period}`} data-testid={`select-status-${period}`}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {STATUSES.map((s) => {
                              const Icon = s.icon;
                              return (
                                <SelectItem key={s.value} value={s.value}>
                                  <div className="flex items-center gap-2"><Icon className={`h-4 w-4 ${s.color}`} />{s.label}</div>
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor={`resultado-${period}`}>Resultado</Label>
                        <Textarea id={`resultado-${period}`} data-testid={`textarea-resultado-${period}`} value={currentFormData.resultado} onChange={(e) => updateField(period, "resultado", e.target.value)} placeholder="Descreva os resultados alcançados..." disabled={!canEdit} rows={4} />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor={`evidencias-${period}`}>Evidências / Links</Label>
                        <Textarea id={`evidencias-${period}`} data-testid={`textarea-evidencias-${period}`} value={currentFormData.evidencias} onChange={(e) => updateField(period, "evidencias", e.target.value)} placeholder="Cole links ou descreva as evidências..." disabled={!canEdit} rows={3} />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor={`observacoes-${period}`}>Observações</Label>
                        <Textarea id={`observacoes-${period}`} data-testid={`textarea-observacoes-${period}`} value={currentFormData.observacoes} onChange={(e) => updateField(period, "observacoes", e.target.value)} placeholder="Observações adicionais..." disabled={!canEdit} rows={3} />
                      </div>

                      {entry?.updatedBy && (
                        <p className="text-xs text-muted-foreground pt-2 border-t">
                          Última atualização por <span className="font-medium">{entry.updatedBy}</span> em {entry.updatedAt ? new Date(entry.updatedAt).toLocaleString("pt-BR") : "—"}
                        </p>
                      )}

                      {canEdit && (
                        <div className="flex justify-end pt-2">
                          <Button onClick={handleSave} disabled={saveMutation.isPending} data-testid={`button-save-${period}`}>
                            {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Save className="h-4 w-4 mr-1" />}
                            Salvar {period}
                          </Button>
                        </div>
                      )}

                      {isLocked && canEditPermission && (
                        <div className="flex items-center justify-center gap-2 py-3 border-t text-sm text-muted-foreground">
                          <Lock className="h-4 w-4" /> Objetivo finalizado. Desfaça a finalização para editar.
                        </div>
                      )}

                      {!canEditPermission && !user && (
                        <div className="flex items-center justify-center py-3 border-t">
                          <Button variant="outline" size="sm" onClick={() => setLoginOpen(true)} data-testid="button-login-to-edit">Faça login para editar</Button>
                        </div>
                      )}

                      {!canEditPermission && user && (
                        <div className="flex items-center justify-center gap-2 py-3 border-t text-sm text-muted-foreground">
                          <Lock className="h-4 w-4" /> Você não tem permissão para editar este objetivo.
                        </div>
                      )}
                    </div>
                  </Card>
                )}
              </TabsContent>
            );
          })}
        </Tabs>
      </div>
      <LoginModal open={loginOpen} onOpenChange={setLoginOpen} />
    </>
  );
}
