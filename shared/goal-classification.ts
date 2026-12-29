/**
 * Classificação automática do alcance das metas, seguindo os critérios do
 * "Consolidado PAS 2026 – RDQA 1 – RDQA 2" da SEMUS Varginha.
 *
 * Situações (exclusivas) de uma meta programada em um período:
 *  - ATINGIDA: resultado igual ou superior ao parâmetro (ou igual/inferior,
 *    quando menor é melhor).
 *  - NAO_ATINGIDA: resultado numérico que não alcança o parâmetro.
 *  - SEM_APURACAO: registro de "Sem apuração" (ou texto sem número).
 *  - POSSIVEL_NSA: registro de NSA / "não se aplica" / ausência de casos.
 *  - SEM_RESULTADO: campo de resultado vazio.
 *  - REQUER_VALIDACAO: há resultado, mas a meta não tem número comparável ou o
 *    resultado mistura número e texto.
 *
 * Metas não programadas no ano (meta anual vazia, "-", "0" ou "não
 * programada") ficam fora do cálculo de alcance.
 *
 * Parâmetro do período: metas não cumulativas (percentual, cobertura, razão,
 * situação 0/1) comparam direto com a meta anual. Metas cumulativas
 * (contagens) usam meta anual ÷ 3 em cada quadrimestre e a meta anual no RAG.
 */

export const SITUATIONS = [
  "ATINGIDA",
  "NAO_ATINGIDA",
  "SEM_APURACAO",
  "POSSIVEL_NSA",
  "SEM_RESULTADO",
  "REQUER_VALIDACAO",
] as const;
export type Situation = typeof SITUATIONS[number];

export const SITUATION_LABELS: Record<Situation, string> = {
  ATINGIDA: "Atingida",
  NAO_ATINGIDA: "Não atingida",
  SEM_APURACAO: "Sem apuração",
  POSSIVEL_NSA: "Possível NSA",
  SEM_RESULTADO: "Sem resultado",
  REQUER_VALIDACAO: "Requer validação",
};

export type GoalNature = "CUMULATIVA" | "NAO_CUMULATIVA";
export type ClassificationPeriod = "Q1" | "Q2" | "Q3" | "RAG";

/**
 * Metas em que menor é melhor, quando a meta não traz a regra própria
 * (numeração do DigiSUS; 5.1.6 é a numeração antiga do abandono de TB).
 * 2.2.23 saiu: o indicador é "% de redução do tempo", maior é melhor.
 * Chave: código da meta; valor opcional: trecho do indicador, para quando o
 * mesmo código tem mais de uma linha (5.1.6 tem contatos e abandono).
 */
export const LOWER_IS_BETTER: Array<{ code: string; indicatorIncludes?: string }> = [
  { code: "1.1.12" },
  { code: "2.2.27" },
  { code: "5.1.21", indicatorIncludes: "abandono" },
  { code: "5.1.6", indicatorIncludes: "abandono" },
];

const normalize = (value: string | null | undefined) =>
  (value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Lê o primeiro número de um texto ("80%", "1.234,5", "≥1", "abaixo de 20%"). */
export function parseNumber(value: string | null | undefined): number | null {
  const match = /-?\d+(?:[.,]\d+)*/.exec(value || "");
  if (!match) return null;
  let raw = match[0];
  if (raw.includes(",")) {
    raw = raw.replace(/\./g, "").replace(",", ".");
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(raw)) {
    raw = raw.replace(/\./g, "");
  }
  const number = Number(raw);
  return Number.isFinite(number) ? number : null;
}

/** Resultado "só número": aceita sinais, %, unidades curtas e texto entre parênteses. */
export function isPlainNumeric(value: string) {
  const text = normalize(value).replace(/\(.*?\)/g, "").trim();
  return /^[<>≥≤~±=]*\s*-?\d+(?:[.,]\d+)*\s*(%|por cento|dias?|un\.?|unidades?|n[ºo°]?)?\.?$/.test(text);
}

export function isProgrammed(target: string | null | undefined) {
  const text = normalize(target);
  if (!text || text === "-" || text === "--" || text.includes("nao programad")) return false;
  const number = parseNumber(text);
  if (number === 0 && /^[0.,\s%]+$/.test(text)) return false;
  return true;
}

export function natureFor(unit: string | null | undefined, indicator?: string | null): GoalNature {
  const text = normalize(unit);
  const ind = normalize(indicator);
  if (/situacao|0.?1|%|porcent|percent|razao|proporc|cobertura|taxa|indice/.test(text)) return "NAO_CUMULATIVA";
  if (/^(numero|n[º°o]?\b|nº|unidade|quantidade)/.test(text) || /n[º°]/.test(text)) {
    if (/^(situacao|proporcao|percentual|razao|cobertura|taxa)/.test(ind)) return "NAO_CUMULATIVA";
    return "CUMULATIVA";
  }
  return "NAO_CUMULATIVA";
}

export function isLowerBetter(code: string | null | undefined, target: string | null | undefined, indicator: string | null | undefined) {
  const ind = normalize(indicator);
  const listed = LOWER_IS_BETTER.some((item) =>
    item.code === (code || "").trim() && (!item.indicatorIncludes || ind.includes(item.indicatorIncludes))
  );
  if (listed) return true;
  const t = normalize(target);
  return /↓|abaixo de|no maximo|ate no max|≤|^<|reduzir para/.test(t);
}

export interface ClassifyInput {
  code?: string | null;
  indicator?: string | null;
  unit?: string | null;
  target: string | null | undefined;
  result: string | null | undefined;
  justification?: string | null;
  period: ClassificationPeriod;
  /** Regras cadastradas na meta; quando vazias, valem as regras automáticas. */
  nature?: string | null;
  lowerIsBetter?: number | boolean | null;
  /** Motivo de "Requer validação" no período (divergência documentada). */
  validationNote?: string | null;
}

export interface Classification {
  programmed: boolean;
  situation: Situation | null;
  nature: GoalNature;
  lowerIsBetter: boolean;
  targetValue: number | null;
  parameter: number | null;
  resultValue: number | null;
}

export function classifyGoal(input: ClassifyInput): Classification {
  const nature: GoalNature =
    input.nature === "CUMULATIVA" || input.nature === "NAO_CUMULATIVA"
      ? input.nature
      : natureFor(input.unit, input.indicator);
  const lowerIsBetter =
    input.lowerIsBetter === null || input.lowerIsBetter === undefined
      ? isLowerBetter(input.code, input.target, input.indicator)
      : Boolean(input.lowerIsBetter);
  const programmed = isProgrammed(input.target);
  const targetValue = parseNumber(input.target);
  const base = { programmed, nature, lowerIsBetter, targetValue, parameter: null, resultValue: null };
  if (!programmed) return { ...base, situation: null };

  const result = (input.result || "").trim();
  if (!result) return { ...base, situation: "SEM_RESULTADO" };

  const text = normalize(result);
  const justification = normalize(input.justification);
  if (/\bnsa\b|nao se aplica|sem casos?|nenhum caso|ausencia de (casos?|agravo)|sem ocorrencia/.test(text)) {
    return { ...base, situation: "POSSIVEL_NSA" };
  }
  if (/sem apura|nao apurad|em apuracao|nao informad|sem dados|aguardando/.test(text)) {
    const nsa = /\bnsa\b|nao se aplica|sem casos?|nenhum caso|ausencia de (casos?|agravo)|sem ocorrencia/.test(justification);
    return { ...base, situation: nsa ? "POSSIVEL_NSA" : "SEM_APURACAO" };
  }

  const resultValue = parseNumber(result);
  if (resultValue === null) return { ...base, situation: "SEM_APURACAO" };
  if (!isPlainNumeric(result) || targetValue === null || (input.validationNote || "").trim()) {
    return { ...base, resultValue, situation: "REQUER_VALIDACAO" };
  }

  const parameter = nature === "CUMULATIVA" && input.period !== "RAG" ? targetValue / 3 : targetValue;
  const reached = lowerIsBetter ? resultValue <= parameter + 1e-9 : resultValue >= parameter - 1e-9;
  return {
    ...base,
    resultValue,
    parameter,
    situation: reached ? "ATINGIDA" : "NAO_ATINGIDA",
  };
}
