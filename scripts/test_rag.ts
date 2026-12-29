import assert from "node:assert/strict";
import { proposeRag } from "../shared/rag";

const goal = (over: Record<string, unknown> = {}) => ({
  nature: "CUMULATIVA", unitOfMeasure: "Número", monitoringIndicator: "Relatórios emitidos", annualTargets: { "2026": "3" },
  annualTarget2026: null, annualTarget2027: null, validationNotes: {}, ...over,
});
const run = (over: Record<string, unknown>, q1: string, q2: string, q3: string) => {
  const proposal = proposeRag(goal(over), { Q1: q1, Q2: q2, Q3: q3 }, 2026);
  return [proposal.options.map((option) => option.value), proposal.clear] as const;
};

// Contagem: soma ou último valor, sem decidir sozinho quando diferem
assert.deepEqual(run({}, "1,00", "1,00", "1,00"), [["3", "1"], false]);
assert.deepEqual(run({}, "1,00", "2,00", "3,00"), [["6", "3"], false]);
assert.deepEqual(run({}, "0", "0", "1,00"), [["1"], true]);
assert.deepEqual(run({}, "0", "0", "0"), [["0"], true]);
assert.deepEqual(run({}, "8.000,00", "8.000,00", "500,5"), [["16.500,5", "500,5"], false]);
assert.deepEqual(run({}, "1,00", "Sem Apuração", "0"), [["1", "0"], false]);
// Sem o RDQA 3 não há consolidado
assert.deepEqual(run({}, "1,00", "1,00", ""), [[], false]);
// RDQA vazio não entra e não pode ir no lote
assert.deepEqual(run({}, "0", "", "0"), [["0"], false]);
// Percentual: último valor, nunca a média, e só é claro se não mudou
const percent = { nature: "NAO_CUMULATIVA", unitOfMeasure: "Percentual", annualTargets: { "2026": "80,00" } };
assert.deepEqual(run(percent, "70,00", "75,00", "82,50"), [["82,50"], false]);
assert.deepEqual(run(percent, "80,00", "80,00", "80,00"), [["80,00"], true]);
// Situação 0/1: vale a do fim do ano
const situation = { nature: "NAO_CUMULATIVA", annualTargets: { "2026": "1" } };
assert.deepEqual(run(situation, "0", "0", "1,00"), [["1,00"], true]);
assert.deepEqual(run({ ...situation, validationNotes: { Q1: "divergência" } }, "0", "0", "1,00"), [["1,00"], false]);
// Textos e metas não programadas
assert.deepEqual(run({}, "Sem Apuração", "Sem Apuração", "Sem apuração"), [["Sem apuração"], true]);
assert.deepEqual(run({}, "NSA", "Sem Apuração", "Sem Apuração"), [["Sem Apuração"], false]);
assert.deepEqual(run({ annualTargets: { "2026": "Não programada" } }, "0", "0", "0"), [[], false]);

console.log("test_rag: OK");
