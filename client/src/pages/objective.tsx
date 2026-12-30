import { useState, useEffect, useCallback, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, useLocation, useSearch } from "wouter";
import { useAuth } from "@/lib/auth";
import { apiRequest, queryClient, getQueryFn } from "@/lib/queryClient";
import { LoginModal } from "@/components/login-modal";
import { useAutosave, loadBackup, clearBackup } from "@/hooks/use-autosave";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { MAX_OBJECTIVE_NOTES_LENGTH } from "@shared/schema";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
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
  ChevronDown,
  AlertCircle,
  CheckCircle2,
  CloudOff,
  Cloud,
} from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { GoalTemplate, GoalResult } from "@shared/schema";
import { GOAL_FOLLOW_UP_FIELDS, GOAL_FOLLOW_UP_FIELD_NAMES, followUpKey, annualTargetFor } from "@shared/schema";
import { GoalFollowUp, QuarterTexts } from "@/components/goal-follow-up";
import { RagProposalHint } from "@/components/rag-proposal";
import { proposeRag } from "@shared/rag";
import { isRagTab, pasObjectivePath, pasYearFromPath, RAG_TAB } from "@/lib/pas-years";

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

const PERIODS = ["Q1", "Q2", "Q3", "RAG"] as const;

interface GoalsData {
  templates: GoalTemplate[];
  results: GoalResult[];
  canEdit: boolean;
  /** Rascunho visto sem login: o servidor não envia resultados nem textos. */
  resultsHidden?: boolean;
  ragHidden?: boolean;
  objectiveStatus: {
    status: "DRAFT" | "FINALIZED" | "REVIEWED";
    finalizedAt: string | null;
    reviewedAt: string | null;
    notes: string | null;
    ragStatus?: "DRAFT" | "FINALIZED" | "REVIEWED";
    ragNotes?: string | null;
  };
}

const OBJ_STATUS_LABELS: Record<
  string,
  { label: string; variant: "default" | "secondary" | "outline" | "destructive"; icon: any }
> = {
  DRAFT: { label: "Em edição", variant: "secondary", icon: PenLine },
  FINALIZED: { label: "Finalizado", variant: "default", icon: LockKeyhole },
  REVIEWED: { label: "Conferido", variant: "default", icon: ShieldCheck },
};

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

function SaveStatusIndicator({ status }: { status: string }) {
  switch (status) {
    case "saving":
      return (
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="status-saving">
          <Loader2 className="h-3 w-3 animate-spin" />
          <span>Salvando…</span>
        </div>
      );
    case "saved":
      return (
        <div className="flex items-center gap-1.5 text-xs text-green-600" data-testid="status-saved">
          <CheckCircle2 className="h-3 w-3" />
          <span>Salvo</span>
        </div>
      );
    case "unsaved":
      return (
        <div className="flex items-center gap-1.5 text-xs text-amber-500" data-testid="status-unsaved">
          <Cloud className="h-3 w-3" />
          <span>Alterações não salvas</span>
        </div>
      );
    case "error":
      return (
        <div className="flex items-center gap-1.5 text-xs text-destructive" data-testid="status-error">
          <CloudOff className="h-3 w-3" />
          <span>Falha ao salvar — tentando novamente</span>
        </div>
      );
    default:
      return (
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="status-idle">
          <CheckCircle2 className="h-3 w-3" />
          <span>Tudo salvo</span>
        </div>
      );
  }
}

/** Anos com meta anual até o ano da PAS aberta (ex.: 2026 e 2027 na PAS 2027). */
function annualTargetYears(template: GoalTemplate, year: number | null) {
  if (year === null) return [];
  const years = new Set<number>([year]);
  for (const key of Object.keys(template.annualTargets || {})) {
    const value = Number(key);
    if (value <= year && value >= year - 3) years.add(value);
  }
  if (template.annualTarget2026 && year >= 2026) years.add(2026);
  if (template.annualTarget2027 && year >= 2027) years.add(2027);
  return Array.from(years).sort((a, b) => a - b);
}

function formatAnnualTargets(template: GoalTemplate, year: number | null) {
  return annualTargetYears(template, year)
    .map((item) => `${item}: ${annualTargetFor(template, item) || "—"}`)
    .join(" · ");
}

function AnnualTargets({ template, year }: { template: GoalTemplate; year: number | null }) {
  const years = annualTargetYears(template, year);
  return (
    <>
      {years.map((item, index) => (
        <span key={item}>
          {index > 0 && " · "}
          <span className={item === year ? "font-semibold text-primary" : undefined}>
            {item}: {annualTargetFor(template, item) || "—"}
          </span>
        </span>
      ))}
    </>
  );
}

export default function ObjectivePage() {
  const params = useParams<{ id: string }>();
  const objectiveId = parseInt(params.id, 10);
  const [, navigate] = useLocation();
  const { user, canEdit: userCanEdit, seesHistory, isLoading: authLoading } = useAuth();
  const pasYear = pasYearFromPath(window.location.pathname);
  const isPas = pasYear !== null;
  const apiPrefix = isPas ? `/api/pas-${pasYear}` : "/api";
  // Na PAS, o RAG é uma aba à parte, com situação, observações e finalização próprias.
  const search = useSearch();
  const isRag = isPas && isRagTab(search);
  const cycleKey = isPas ? `PAS_${pasYear}${isRag ? "_RAG" : ""}` : "RDQA_2025";
  const statusPath = `${apiPrefix}/objectives/${objectiveId}${isRag ? "/rag" : ""}`;
  const reportYear = pasYear ?? 2025;
  const visiblePeriods = isPas ? (["Q1", "Q2", "Q3"] as const) : PERIODS;
  const followUpPeriods = isRag ? (["RAG"] as const) : visiblePeriods;
  const restricted = !isPas && !seesHistory;
  const { toast } = useToast();
  const [loginOpen, setLoginOpen] = useState(false);
  const [confirmFinalize, setConfirmFinalize] = useState(false);
  const [goalFormData, setGoalFormData] = useState<
    Record<string, Record<string, string>>
  >({});
  const [allNotes, setAllNotes] = useState({ rdqa: "", rag: "" });
  const notes = isRag ? allNotes.rag : allNotes.rdqa;
  const setNotes = (value: string) => setAllNotes((prev) => ({ ...prev, [isRag ? "rag" : "rdqa"]: value }));
  const [showRestoreBanner, setShowRestoreBanner] = useState(false);
  const isMobile = useIsMobile();
  const dataLoadedRef = useRef(false);
  const loadedHiddenRef = useRef("");

  const { data: tree } = useQuery<DirectiveTree[]>({
    queryKey: [`${apiPrefix}/directives`],
    enabled: !restricted,
  });

  const { data: goalsData, isLoading: goalsLoading } = useQuery<GoalsData>({
    queryKey: [apiPrefix, "objectives", objectiveId, "goals"],
    queryFn: getQueryFn({ on401: "returnNull" }),
    enabled: !restricted,
    // O salvamento automático não atualiza a cópia em memória: ao voltar à página, lê de novo.
    gcTime: 0,
  });

  const objective = tree
    ?.flatMap((d) =>
      d.objectives.map((o) => ({ ...o, directiveName: d.name }))
    )
    .find((o) => o.id === objectiveId);

  const canEditPermission = user ? userCanEdit(objectiveId) : false;
  const objStatus = (isRag ? goalsData?.objectiveStatus?.ragStatus : goalsData?.objectiveStatus?.status) || "DRAFT";
  const isLocked = objStatus !== "DRAFT";
  const resultsHidden = (isRag ? goalsData?.ragHidden : goalsData?.resultsHidden) === true;
  const hiddenKey = `${goalsData?.resultsHidden === true}/${goalsData?.ragHidden === true}`;
  const canEdit = canEditPermission && !isLocked && !resultsHidden;
  const hasGoals = (goalsData?.templates?.length ?? 0) > 0;

  const { saveStatus, markResultDirty, markNotesDirty, flushNow, saveAll } = useAutosave({
    objectiveId,
    enabled: canEdit,
    apiPrefix,
    cycleKey,
    notesField: isRag ? "ragNotes" : "notes",
  });

  useEffect(() => {
    // Ao entrar ou sair com a página aberta, o formulário é montado de novo.
    if (goalsData?.templates && (!dataLoadedRef.current || loadedHiddenRef.current !== hiddenKey)) {
      dataLoadedRef.current = true;
      loadedHiddenRef.current = hiddenKey;
      const map: Record<string, Record<string, string>> = {};
      for (const tmpl of goalsData.templates) {
        const key = tmpl.id.toString();
        map[key] = {};
        for (const p of PERIODS) {
          const existing = goalsData.results?.find(
            (r) => r.goalTemplateId === tmpl.id && r.period === p
          );
          map[key][p] = existing?.resultValue || "";
          for (const field of GOAL_FOLLOW_UP_FIELD_NAMES) {
            const column = GOAL_FOLLOW_UP_FIELDS[field].column;
            map[key][followUpKey(p, field)] = existing?.[column] || "";
          }
        }
      }
      setGoalFormData(map);
      setAllNotes({ rdqa: goalsData.objectiveStatus?.notes || "", rag: goalsData.objectiveStatus?.ragNotes || "" });
    }
  }, [goalsData, hiddenKey]);

  // Cópia local que não chegou a ser salva: cada aba (RDQAs e RAG) tem a sua.
  const goalsLoaded = Boolean(goalsData);
  useEffect(() => {
    const backup = goalsLoaded && canEdit ? loadBackup(objectiveId, cycleKey) : null;
    setShowRestoreBanner(Boolean(backup && (Object.keys(backup.dirtyResults).length > 0 || backup.notesDirty)));
  }, [goalsLoaded, canEdit, objectiveId, cycleKey]);

  useEffect(() => {
    dataLoadedRef.current = false;
  }, [objectiveId]);

  const restoreBackup = useCallback(() => {
    const backup = loadBackup(objectiveId, cycleKey);
    if (!backup) return;
    setGoalFormData((prev) => {
      const next = { ...prev };
      for (const [templateId, periods] of Object.entries(backup.dirtyResults)) {
        next[templateId] = { ...next[templateId], ...periods };
        for (const [period, value] of Object.entries(periods)) {
          markResultDirty(parseInt(templateId, 10), period, value);
        }
      }
      return next;
    });
    if (backup.notesDirty && backup.dirtyNotes !== null) {
      setNotes(backup.dirtyNotes);
      markNotesDirty(backup.dirtyNotes);
    }
    setShowRestoreBanner(false);
    clearBackup(objectiveId, cycleKey);
    toast({
      title: "Rascunho restaurado",
      description: "Dados recuperados do backup local.",
    });
  }, [objectiveId, cycleKey, markResultDirty, markNotesDirty, toast]);

  const dismissBackup = useCallback(() => {
    clearBackup(objectiveId, cycleKey);
    setShowRestoreBanner(false);
  }, [objectiveId, cycleKey]);

  const finalizeMutation = useMutation({
    mutationFn: async () => {
      if (!await saveAll()) throw new Error("Há alterações que ainda não foram salvas. Confira sua conexão e tente de novo.");
      const res = await apiRequest(
        "POST",
          `${statusPath}/finalize`
      );
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
          queryKey: [apiPrefix, "objectives", objectiveId, "goals"],
      });
      queryClient.invalidateQueries({
        queryKey: [`/api/admin/summary?year=${reportYear}`],
      });
      clearBackup(objectiveId, cycleKey);
      toast({
        title: isRag ? "RAG finalizado e enviado" : "Objetivo finalizado e enviado",
        description: "Ele aparece como finalizado para a conferência. Para mudar algo, use Desfazer finalização.",
      });
    },
    onError: (err: Error) => {
      toast({
        title: "Erro",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const unfinalizeMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest(
        "POST",
          `${statusPath}/unfinalize`
      );
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
          queryKey: [apiPrefix, "objectives", objectiveId, "goals"],
      });
      queryClient.invalidateQueries({
        queryKey: [`/api/admin/summary?year=${reportYear}`],
      });
      dataLoadedRef.current = false;
      toast({
        title: "Finalização desfeita",
        description: "Você pode editar novamente.",
      });
    },
    onError: (err: Error) => {
      toast({
        title: "Erro",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const reviewMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest(
        "POST",
          `${statusPath}/review`
      );
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
          queryKey: [apiPrefix, "objectives", objectiveId, "goals"],
      });
      queryClient.invalidateQueries({
        queryKey: [`/api/admin/summary?year=${reportYear}`],
      });
      toast({
        title: isRag ? "RAG conferido" : "Objetivo conferido",
        description: "Marcado como conferido.",
      });
    },
    onError: (err: Error) => {
      toast({
        title: "Erro",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const handleExport = (format: "txt" | "pdf" | "xlsx") => {
    if (isPas) return;
    window.open(
      `/api/objectives/${objectiveId}/export/${format}`,
      "_blank"
    );
  };

  const updateGoalField = (
    templateId: number,
    period: string,
    value: string
  ) => {
    setGoalFormData((prev) => {
      const next = {
        ...prev,
        [templateId.toString()]: {
          ...prev[templateId.toString()],
          [period]: value,
        },
      };
      return next;
    });
    markResultDirty(templateId, period, value);
  };

  const updateNotes = (value: string) => {
    setNotes(value);
    markNotesDirty(value);
  };

  const templates = goalsData?.templates ?? [];

  const changeTab = async (rag: boolean) => {
    if (rag === isRag || pasYear === null) return;
    if (!await saveAll()) {
      toast({ title: "Ainda não foi salvo", description: "Confira sua conexão antes de mudar de aba.", variant: "destructive" });
      return;
    }
    navigate(pasObjectivePath(pasYear, objectiveId, rag), { replace: true });
  };

  const valuesOf = (tmpl: GoalTemplate) => goalFormData[tmpl.id.toString()] || {};
  const ragProposal = (tmpl: GoalTemplate) => proposeRag(tmpl, valuesOf(tmpl), reportYear);
  const emptyRag = isRag ? templates.filter((tmpl) => !(valuesOf(tmpl).RAG || "").trim()) : [];
  const clearRag = emptyRag.filter((tmpl) => ragProposal(tmpl).clear);
  const fillClearRag = () => {
    for (const tmpl of clearRag) updateGoalField(tmpl.id, "RAG", ragProposal(tmpl).options[0].value);
    toast({ title: `${clearRag.length} ${clearRag.length === 1 ? "meta preenchida" : "metas preenchidas"}`, description: "Confira os valores. Você pode alterar qualquer um." });
  };

  if (restricted) {
    if (authLoading) return null;
    return (
      <div className="mx-auto max-w-4xl px-3 sm:px-4 py-16 text-center" data-testid="history-restricted">
        <Lock className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
        <p>O ciclo 2021–2025 é restrito à administração, ao Secretário de Saúde e à Auditoria.</p>
        <div className="mt-4 flex justify-center gap-2">
          {!user && <Button className="h-11" onClick={() => setLoginOpen(true)}>Entrar</Button>}
          <Button variant="secondary" className="h-11" onClick={() => navigate("/")}>Voltar</Button>
        </div>
        <LoginModal open={loginOpen} onOpenChange={setLoginOpen} />
      </div>
    );
  }

  if (!objective && !goalsLoading) {
    return (
      <div className="mx-auto max-w-4xl px-3 sm:px-4 py-16 text-center">
        <p className="text-muted-foreground">Objetivo não encontrado.</p>
        <Button
          variant="secondary"
          className="mt-4"
          onClick={() => navigate("/")}
        >
          Voltar
        </Button>
      </div>
    );
  }

  const statusInfo = OBJ_STATUS_LABELS[objStatus] || OBJ_STATUS_LABELS.DRAFT;
  const StatusIcon = statusInfo.icon;

  const finalizeButton = (testId: string) => (
    <Button
      onClick={() => setConfirmFinalize(true)}
      disabled={finalizeMutation.isPending}
      className="h-11"
      data-testid={testId}
    >
      {finalizeMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <LockKeyhole className="h-4 w-4 mr-1" />}
      {isRag ? "Finalizar e enviar RAG" : "Finalizar e enviar objetivo"}
    </Button>
  );

  const ragCell = (tmpl: GoalTemplate) => {
    const value = valuesOf(tmpl).RAG || "";
    return (
      <>
        <Label htmlFor={`rag-${tmpl.id}`} className="mb-1 block text-xs font-medium md:sr-only">RAG {reportYear}</Label>
        <Input
          id={`rag-${tmpl.id}`}
          value={value}
          onChange={(e) => updateGoalField(tmpl.id, "RAG", e.target.value)}
          onBlur={() => flushNow()}
          disabled={!canEdit}
          className="h-10 text-center text-sm font-semibold"
          placeholder="—"
          data-testid={`input-goal-${tmpl.id}-RAG`}
        />
        <RagProposalHint
          proposal={ragProposal(tmpl)}
          current={value}
          disabled={!canEdit}
          templateId={tmpl.id}
          onUse={(next) => updateGoalField(tmpl.id, "RAG", next)}
        />
      </>
    );
  };

  const mobileGoalCard = (tmpl: GoalTemplate) => {
    const vals = goalFormData[tmpl.id.toString()] || {};

    return (
      <Card
        key={tmpl.id}
        className="p-3 sm:p-4"
        data-testid={`card-goal-${tmpl.id}`}
      >
        {tmpl.metaDescription && (
          <p className="font-medium text-xs text-primary mb-2">
            {tmpl.metaDescription}
          </p>
        )}
        {tmpl.actions && (
          <p className="text-sm leading-relaxed mb-3">{tmpl.actions}</p>
        )}

        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-between h-9 text-xs text-muted-foreground mb-2"
              data-testid={`button-details-${tmpl.id}`}
            >
              Ver detalhes
              <ChevronDown className="h-3 w-3" />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="space-y-2 text-xs bg-muted/30 rounded-md p-3 mb-3">
              {tmpl.monitoringIndicator && (
                <div>
                  <span className="font-medium text-muted-foreground">
                    Indicador:{" "}
                  </span>
                  <span>{tmpl.monitoringIndicator}</span>
                </div>
              )}
              {tmpl.baselineIndicator && (
                <div>
                  <span className="font-medium text-muted-foreground">
                    Linha-Base:{" "}
                  </span>
                  <span>{tmpl.baselineIndicator}</span>
                </div>
              )}
              {isPas && tmpl.sector && (
                <div>
                  <span className="font-medium text-muted-foreground">Setor: </span>
                  <span>{tmpl.sector}</span>
                </div>
              )}
              {isPas && (tmpl.baselineYear || tmpl.baselineUnit) && (
                <div>
                  <span className="font-medium text-muted-foreground">Linha-base: </span>
                  <span>{[tmpl.baselineValue, tmpl.baselineYear, tmpl.baselineUnit].filter(Boolean).join(" · ")}</span>
                </div>
              )}
              {tmpl.planTarget && (
                <div>
                  <span className="font-medium text-muted-foreground">
                    Meta Plano:{" "}
                  </span>
                  <span>{tmpl.planTarget}</span>
                </div>
              )}
              {tmpl.unitOfMeasure && (
                <div>
                  <span className="font-medium text-muted-foreground">
                    Unidade:{" "}
                  </span>
                  <span>{tmpl.unitOfMeasure}</span>
                </div>
              )}
              {isPas && (
                <div>
                  <span className="font-medium text-muted-foreground">Metas anuais: </span>
                  <span>
                    {formatAnnualTargets(tmpl, pasYear)}
                  </span>
                </div>
              )}
            </div>
          </CollapsibleContent>
        </Collapsible>

        <div className="grid grid-cols-2 gap-2">
          {visiblePeriods.map((p) => (
            <div key={p}>
              <Label className="text-xs text-muted-foreground mb-1 block">
                {isRag ? `RDQA ${p.slice(1)}` : p}
              </Label>
              <Input
                value={vals[p] || ""}
                onChange={(e) => updateGoalField(tmpl.id, p, e.target.value)}
                onBlur={() => flushNow()}
                disabled={!canEdit || isRag}
                className="h-10 text-sm"
                placeholder="—"
                data-testid={`input-goal-${tmpl.id}-${p}`}
              />
            </div>
          ))}
        </div>
        {isRag && <div className="mt-3">{ragCell(tmpl)}</div>}
        <div className="mt-3 border-t pt-2">
          <GoalFollowUp
            year={pasYear}
            objectiveId={objectiveId}
            templateId={tmpl.id}
            key={isRag ? "rag" : "rdqa"}
            periods={followUpPeriods}
            reference={isRag ? <QuarterTexts values={vals} /> : undefined}
            values={vals}
            disabled={!canEdit}
            onChange={(key, value) => updateGoalField(tmpl.id, key, value)}
            onBlur={() => flushNow()}
            onSave={saveAll}
            saveStatus={<SaveStatusIndicator status={saveStatus} />}
          />
        </div>
      </Card>
    );
  };

  const desktopGoalsTable = (
    <div className="overflow-x-auto border rounded-lg">
      <table className="w-full text-sm" data-testid="table-goals">
        <thead>
          <tr className="bg-muted/50 border-b">
            <th className="text-left px-3 py-2 font-medium min-w-[250px]">
              Meta / Ações
            </th>
            <th className="text-left px-3 py-2 font-medium min-w-[150px]">
              Indicador
            </th>
            <th className="text-left px-3 py-2 font-medium w-24">
              Linha-Base
            </th>
            <th className="text-left px-3 py-2 font-medium w-20">Meta</th>
            <th className="text-left px-3 py-2 font-medium w-16">Unid.</th>
            {visiblePeriods.map((period) => (
              <th key={period} className="text-center px-3 py-2 font-medium w-20 bg-blue-50 dark:bg-blue-950">
                {isRag ? `RDQA ${period.slice(1)}` : period}
              </th>
            ))}
            {isRag && <th className="min-w-[190px] bg-primary/10 px-3 py-2 text-center font-medium">RAG {reportYear}</th>}
          </tr>
        </thead>
        <tbody>
          {templates.map((tmpl) => {
              const vals = goalFormData[tmpl.id.toString()] || {};
              return (
                <TooltipProvider key={tmpl.id}>
                  <tr
                    className="hover:bg-muted/30 transition-colors"
                    data-testid={`row-goal-${tmpl.id}`}
                  >
                    <td className="px-3 py-2 align-top">
                      {tmpl.metaDescription && (
                        <p className="font-medium text-xs text-primary mb-1">
                          {tmpl.metaDescription}
                        </p>
                      )}
                      {tmpl.actions && (
                        <p className="text-xs text-foreground leading-relaxed">
                          {tmpl.actions}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2 align-top">
                      {tmpl.monitoringIndicator && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <p className="text-xs text-muted-foreground line-clamp-2 cursor-help">
                              {tmpl.monitoringIndicator}
                            </p>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-sm">
                            <p>{tmpl.monitoringIndicator}</p>
                          </TooltipContent>
                        </Tooltip>
                      )}
                    </td>
                    <td className="px-3 py-2 align-top text-xs text-muted-foreground">
                      {tmpl.baselineIndicator && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="cursor-help line-clamp-2">
                              {tmpl.baselineIndicator}
                            </span>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-sm">
                            <p>{tmpl.baselineIndicator}</p>
                          </TooltipContent>
                        </Tooltip>
                      )}
                      {isPas && (tmpl.baselineYear || tmpl.baselineUnit) && (
                        <p className="mt-1 text-[10px]">
                          {[tmpl.baselineValue, tmpl.baselineYear, tmpl.baselineUnit].filter(Boolean).join(" · ")}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2 align-top text-xs font-medium">
                      <p>{tmpl.planTarget}</p>
                      {isPas && (
                        <p className="mt-1 text-[10px] text-muted-foreground">
                          <AnnualTargets template={tmpl} year={pasYear} />
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2 align-top text-xs text-muted-foreground">
                      {tmpl.unitOfMeasure}
                    </td>
                    {visiblePeriods.map((p) => (
                      <td
                        key={p}
                        className="px-1 py-1 align-top bg-blue-50/50 dark:bg-blue-950/30"
                      >
                        <Input
                          value={vals[p] || ""}
                          onChange={(e) =>
                            updateGoalField(tmpl.id, p, e.target.value)
                          }
                          onBlur={() => flushNow()}
                          disabled={!canEdit || isRag}
                          className="h-8 text-xs text-center"
                          placeholder="—"
                          data-testid={`input-goal-${tmpl.id}-${p}`}
                        />
                      </td>
                    ))}
                    {isRag && <td className="bg-primary/5 px-2 py-1 align-top">{ragCell(tmpl)}</td>}
                  </tr>
                  <tr className="border-b" data-testid={`row-follow-up-${tmpl.id}`}>
                    <td colSpan={5 + visiblePeriods.length + (isRag ? 1 : 0)} className="px-3 pb-2 pt-0">
                      <GoalFollowUp
                        year={pasYear}
                        objectiveId={objectiveId}
                        templateId={tmpl.id}
                        key={isRag ? "rag" : "rdqa"}
            periods={followUpPeriods}
            reference={isRag ? <QuarterTexts values={vals} /> : undefined}
                        values={vals}
                        disabled={!canEdit}
                        onChange={(key, value) => updateGoalField(tmpl.id, key, value)}
                        onBlur={() => flushNow()}
                        onSave={saveAll}
                        saveStatus={<SaveStatusIndicator status={saveStatus} />}
                      />
                    </td>
                  </tr>
                </TooltipProvider>
              );
            })}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <div className="mx-auto max-w-7xl px-3 sm:px-4 py-4 sm:py-6">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate(isRag ? `/${RAG_TAB}` : "/")}
          className="mb-3 sm:mb-4 h-10"
          data-testid="button-back"
        >
          <ArrowLeft className="h-4 w-4 mr-1" /> Voltar
        </Button>

        {objective ? (
          <div className="mb-4 sm:mb-6">
            <p className="text-xs sm:text-sm text-muted-foreground mb-1">
              {objective.directiveName}
            </p>
            <div className="flex items-start sm:items-center gap-2 sm:gap-3 flex-wrap">
              <Badge variant="outline">{objective.code}</Badge>
              <h2
                className="text-base sm:text-xl font-bold leading-tight"
                data-testid="text-objective-title"
              >
                {objective.name}
              </h2>
              <Badge
                variant={statusInfo.variant}
                className="gap-1"
                data-testid="badge-objective-status"
              >
                <StatusIcon className="h-3 w-3" />
                {statusInfo.label}
              </Badge>
              {canEditPermission && !isLocked && (
                <Badge variant="default" className="gap-1 hidden sm:inline-flex">
                  <PenLine className="h-3 w-3" /> Pode editar
                </Badge>
              )}
              {isLocked && canEditPermission && (
                <Badge variant="secondary" className="gap-1 hidden sm:inline-flex">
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

        {isPas && (
          <div className="mb-4 grid max-w-xl grid-cols-2 gap-1 rounded-lg bg-muted p-1" role="tablist" aria-label="Relatório">
            {[false, true].map((rag) => (
              <Button
                key={String(rag)}
                role="tab"
                aria-selected={rag === isRag}
                variant={rag === isRag ? "default" : "ghost"}
                className="h-auto min-h-11 flex-col gap-0 whitespace-normal py-1.5"
                onClick={() => void changeTab(rag)}
                data-testid={rag ? "tab-objective-rag" : "tab-objective-rdqa"}
              >
                <span>{rag ? `RAG ${pasYear}` : "RDQA 1, 2 e 3"}</span>
                <span className="text-xs font-normal opacity-80">{rag ? "Consolidado do ano" : "Quadrimestres"}</span>
              </Button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2 mb-3 sm:mb-4">
          <CalendarDays className="h-4 w-4 text-muted-foreground" />
          <Badge variant="secondary" data-testid="badge-year">
            Ano {reportYear}
          </Badge>
          {canEdit && (
            <div className="ml-auto">
              <SaveStatusIndicator status={saveStatus} />
            </div>
          )}
        </div>

        {isPas && user && (
          <div className="mb-4 flex flex-wrap items-center gap-2" data-testid="pas-exports">
            <span className="text-xs text-muted-foreground">Baixar o que foi preenchido:</span>
            {(["xlsx", "pdf"] as const).map((format) => (
              <Button
                key={format}
                size="sm"
                variant="outline"
                onClick={async () => {
                  await flushNow();
                  window.location.assign(`${apiPrefix}/objectives/${objectiveId}/export/${format}`);
                }}
                data-testid={`button-export-pas-${format}`}
              >
                <FileDown className="mr-1 h-4 w-4" /> {format === "xlsx" ? "Excel" : "PDF"}
              </Button>
            ))}
          </div>
        )}

        {resultsHidden && (
          <div className="mb-4 flex flex-col gap-3 rounded-lg border bg-muted/50 p-3 text-sm sm:flex-row sm:items-center" data-testid="banner-draft-hidden">
            <Lock className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="flex-1">
              {isRag
                ? `O RAG ${reportYear} deste objetivo ainda está em preenchimento. O consolidado aparece ao público quando ele for finalizado.`
                : goalsData?.results.length
                ? "Este objetivo ainda está em preenchimento. Aparecem aqui os resultados já prestados nos RDQAs; o restante e as justificativas ficam públicos quando ele for finalizado."
                : "Este objetivo ainda está em preenchimento. Os resultados e as justificativas aparecem ao público quando ele for finalizado."}
            </span>
            <Button variant="outline" size="sm" onClick={() => setLoginOpen(true)}>Sou da equipe: entrar</Button>
          </div>
        )}

        {showRestoreBanner && canEdit && (
          <div className="flex items-center gap-2 mb-4 p-3 border rounded-lg bg-amber-50 dark:bg-amber-950/30 text-sm" data-testid="banner-restore">
            <AlertCircle className="h-4 w-4 text-amber-500 shrink-0" />
            <span className="flex-1">Existe um rascunho salvo localmente. Deseja restaurar?</span>
            <Button variant="default" size="sm" onClick={restoreBackup} data-testid="button-restore-backup">
              Restaurar
            </Button>
            <Button variant="ghost" size="sm" onClick={dismissBackup} data-testid="button-dismiss-backup">
              Descartar
            </Button>
          </div>
        )}

        {canEditPermission && (
          <div
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 mb-4 sm:mb-6"
            data-testid="status-actions"
          >
            {objStatus === "DRAFT" && finalizeButton("button-finalize")}
            {objStatus === "FINALIZED" && (
              <>
                <Button
                  onClick={() => reviewMutation.mutate()}
                  disabled={reviewMutation.isPending}
                  variant="default"
                  size="sm"
                  className="h-11 sm:h-9"
                  data-testid="button-review"
                >
                  {reviewMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin mr-1" />
                  ) : (
                    <ShieldCheck className="h-4 w-4 mr-1" />
                  )}
                  Marcar como Conferido
                </Button>
                <Button
                  onClick={() =>
                    navigate(isPas ? `/pas-${pasYear}/objective/${objectiveId}/conferencia${isRag ? RAG_TAB : ""}` : `/objective/${objectiveId}/conferencia`)
                  }
                  variant="outline"
                  size="sm"
                  className="h-11 sm:h-9"
                  data-testid="button-conferencia"
                >
                  <FileText className="h-4 w-4 mr-1" /> Conferir
                </Button>
                {!isPas && <Button
                  onClick={() => handleExport("txt")}
                  variant="outline"
                  size="sm"
                  className="h-11 sm:h-9"
                  data-testid="button-export-txt"
                >
                  <FileDown className="h-4 w-4 mr-1" /> Exportar TXT
                </Button>}
                {!isPas && <Button
                  onClick={() => handleExport("pdf")}
                  variant="outline"
                  size="sm"
                  className="h-11 sm:h-9"
                  data-testid="button-export-pdf"
                >
                  <FileDown className="h-4 w-4 mr-1" /> Exportar PDF
                </Button>}
                {!isPas && <Button
                  onClick={() => handleExport("xlsx")}
                  variant="outline"
                  size="sm"
                  className="h-11 sm:h-9"
                  data-testid="button-export-xlsx"
                >
                  <FileDown className="h-4 w-4 mr-1" /> Exportar Excel
                </Button>}
                <Button
                  onClick={() => unfinalizeMutation.mutate()}
                  disabled={unfinalizeMutation.isPending}
                  variant="ghost"
                  size="sm"
                  className="h-11 sm:h-9"
                  data-testid="button-unfinalize"
                >
                  {unfinalizeMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin mr-1" />
                  ) : (
                    <Undo2 className="h-4 w-4 mr-1" />
                  )}
                  Desfazer finalização
                </Button>
              </>
            )}
            {objStatus === "REVIEWED" && (
              <>
                <Button
                  onClick={() =>
                    navigate(isPas ? `/pas-${pasYear}/objective/${objectiveId}/conferencia${isRag ? RAG_TAB : ""}` : `/objective/${objectiveId}/conferencia`)
                  }
                  variant="outline"
                  size="sm"
                  className="h-11 sm:h-9"
                  data-testid="button-conferencia"
                >
                  <FileText className="h-4 w-4 mr-1" /> Conferir
                </Button>
                {!isPas && <Button
                  onClick={() => handleExport("txt")}
                  variant="outline"
                  size="sm"
                  className="h-11 sm:h-9"
                  data-testid="button-export-txt"
                >
                  <FileDown className="h-4 w-4 mr-1" /> Exportar TXT
                </Button>}
                {!isPas && <Button
                  onClick={() => handleExport("pdf")}
                  variant="outline"
                  size="sm"
                  className="h-11 sm:h-9"
                  data-testid="button-export-pdf"
                >
                  <FileDown className="h-4 w-4 mr-1" /> Exportar PDF
                </Button>}
                {!isPas && <Button
                  onClick={() => handleExport("xlsx")}
                  variant="outline"
                  size="sm"
                  className="h-11 sm:h-9"
                  data-testid="button-export-xlsx"
                >
                  <FileDown className="h-4 w-4 mr-1" /> Exportar Excel
                </Button>}
                <Button
                  onClick={() => unfinalizeMutation.mutate()}
                  disabled={unfinalizeMutation.isPending}
                  variant="ghost"
                  size="sm"
                  className="h-11 sm:h-9"
                  data-testid="button-unfinalize"
                >
                  {unfinalizeMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin mr-1" />
                  ) : (
                    <Undo2 className="h-4 w-4 mr-1" />
                  )}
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

        {isRag && canEdit && hasGoals && (
          <Card className="mb-4 flex flex-col gap-3 border-primary/30 bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between" data-testid="rag-intro">
            <div className="space-y-1 text-sm">
              <p className="font-semibold">Resultado do ano: consolidado dos três RDQAs</p>
              <p>O app propõe o valor de cada meta a partir dos RDQAs. Clique em Usar para aceitar ou digite outro. Os RDQAs são alterados na aba ao lado.</p>
              <p className="text-muted-foreground" data-testid="rag-progress">{templates.length - emptyRag.length} de {templates.length} metas com RAG preenchido.</p>
            </div>
            {clearRag.length > 0 && (
              <Button variant="outline" className="h-auto min-h-11 shrink-0 whitespace-normal bg-background sm:max-w-[240px]" onClick={fillClearRag} data-testid="button-fill-clear-rag">
                Preencher {clearRag.length} {clearRag.length === 1 ? "meta" : "metas"} em que a conta não deixa dúvida
              </Button>
            )}
          </Card>
        )}

        {hasGoals && (
          <div className="mb-6 sm:mb-8">
            <div className="flex items-center gap-2 mb-3 sm:mb-4">
              <Target className="h-5 w-5 text-primary" />
              <h3 className="text-base sm:text-lg font-semibold">
                {isRag ? `Metas da PAS ${pasYear} e RAG` : isPas ? `Metas da PAS ${pasYear} e Resultados` : "Metas e Resultados"}
              </h3>
              {isLocked && canEditPermission && (
                <p className="ml-auto text-xs text-muted-foreground flex items-center gap-1">
                  <Lock className="h-3 w-3" /> Edição travada
                </p>
              )}
            </div>

            {isMobile ? (
              <div className="space-y-3" data-testid="goals-mobile-cards">
                {templates.map((tmpl) => mobileGoalCard(tmpl))}
              </div>
            ) : (
              desktopGoalsTable
            )}
          </div>
        )}

        <Card className="p-4 sm:p-6 mb-4 sm:mb-6">
          <div className="space-y-3">
            <Label htmlFor="notes-field" className="text-sm font-medium">
              {isRag ? "Observações do RAG (opcional)" : "Observações (opcional)"}
            </Label>
            <Textarea
              id="notes-field"
              data-testid="textarea-notes"
              value={notes}
              onChange={(e) => updateNotes(e.target.value)}
              onBlur={() => flushNow()}
              placeholder="Observações adicionais sobre este objetivo..."
              disabled={!canEdit}
              rows={4}
              maxLength={MAX_OBJECTIVE_NOTES_LENGTH}
              className="min-h-[180px] resize-y"
            />
            <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>Use este espaço para justificar metas não cumpridas e registrar as medidas necessárias.</span>
              <span className="shrink-0 tabular-nums">
                {notes.length.toLocaleString("pt-BR")} / {MAX_OBJECTIVE_NOTES_LENGTH.toLocaleString("pt-BR")} caracteres
              </span>
            </div>
          </div>
        </Card>

        {canEdit && (
          <div className="mb-8 flex flex-col items-stretch justify-between gap-3 rounded-lg border-2 border-primary/50 bg-primary/10 p-4 sm:flex-row sm:items-center" data-testid="finalize-bar">
            <div className="space-y-1">
              <p className="font-bold text-primary">{isRag ? `Terminou o RAG ${reportYear} deste objetivo?` : "Terminou de preencher este objetivo?"}</p>
              <p className="text-sm">Tudo é salvo automaticamente. Finalize só quando todas as metas estiverem prontas.</p>
              <SaveStatusIndicator status={saveStatus} />
            </div>
            {finalizeButton("button-finalize-bottom")}
          </div>
        )}

        {isLocked && canEditPermission && (
          <div className="flex items-center justify-center gap-2 py-4 mb-8 border rounded-lg text-sm text-muted-foreground px-3 text-center">
            <Lock className="h-4 w-4 shrink-0" /> {isRag ? "RAG finalizado/conferido." : "Objetivo finalizado/conferido."}{" "}
            Desfaça a finalização para editar.
          </div>
        )}

        {!canEditPermission && !user && (
          <div className="flex items-center justify-center py-4 mb-8">
            <Button
              variant="outline"
              size="sm"
              className="h-11"
              onClick={() => setLoginOpen(true)}
              data-testid="button-login-to-edit"
            >
              Faça login para editar
            </Button>
          </div>
        )}

        {!canEditPermission && user && (
          <div className="flex items-center justify-center gap-2 py-4 mb-8 border rounded-lg text-sm text-muted-foreground px-3 text-center">
            <Lock className="h-4 w-4 shrink-0" />{" "}
            {user.role === "VIEWER"
              ? "Seu perfil é de consulta: você vê e exporta, sem editar."
              : "Você não tem permissão para editar este objetivo."}
          </div>
        )}
      </div>

      {canEdit && saveStatus === "error" && (
        <div className="fixed top-[60px] left-0 right-0 z-40 bg-destructive/90 text-destructive-foreground text-center text-xs py-1.5 px-3 flex items-center justify-center gap-1.5" data-testid="banner-error">
          <CloudOff className="h-3 w-3 shrink-0" />
          Falha ao salvar — tentando novamente
        </div>
      )}

      <AlertDialog open={confirmFinalize} onOpenChange={setConfirmFinalize}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{isRag ? `Finalizar e enviar o RAG ${reportYear}?` : "Finalizar e enviar este objetivo?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {isRag ? (
                <>
                  {emptyRag.length > 0 && <b className="block pb-2">{emptyRag.length} de {templates.length} metas ainda estão sem resultado no RAG.</b>}
                  O RAG de {objective?.name} fica travado para edição e aparece ao público. Os RDQAs não mudam.
                  Se precisar corrigir algo, use o botão Desfazer finalização.
                </>
              ) : (
                <>
                  Todas as metas de {objective?.name} em {reportYear}, de todos os quadrimestres, ficam travadas para edição e o objetivo
                  aparece como finalizado para a conferência.{isPas && " Os resultados, as justificativas e os links ficam visíveis ao público, sem login. Os arquivos anexados, não."}{isPas && ` O RAG ${reportYear} continua aberto na aba dele.`} Se precisar corrigir algo
                  ou preencher o próximo quadrimestre, use o botão Desfazer finalização.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Continuar preenchendo</AlertDialogCancel>
            <AlertDialogAction onClick={() => finalizeMutation.mutate()} data-testid="button-confirm-finalize">Finalizar e enviar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <LoginModal open={loginOpen} onOpenChange={setLoginOpen} />
    </>
  );
}
