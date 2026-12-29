/**
 * O que o público vê sem login: as metas pactuadas de todos os objetivos, mas
 * resultados, justificativas e observações só dos objetivos finalizados ou
 * conferidos. Rascunho aparece apenas para quem entrou com usuário e senha.
 *
 * Exceção: os RDQAs já entregues no DigiSUS (data/resultados_pas_<ano>.json)
 * continuam públicos. O valor mostrado é o do arquivo, não o do banco, para que
 * uma alteração ainda em rascunho não apareça.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { GoalResult, GoalTemplate, ResultPeriod } from "@shared/schema";

type DeliveredPeriod = { result: string; justification?: string; evidence?: string };
export type DeliveredResults = {
  /** Períodos já prestados: neles, meta sem valor é "Sem resultado", e não rascunho. */
  periods: Set<ResultPeriod>;
  byCode: Map<string, Partial<Record<ResultPeriod, DeliveredPeriod>>>;
};

const cache = new Map<number, DeliveredResults>();

export function deliveredResults(year: number, dataDir = path.resolve("data")): DeliveredResults {
  const cached = cache.get(year);
  if (cached) return cached;
  const file = path.join(dataDir, `resultados_pas_${year}.json`);
  const source: Array<{ code: string; periods: Partial<Record<ResultPeriod, DeliveredPeriod>> }> =
    existsSync(file) ? JSON.parse(readFileSync(file, "utf-8")) : [];
  const delivered: DeliveredResults = {
    periods: new Set(source.flatMap((item) => Object.keys(item.periods) as ResultPeriod[])),
    byCode: new Map(source.map((item) => [item.code, item.periods])),
  };
  cache.set(year, delivered);
  return delivered;
}

export function hidesDraft(loggedIn: boolean, status: string | null | undefined) {
  return !loggedIn && (status ?? "DRAFT") === "DRAFT";
}

/**
 * Retira de um objetivo o que o público não deve ver. Os RDQAs e o RAG são
 * tratados em separado: cada um aparece quando for finalizado.
 */
export function publicObjectiveView<S extends { status: string; notes: string | null; ragStatus: string; ragNotes: string | null }>(
  loggedIn: boolean,
  view: { templates: GoalTemplate[]; results: GoalResult[]; objectiveStatus: S },
  delivered: DeliveredResults
) {
  const resultsHidden = hidesDraft(loggedIn, view.objectiveStatus.status);
  const ragHidden = hidesDraft(loggedIn, view.objectiveStatus.ragStatus);
  if (!resultsHidden && !ragHidden) return { ...view, resultsHidden, ragHidden };
  const hides = (period: string) => period === "RAG" ? ragHidden : resultsHidden;
  return {
    templates: resultsHidden ? view.templates.map((template) => ({ ...template, validationNotes: {} })) : view.templates,
    results: [
      ...view.results.filter((result) => !hides(result.period)),
      ...view.templates.flatMap((template) =>
        Object.entries(delivered.byCode.get(template.metaNo ?? "") ?? {})
          .filter(([period]) => hides(period))
          .map(([period, item]) => ({
            goalTemplateId: template.id,
            period,
            resultValue: item.result,
            evidence: item.evidence ?? "",
          }))),
    ],
    objectiveStatus: {
      ...view.objectiveStatus,
      notes: resultsHidden ? null : view.objectiveStatus.notes,
      ragNotes: ragHidden ? null : view.objectiveStatus.ragNotes,
    },
    resultsHidden,
    ragHidden,
  };
}
