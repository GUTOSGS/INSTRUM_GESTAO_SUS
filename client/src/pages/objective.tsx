import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, useLocation } from "wouter";
import { useAuth } from "@/lib/auth";
import { apiRequest, queryClient, getQueryFn } from "@/lib/queryClient";
import { LoginModal } from "@/components/login-modal";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
  Target,
  FileText,
  FileDown,
  ShieldCheck,
  Undo2,
  LockKeyhole,
} from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { GoalTemplate, GoalResult } from "@shared/schema";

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

interface GoalsData {
  templates: GoalTemplate[];
  results: GoalResult[];
  canEdit: boolean;
  objectiveStatus: {
    status: "DRAFT" | "FINALIZED" | "REVIEWED";
    finalizedAt: string | null;
    reviewedAt: string | null;
    notes: string | null;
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
  const [goalFormData, setGoalFormData] = useState<Record<string, Record<string, string>>>({});
  const [notes, setNotes] = useState<string>("");

  const { data: tree } = useQuery<DirectiveTree[]>({
    queryKey: ["/api/directives"],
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
      setNotes(goalsData.objectiveStatus?.notes || "");
    }
  }, [goalsData]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const updates = Object.entries(goalFormData).map(([templateId, periodValues]) => ({
        goalTemplateId: parseInt(templateId, 10),
        results: periodValues,
      }));
      const res = await apiRequest("PUT", `/api/objectives/${objectiveId}/goals`, {
        updates,
        notes: notes || null,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/objectives", objectiveId, "goals"] });
      toast({ title: "Salvo com sucesso", description: "Metas e observações atualizadas." });
    },
    onError: (err: Error) => {
      toast({ title: "Erro ao salvar", description: err.message, variant: "destructive" });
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
    saveMutation.mutate();
  };

  const handleExport = (format: "txt" | "pdf") => {
    window.open(`/api/objectives/${objectiveId}/export/${format}`, "_blank");
  };

  const updateGoalField = (templateId: number, period: string, value: string) => {
    setGoalFormData((prev) => ({
      ...prev,
      [templateId.toString()]: { ...prev[templateId.toString()], [period]: value },
    }));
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

  if (!objective && !goalsLoading) {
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

        {goalsLoading && (
          <div className="mb-8 space-y-2">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-64 w-full" />
          </div>
        )}

        {hasGoals && (
          <div className="mb-8">
            <div className="flex items-center gap-2 mb-4">
              <Target className="h-5 w-5 text-primary" />
              <h3 className="text-lg font-semibold">Metas e Resultados</h3>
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
          </div>
        )}

        <Card className="p-6 mb-6">
          <div className="space-y-3">
            <Label htmlFor="notes-field" className="text-sm font-medium">
              Observações (opcional)
            </Label>
            <Textarea
              id="notes-field"
              data-testid="textarea-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Observações adicionais sobre este objetivo..."
              disabled={!canEdit}
              rows={4}
            />
          </div>
        </Card>

        {canEdit && (
          <div className="flex justify-end mb-8">
            <Button onClick={handleSave} disabled={saveMutation.isPending} size="lg" data-testid="button-save">
              {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Save className="h-4 w-4 mr-2" />}
              Salvar
            </Button>
          </div>
        )}

        {isLocked && canEditPermission && (
          <div className="flex items-center justify-center gap-2 py-4 mb-8 border rounded-lg text-sm text-muted-foreground">
            <Lock className="h-4 w-4" /> Objetivo finalizado/conferido. Desfaça a finalização para editar.
          </div>
        )}

        {!canEditPermission && !user && (
          <div className="flex items-center justify-center py-4 mb-8">
            <Button variant="outline" size="sm" onClick={() => setLoginOpen(true)} data-testid="button-login-to-edit">
              Faça login para editar
            </Button>
          </div>
        )}

        {!canEditPermission && user && (
          <div className="flex items-center justify-center gap-2 py-4 mb-8 border rounded-lg text-sm text-muted-foreground">
            <Lock className="h-4 w-4" /> Você não tem permissão para editar este objetivo.
          </div>
        )}
      </div>
      <LoginModal open={loginOpen} onOpenChange={setLoginOpen} />
    </>
  );
}
