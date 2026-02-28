import { useState, useEffect } from "react";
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
} from "lucide-react";
import type { Entry, UpsertEntry } from "@shared/schema";

interface DirectiveTree {
  id: number;
  name: string;
  slug: string;
  objectives: {
    id: number;
    directiveId: number;
    code: string;
    name: string;
    canEdit: boolean;
  }[];
}

const PERIODS = ["Q1", "Q2", "Q3", "RAG"] as const;
const STATUSES = [
  { value: "NAO_INICIADO", label: "Não Iniciado", icon: CircleDashed, color: "text-muted-foreground" },
  { value: "EM_ANDAMENTO", label: "Em Andamento", icon: Clock, color: "text-amber-500" },
  { value: "CONCLUIDO", label: "Concluído", icon: CheckCircle2, color: "text-emerald-500" },
] as const;

const currentYear = new Date().getFullYear();
const years = Array.from({ length: 5 }, (_, i) => currentYear - 2 + i);

export default function ObjectivePage() {
  const params = useParams<{ id: string }>();
  const objectiveId = parseInt(params.id, 10);
  const [, navigate] = useLocation();
  const { user, canEdit: userCanEdit } = useAuth();
  const { toast } = useToast();
  const [loginOpen, setLoginOpen] = useState(false);
  const [year, setYear] = useState(currentYear);
  const [activePeriod, setActivePeriod] = useState<string>("Q1");
  const [formData, setFormData] = useState<Record<string, UpsertEntry>>({});

  const { data: tree } = useQuery<DirectiveTree[]>({
    queryKey: ["/api/directives"],
  });

  const { data: entries, isLoading: entriesLoading } = useQuery<Entry[]>({
    queryKey: ["/api/objectives", objectiveId.toString(), `entries?year=${year}`],
    queryFn: getQueryFn({ on401: "returnNull" }),
  });

  const objective = tree
    ?.flatMap((d) => d.objectives.map((o) => ({ ...o, directiveName: d.name })))
    .find((o) => o.id === objectiveId);

  const canEdit = user ? userCanEdit(objectiveId) : false;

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

  const saveMutation = useMutation({
    mutationFn: async ({ period, data }: { period: string; data: UpsertEntry }) => {
      const res = await apiRequest(
        "PUT",
        `/api/objectives/${objectiveId}/entries/${period}?year=${year}`,
        data
      );
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["/api/objectives", objectiveId.toString()],
      });
      toast({
        title: "Salvo com sucesso",
        description: `Dados do período ${activePeriod} atualizados.`,
      });
    },
    onError: (err: Error) => {
      toast({
        title: "Erro ao salvar",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const handleSave = () => {
    if (!user) {
      setLoginOpen(true);
      return;
    }
    const data = formData[activePeriod];
    if (data) {
      saveMutation.mutate({ period: activePeriod, data });
    }
  };

  const updateField = (period: string, field: keyof UpsertEntry, value: string) => {
    setFormData((prev) => ({
      ...prev,
      [period]: {
        ...prev[period],
        [field]: value,
      },
    }));
  };

  const getEntryForPeriod = (period: string) => {
    return entries?.find((e) => e.period === period);
  };

  const getPeriodStatusIcon = (period: string) => {
    const entry = getEntryForPeriod(period);
    const status = entry?.status || "NAO_INICIADO";
    const s = STATUSES.find((st) => st.value === status);
    if (!s) return null;
    const Icon = s.icon;
    return <Icon className={`h-3.5 w-3.5 ${s.color}`} />;
  };

  if (!objective && !entriesLoading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-center">
        <p className="text-muted-foreground">Objetivo não encontrado.</p>
        <Button variant="secondary" className="mt-4" onClick={() => navigate("/")}>
          Voltar
        </Button>
      </div>
    );
  }

  return (
    <>
      <div className="mx-auto max-w-4xl px-4 py-6">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate("/")}
          className="mb-4"
          data-testid="button-back"
        >
          <ArrowLeft className="h-4 w-4 mr-1" />
          Voltar
        </Button>

        {objective ? (
          <div className="mb-6">
            <p className="text-sm text-muted-foreground mb-1">
              {objective.directiveName}
            </p>
            <div className="flex items-center gap-3 flex-wrap">
              <Badge variant="outline">{objective.code}</Badge>
              <h2 className="text-xl font-bold" data-testid="text-objective-title">
                {objective.name}
              </h2>
              {canEdit ? (
                <Badge variant="default" className="ml-auto gap-1">
                  <PenLine className="h-3 w-3" />
                  Pode editar
                </Badge>
              ) : (
                <Badge variant="secondary" className="ml-auto gap-1">
                  <Lock className="h-3 w-3" />
                  Somente leitura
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

        <div className="flex items-center gap-3 mb-6">
          <CalendarDays className="h-4 w-4 text-muted-foreground" />
          <Label className="text-sm text-muted-foreground">Ano:</Label>
          <Select
            value={year.toString()}
            onValueChange={(v) => setYear(parseInt(v, 10))}
          >
            <SelectTrigger className="w-28" data-testid="select-year">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {years.map((y) => (
                <SelectItem key={y} value={y.toString()}>
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <Tabs value={activePeriod} onValueChange={setActivePeriod}>
          <TabsList className="grid w-full grid-cols-4 mb-4" data-testid="tabs-period">
            {PERIODS.map((p) => (
              <TabsTrigger
                key={p}
                value={p}
                className="gap-1.5"
                data-testid={`tab-${p}`}
              >
                {getPeriodStatusIcon(p)}
                {p}
              </TabsTrigger>
            ))}
          </TabsList>

          {PERIODS.map((period) => {
            const currentFormData = formData[period] || {
              status: "NAO_INICIADO",
              resultado: "",
              evidencias: "",
              observacoes: "",
            };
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
                        <Select
                          value={currentFormData.status}
                          onValueChange={(v) => updateField(period, "status", v)}
                          disabled={!canEdit}
                        >
                          <SelectTrigger
                            id={`status-${period}`}
                            data-testid={`select-status-${period}`}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {STATUSES.map((s) => {
                              const Icon = s.icon;
                              return (
                                <SelectItem key={s.value} value={s.value}>
                                  <div className="flex items-center gap-2">
                                    <Icon className={`h-4 w-4 ${s.color}`} />
                                    {s.label}
                                  </div>
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor={`resultado-${period}`}>Resultado</Label>
                        <Textarea
                          id={`resultado-${period}`}
                          data-testid={`textarea-resultado-${period}`}
                          value={currentFormData.resultado}
                          onChange={(e) =>
                            updateField(period, "resultado", e.target.value)
                          }
                          placeholder="Descreva os resultados alcançados..."
                          disabled={!canEdit}
                          rows={4}
                        />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor={`evidencias-${period}`}>
                          Evidências / Links
                        </Label>
                        <Textarea
                          id={`evidencias-${period}`}
                          data-testid={`textarea-evidencias-${period}`}
                          value={currentFormData.evidencias}
                          onChange={(e) =>
                            updateField(period, "evidencias", e.target.value)
                          }
                          placeholder="Cole links ou descreva as evidências..."
                          disabled={!canEdit}
                          rows={3}
                        />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor={`observacoes-${period}`}>
                          Observações
                        </Label>
                        <Textarea
                          id={`observacoes-${period}`}
                          data-testid={`textarea-observacoes-${period}`}
                          value={currentFormData.observacoes}
                          onChange={(e) =>
                            updateField(period, "observacoes", e.target.value)
                          }
                          placeholder="Observações adicionais..."
                          disabled={!canEdit}
                          rows={3}
                        />
                      </div>

                      {entry?.updatedBy && (
                        <p className="text-xs text-muted-foreground pt-2 border-t">
                          Última atualização por{" "}
                          <span className="font-medium">{entry.updatedBy}</span>{" "}
                          em{" "}
                          {entry.updatedAt
                            ? new Date(entry.updatedAt).toLocaleString("pt-BR")
                            : "—"}
                        </p>
                      )}

                      {canEdit && (
                        <div className="flex justify-end pt-2">
                          <Button
                            onClick={handleSave}
                            disabled={saveMutation.isPending}
                            data-testid={`button-save-${period}`}
                          >
                            {saveMutation.isPending ? (
                              <Loader2 className="h-4 w-4 animate-spin mr-1" />
                            ) : (
                              <Save className="h-4 w-4 mr-1" />
                            )}
                            Salvar {period}
                          </Button>
                        </div>
                      )}

                      {!canEdit && !user && (
                        <div className="flex items-center justify-center py-3 border-t">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setLoginOpen(true)}
                            data-testid="button-login-to-edit"
                          >
                            Faça login para editar
                          </Button>
                        </div>
                      )}

                      {!canEdit && user && (
                        <div className="flex items-center justify-center gap-2 py-3 border-t text-sm text-muted-foreground">
                          <Lock className="h-4 w-4" />
                          Você não tem permissão para editar este objetivo.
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
