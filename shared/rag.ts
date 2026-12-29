/**
 * Consolidado do RAG a partir dos três RDQAs. O app só propõe um valor único
 * quando a conta não deixa dúvida; nos outros casos mostra as opções e o motivo,
 * e quem preenche decide. Nada é gravado sem um clique.
 *
 *  - Contagens (cumulativas): somar, ou repetir o último valor se os RDQAs já
 *    foram informados acumulados. O cadastro não diz qual dos dois vale em cada
 *    meta, então as duas opções aparecem quando dão resultados diferentes.
 *  - Demais (percentual, cobertura, razão, situação 0/1): último resultado.
 *    A média de percentuais não é proposta: os denominadores podem mudar.
 */
import { isPlainNumeric, isProgrammed, natureFor, parseNumber } from "./goal-classification";
import { annualTargetFor, type GoalTemplate, type ResultPeriod } from "./schema";

export type RagOption = { value: string; label: string };
export type RagProposal = {
  options: RagOption[];
  /** Uma opção só, sem ressalva: pode entrar no preenchimento em lote. */
  clear: boolean;
  note: string;
};

const QUARTERS = [["Q1", "RDQA 1"], ["Q2", "RDQA 2"], ["Q3", "RDQA 3"]] as const;
const list = (items: string[]) => items.join(items.length === 2 ? " e " : ", ");
const format = (value: number) => value.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

export function proposeRag(
  template: Pick<GoalTemplate, "nature" | "unitOfMeasure" | "monitoringIndicator" | "annualTargets" | "annualTarget2026" | "annualTarget2027" | "validationNotes">,
  values: Partial<Record<ResultPeriod, string>>,
  year: number
): RagProposal {
  const target = annualTargetFor(template, year);
  if (!isProgrammed(target)) return { options: [], clear: false, note: `Meta não programada para ${year}.` };

  const quarters = QUARTERS.map(([period, label]) => {
    const text = (values[period] ?? "").trim();
    return { label, text, number: text && isPlainNumeric(text) ? parseNumber(text) : null };
  });
  if (!quarters[2].text) {
    return { options: [], clear: false, note: "O consolidado aparece aqui quando o RDQA 3 for preenchido." };
  }

  const numeric = quarters.filter((item): item is typeof item & { number: number } => item.number !== null);
  if (numeric.length === 0) {
    const same = quarters.every((item) => item.text.toLowerCase() === quarters[2].text.toLowerCase());
    return {
      options: [{ value: quarters[2].text, label: same ? "Igual nos três RDQAs" : "Como no RDQA 3" }],
      clear: same,
      note: same ? "" : "Os RDQAs não têm número para consolidar.",
    };
  }

  const left = quarters.filter((item) => item.number === null).map((item) => item.label);
  const last = numeric[numeric.length - 1];
  const notes: string[] = [];
  if (left.length) notes.push(`${list(left)} sem número: não ${left.length === 1 ? "entrou" : "entraram"} na conta.`);
  if (Object.values(template.validationNotes ?? {}).some((note) => note.trim())) {
    notes.push("Há divergência registrada nesta meta em um RDQA: confira antes de usar.");
  }

  const nature = template.nature === "CUMULATIVA" || template.nature === "NAO_CUMULATIVA"
    ? template.nature : natureFor(template.unitOfMeasure, template.monitoringIndicator);
  if (nature === "CUMULATIVA") {
    const sum = numeric.reduce((total, item) => total + item.number, 0);
    const options = [{ value: format(sum), label: "Soma dos RDQAs" }];
    if (Math.abs(sum - last.number) > 1e-9) {
      options.push({ value: format(last.number), label: `Só o ${last.label}, já acumulado` });
      notes.unshift("Some se cada RDQA trouxe só o seu quadrimestre; use o último se ele já traz o acumulado do ano.");
    }
    return { options, clear: options.length === 1 && notes.length === 0, note: notes.join(" ") };
  }

  const steady = numeric.every((item) => item.number === last.number);
  const isSituation = !/%|percent|porcent|propor|raz[aã]o|taxa/i.test(template.unitOfMeasure) &&
    parseNumber(target) === 1 && numeric.every((item) => item.number === 0 || item.number === 1);
  if (!steady && !isSituation) {
    notes.unshift("Se o resultado foi apurado a cada quadrimestre, refaça a conta com os totais do ano. Não use a média dos três.");
  }
  return {
    options: [{ value: last.text, label: `Último resultado (${last.label})` }],
    clear: notes.length === 0,
    note: notes.join(" "),
  };
}
