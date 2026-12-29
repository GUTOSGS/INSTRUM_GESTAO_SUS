import { annualTargetFor, type Directive, type GoalResult, type GoalTemplate, type Objective } from "@shared/schema";
import { hidesDraft } from "./public-view";
import { classifyGoal, type Situation, type GoalNature } from "@shared/goal-classification";

export const DASHBOARD_PERIODS = ["Q1", "Q2", "Q3", "RAG"] as const;
export type DashboardPeriod = typeof DASHBOARD_PERIODS[number];

export interface DashboardPeriodCell {
  result: string;
  situation: Situation | null;
  parameter: number | null;
  justification: string;
  updatedAt: string | null;
}

export interface DashboardGoal {
  id: number;
  code: string;
  description: string;
  indicator: string;
  unit: string;
  target: string;
  sector: string;
  programmed: boolean;
  nature: GoalNature;
  lowerIsBetter: boolean;
  directiveId: number;
  directiveLabel: string;
  directiveName: string;
  directiveNumber: number;
  objectiveId: number;
  objectiveLabel: string;
  objectiveName: string;
  objectiveCode: string;
  objectiveStatus: string;
  /** Objetivo em rascunho visto sem login: resultados não enviados. */
  resultsHidden: boolean;
  periods: Record<DashboardPeriod, DashboardPeriodCell>;
}

type Tree = Array<Directive & { objectives: Objective[] }>;

/** "2.2.14" -> ["2", "2.2"]; vazio se o código não segue o padrão. */
function codeParts(code: string | null) {
  const match = /^(\d+)\.(\d+)/.exec((code || "").trim());
  return match ? { directive: Number(match[1]), objective: `${match[1]}.${match[2]}` } : null;
}

const titleCase = (value: string) =>
  value.length > 0 && value === value.toUpperCase()
    ? value.toLowerCase().split(" ").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ")
        .replace(/\b(E|De|Da|Do|Das|Dos|Em)\b/g, (word) => word.toLowerCase())
    : value;

/**
 * Junta metas, resultados e status de um ano da PAS em uma lista plana, já
 * classificada, para o painel interativo. Cada linha é uma meta da PAS.
 */
export function buildDashboardGoals(
  tree: Tree,
  templates: GoalTemplate[],
  results: GoalResult[],
  statuses: Array<{ objectiveId: number; status: string }>,
  year: number,
  loggedIn: boolean
): DashboardGoal[] {
  const resultsByTemplate = new Map<number, GoalResult[]>();
  for (const result of results) {
    const list = resultsByTemplate.get(result.goalTemplateId) ?? [];
    list.push(result);
    resultsByTemplate.set(result.goalTemplateId, list);
  }
  const objectiveInfo = new Map<number, { directive: Directive; objective: Objective; directiveIndex: number }>();
  tree.forEach((directive, directiveIndex) => {
    for (const objective of directive.objectives) objectiveInfo.set(objective.id, { directive, objective, directiveIndex });
  });

  // Número da diretriz e do objetivo vêm do código das metas ("2.2.14").
  const directiveNumber = new Map<number, number>();
  const objectiveNumber = new Map<number, string>();
  for (const template of templates) {
    const parts = codeParts(template.metaNo);
    const info = objectiveInfo.get(template.objectiveId);
    if (!parts || !info) continue;
    if (!directiveNumber.has(info.directive.id)) directiveNumber.set(info.directive.id, parts.directive);
    if (!objectiveNumber.has(template.objectiveId)) objectiveNumber.set(template.objectiveId, parts.objective);
  }

  const goals: DashboardGoal[] = [];
  for (const template of templates) {
    const info = objectiveInfo.get(template.objectiveId);
    if (!info) continue;
    const { directive, objective, directiveIndex } = info;
    const dNumber = directiveNumber.get(directive.id) ?? directiveIndex + 1;
    const oNumber = objectiveNumber.get(objective.id) ?? objective.code;
    const target = annualTargetFor(template, year);
    const objectiveStatus = statuses.find((status) => status.objectiveId === objective.id)?.status ?? "DRAFT";
    const resultsHidden = hidesDraft(loggedIn, objectiveStatus);
    const own = resultsHidden ? [] : resultsByTemplate.get(template.id) ?? [];
    const periods = {} as Record<DashboardPeriod, DashboardPeriodCell>;
    let base: ReturnType<typeof classifyGoal> | null = null;
    for (const period of DASHBOARD_PERIODS) {
      const row = own.find((result) => result.period === period);
      const classification = classifyGoal({
        code: template.metaNo,
        indicator: template.monitoringIndicator,
        unit: template.unitOfMeasure,
        target,
        result: row?.resultValue,
        justification: row?.justification,
        period,
        nature: template.nature,
        lowerIsBetter: template.lowerIsBetter,
        validationNote: template.validationNotes?.[period],
      });
      base = classification;
      periods[period] = {
        result: row?.resultValue ?? "",
        // "Sem resultado" seria falso: o resultado pode existir e estar em rascunho.
        situation: resultsHidden ? null : classification.situation,
        parameter: classification.parameter,
        justification: row?.justification ?? "",
        updatedAt: row?.updatedAt ? new Date(row.updatedAt).toISOString() : null,
      };
    }
    goals.push({
      id: template.id,
      code: template.metaNo || "",
      description: template.metaDescription,
      indicator: template.monitoringIndicator,
      unit: template.unitOfMeasure,
      target,
      sector: template.sector || "",
      programmed: base?.programmed ?? false,
      nature: base?.nature ?? "NAO_CUMULATIVA",
      lowerIsBetter: base?.lowerIsBetter ?? false,
      directiveId: directive.id,
      directiveNumber: dNumber,
      directiveLabel: `Diretriz ${dNumber}`,
      directiveName: titleCase(directive.name),
      objectiveId: objective.id,
      objectiveCode: objective.code,
      objectiveLabel: String(oNumber),
      objectiveName: objective.name,
      objectiveStatus,
      resultsHidden,
      periods,
    });
  }
  return goals.sort((a, b) =>
    a.directiveNumber - b.directiveNumber ||
    a.objectiveLabel.localeCompare(b.objectiveLabel, "pt-BR", { numeric: true }) ||
    a.code.localeCompare(b.code, "pt-BR", { numeric: true })
  );
}
