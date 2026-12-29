/**
 * O que o público vê sem login: as metas pactuadas de todos os objetivos, mas
 * resultados, justificativas e observações só dos objetivos finalizados ou
 * conferidos. Rascunho aparece apenas para quem entrou com usuário e senha.
 */
import type { GoalResult, GoalTemplate } from "@shared/schema";

export function hidesDraft(loggedIn: boolean, status: string | null | undefined) {
  return !loggedIn && (status ?? "DRAFT") === "DRAFT";
}

/** Retira de um objetivo em rascunho tudo o que o público não deve ver. */
export function publicObjectiveView<S extends { status: string; notes: string | null }>(
  loggedIn: boolean,
  view: { templates: GoalTemplate[]; results: GoalResult[]; objectiveStatus: S }
) {
  if (!hidesDraft(loggedIn, view.objectiveStatus.status)) return { ...view, resultsHidden: false };
  return {
    templates: view.templates.map((template) => ({ ...template, validationNotes: {} })),
    results: [],
    objectiveStatus: { ...view.objectiveStatus, notes: null },
    resultsHidden: true,
  };
}
