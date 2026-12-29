import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { CheckCircle2, ChevronDown, ExternalLink, Loader2, MessageSquareText, AlertCircle, Paperclip } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { cleanLinks, splitLinks } from "@/lib/clean-links";
import { GoalAttachments, useGoalAttachments } from "@/components/goal-attachments";
import {
  GOAL_FOLLOW_UP_FIELDS,
  GOAL_FOLLOW_UP_FIELD_NAMES,
  followUpKey,
  type GoalFollowUpField,
  type ResultPeriod,
} from "@shared/schema";

const PERIOD_LABELS: Record<ResultPeriod, string> = {
  Q1: "RDQA 1",
  Q2: "RDQA 2",
  Q3: "RDQA 3",
  RAG: "RAG",
};

const FIELD_HINTS: Record<GoalFollowUpField, string> = {
  justificativa:
    "Explique o resultado: o que levou a ele, principalmente se a meta não foi atingida ou ficou sem apuração. Este texto vai para a coluna de justificativas do relatório.",
  acoesRealizadas: "O que foi feito no período para alcançar a meta.",
  pendencias: "O que impediu ou atrasou a execução.",
  proximasEtapas: "O que será feito no próximo quadrimestre.",
  evidencias: "Links ou números de processo que comprovam o resultado (Drive, SEI, portal).",
};

const LINK_CLASS = "break-all font-medium text-blue-700 underline underline-offset-2 hover:text-blue-900 dark:text-blue-400";

/** Links do campo de evidências, para abrir com um clique: dentro da caixa de texto eles não são clicáveis. */
function EvidenceLinks({ value, id }: { value: string; id: string }) {
  const links = splitLinks(cleanLinks(value)).filter((part) => part.href);
  if (links.length === 0) return null;
  return (
    <ul className="space-y-1" aria-label="Links informados" data-testid={`links-${id}`}>
      {links.map((link, index) => (
        <li key={index} className="flex items-start gap-2 rounded border bg-background px-3 py-2 text-sm">
          <ExternalLink className="mt-0.5 h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
          <a href={link.href} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>{link.text}</a>
        </li>
      ))}
    </ul>
  );
}

/** Um período tem resultado preenchido mas ainda não tem justificativa. */
export function periodNeedsJustification(
  values: Record<string, string>,
  period: ResultPeriod
) {
  return (values[period] || "").trim() !== "" &&
    (values[followUpKey(period, "justificativa")] || "").trim() === "";
}

export function GoalFollowUp({
  year,
  objectiveId,
  templateId,
  periods,
  values,
  disabled,
  onChange,
  onBlur,
  onSave,
  saveStatus,
  reference,
}: {
  /** Ano da PAS; null no ciclo histórico, que não tem anexos. */
  year: number | null;
  objectiveId: number;
  templateId: number;
  periods: readonly ResultPeriod[];
  values: Record<string, string>;
  disabled: boolean;
  onChange: (key: string, value: string) => void;
  onBlur: () => void;
  /** Salva tudo e espera; false se algo não foi salvo. */
  onSave: () => Promise<boolean>;
  saveStatus: ReactNode;
  /** Textos de outros períodos, para consulta ao escrever (no RAG, os dos RDQAs). */
  reference?: ReactNode;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const saveAndClose = async () => {
    setSaving(true);
    const saved = await onSave();
    setSaving(false);
    if (saved) {
      setOpen(false);
      toast({ title: "Meta salva", description: "Você pode voltar e alterar quando quiser, até finalizar o objetivo." });
    } else {
      toast({ title: "Ainda não foi salvo", description: "Confira sua conexão. O app continua tentando; não feche a página.", variant: "destructive" });
    }
  };
  const latestWithResult = [...periods].reverse().find((p) => (values[p] || "").trim() !== "");
  const [period, setPeriod] = useState<ResultPeriod>(latestWithResult ?? periods[0]);

  const attachments = useGoalAttachments(year, objectiveId, templateId);

  const justified = periods.filter(
    (p) => (values[followUpKey(p, "justificativa")] || "").trim() !== ""
  ).length;
  const missing = periods.filter((p) => periodNeedsJustification(values, p));

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-between h-auto min-h-9 py-2 text-xs whitespace-normal text-left"
          data-testid={`button-follow-up-${templateId}`}
        >
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <MessageSquareText className="h-3.5 w-3.5" />
            Justificativa e acompanhamento
            <span className="text-muted-foreground">
              ({justified} de {periods.length} {periods.length === 1 ? "período" : "períodos"})
            </span>
            {attachments.length > 0 && (
              <span className="flex items-center gap-1 text-primary" data-testid={`count-attachments-${templateId}`}>
                <Paperclip className="h-3 w-3" /> {attachments.length} {attachments.length === 1 ? "anexo" : "anexos"}
              </span>
            )}
            {missing.length > 0 && (
              <span
                className="flex items-center gap-1 text-amber-600"
                data-testid={`hint-missing-justification-${templateId}`}
              >
                <AlertCircle className="h-3 w-3" />
                falta justificar {missing.map((p) => PERIOD_LABELS[p]).join(", ")}
              </span>
            )}
          </span>
          <ChevronDown className="h-3 w-3 shrink-0" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="rounded-md border bg-muted/20 p-3 space-y-3 mt-1">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Período">
            {periods.map((p) => (
              <Button
                key={p}
                type="button"
                role="tab"
                aria-selected={p === period}
                size="sm"
                variant={p === period ? "default" : "outline"}
                className="h-8 text-xs"
                onClick={() => setPeriod(p)}
                data-testid={`tab-follow-up-${templateId}-${p}`}
              >
                {PERIOD_LABELS[p]}
                {periodNeedsJustification(values, p) && (
                  <span className="ml-1 h-1.5 w-1.5 rounded-full bg-amber-500" aria-label="sem justificativa" />
                )}
              </Button>
            ))}
          </div>

          {periodNeedsJustification(values, period) && !disabled && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Recomendado: o resultado do {PERIOD_LABELS[period]} já foi preenchido. Uma justificativa
              curta ajuda o Conselho a entender o número.
            </p>
          )}

          {reference}

          {GOAL_FOLLOW_UP_FIELD_NAMES.map((field) => {
            const key = followUpKey(period, field);
            const { label, maxLength } = GOAL_FOLLOW_UP_FIELDS[field];
            const value = values[key] || "";
            const id = `follow-up-${templateId}-${key}`;
            return (
              <div key={key} className="space-y-1">
                <Label htmlFor={id} className="text-xs font-medium">
                  {label}
                  {field === "justificativa" && (
                    <span className="ml-1 font-normal text-muted-foreground">(recomendada)</span>
                  )}
                </Label>
                <Textarea
                  id={id}
                  value={value}
                  onChange={(e) => onChange(key, e.target.value.slice(0, maxLength))}
                  onBlur={() => {
                    if (field === "evidencias" && cleanLinks(value) !== value) onChange(key, cleanLinks(value));
                    onBlur();
                  }}
                  disabled={disabled}
                  rows={field === "justificativa" ? 3 : 2}
                  maxLength={maxLength}
                  className="text-sm"
                  placeholder={disabled ? "—" : undefined}
                  data-testid={`input-${id}`}
                />
                <p className="flex justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>{period === "RAG" && field === "proximasEtapas" ? "O que será feito no próximo ano." : FIELD_HINTS[field]}</span>
                  <span className="shrink-0 tabular-nums">{value.length}/{maxLength}</span>
                </p>
                {field === "evidencias" && <EvidenceLinks value={value} id={id} />}
              </div>
            );
          })}

          {year !== null && (
            <GoalAttachments
              year={year}
              objectiveId={objectiveId}
              templateId={templateId}
              period={period}
              periodLabel={PERIOD_LABELS[period]}
              attachments={attachments}
              linkFieldId={`follow-up-${templateId}-${followUpKey(period, "evidencias")}`}
              disabled={disabled}
            />
          )}

          {!disabled && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3" data-testid={`save-bar-${templateId}`}>
              <div className="space-y-1 text-sm">
                <p>O que você escreve e anexa é salvo automaticamente.</p>
                {saveStatus}
              </div>
              <Button type="button" className="h-11 w-full sm:w-auto" disabled={saving} onClick={() => void saveAndClose()} data-testid={`button-save-goal-${templateId}`}>
                {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-1.5 h-4 w-4" />}
                Salvar e fechar
              </Button>
            </div>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** O que foi escrito nos três RDQAs, para apoiar o texto do RAG. */
export function QuarterTexts({ values }: { values: Record<string, string> }) {
  const quarters = (["Q1", "Q2", "Q3"] as const).filter((period) =>
    GOAL_FOLLOW_UP_FIELD_NAMES.some((field) => (values[followUpKey(period, field)] || "").trim()));
  if (quarters.length === 0) return null;
  return (
    <details className="rounded-md border bg-background p-3">
      <summary className="cursor-pointer text-sm font-medium">Ver o que foi escrito nos RDQAs</summary>
      <div className="mt-2 space-y-3">
        {quarters.map((period) => (
          <FollowUpSummary
            key={period}
            period={period}
            result={Object.fromEntries(GOAL_FOLLOW_UP_FIELD_NAMES.map((field) =>
              [GOAL_FOLLOW_UP_FIELDS[field].column, values[followUpKey(period, field)] || ""]))}
          />
        ))}
      </div>
    </details>
  );
}

/** Leitura da justificativa e do acompanhamento na tela de conferência. */
export function FollowUpSummary({
  result,
  period,
}: {
  result: Partial<Record<"justification" | "actionsDone" | "pendingIssues" | "nextSteps" | "evidence", string | null>> | undefined;
  period: ResultPeriod;
}) {
  if (!result) return null;
  const items = GOAL_FOLLOW_UP_FIELD_NAMES
    .map((field) => ({ field, label: GOAL_FOLLOW_UP_FIELDS[field].label, value: result[GOAL_FOLLOW_UP_FIELDS[field].column] || "" }))
    .filter((item) => item.value.trim() !== "");
  if (items.length === 0) return null;
  return (
    <div className="text-xs space-y-0.5" data-testid={`follow-up-summary-${period}`}>
      <p className="font-medium text-muted-foreground">{PERIOD_LABELS[period]}</p>
      {items.map((item) => (
        <p key={item.field} className="whitespace-pre-wrap break-words">
          <span className="font-medium">{item.label}: </span>
          {splitLinks(item.value).map((part, index) => part.href
            ? <a key={index} href={part.href} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>{part.text}</a>
            : part.text)}
        </p>
      ))}
    </div>
  );
}
