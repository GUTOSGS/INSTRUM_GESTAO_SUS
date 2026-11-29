import assert from "node:assert/strict";
import { applyGoalResultUpdates } from "../server/routes";
import { goalResultUpdateSchema, parseResultKey, followUpKey } from "../shared/schema";

// Chaves aceitas e recusadas
assert.deepEqual(parseResultKey("Q1"), { period: "Q1", field: null });
assert.deepEqual(parseResultKey("Q2.justificativa"), { period: "Q2", field: "justificativa" });
assert.deepEqual(parseResultKey("RAG.evidencias"), { period: "RAG", field: "evidencias" });
assert.equal(parseResultKey("Q4"), null);
assert.equal(parseResultKey("Q1.qualquer"), null);
assert.equal(parseResultKey("Q1.justificativa.extra"), null);
assert.equal(followUpKey("Q3", "proximasEtapas"), "Q3.proximasEtapas");

assert.equal(goalResultUpdateSchema.safeParse({
  updates: [{ goalTemplateId: 1, results: { "Q1": "10", "Q1.justificativa": "Explicação" } }],
}).success, true);
assert.equal(goalResultUpdateSchema.safeParse({
  updates: [{ goalTemplateId: 1, results: { "Q1.inexistente": "x" } }],
}).success, false);
assert.equal(goalResultUpdateSchema.safeParse({
  updates: [{ goalTemplateId: 1, results: { "Q1.justificativa": "x".repeat(2001) } }],
}).success, false, "justificativa acima de 2.000 caracteres deve ser recusada");

// Agrupamento por período: um único registro por meta e período
const calls: Array<{ kind: string; templateId: number; period: string; patch: unknown }> = [];
const fakeResult = { id: 1 } as any;
const fakeStorage = {
  async upsertGoalResult(templateId: number, _year: number, period: string, value: string) {
    calls.push({ kind: "value", templateId, period, patch: value });
    return fakeResult;
  },
  async upsertGoalResultFields(templateId: number, _year: number, period: string, patch: unknown) {
    calls.push({ kind: "fields", templateId, period, patch });
    return fakeResult;
  },
};

(async () => {
  const saved = await applyGoalResultUpdates(fakeStorage as any, [
    { goalTemplateId: 7, results: { "Q1": "5" } },
    { goalTemplateId: 8, results: { "Q2": "3", "Q2.justificativa": "Falta de insumo", "Q2.evidencias": "https://exemplo" } },
    { goalTemplateId: 9, results: { "Q3.pendencias": "Licitação em curso" } },
  ], 2026, 4);

  assert.equal(saved.length, 3);
  assert.deepEqual(calls, [
    { kind: "value", templateId: 7, period: "Q1", patch: "5" },
    { kind: "fields", templateId: 8, period: "Q2", patch: { resultValue: "3", justification: "Falta de insumo", evidence: "https://exemplo" } },
    { kind: "fields", templateId: 9, period: "Q3", patch: { pendingIssues: "Licitação em curso" } },
  ]);
  console.log("Goal follow-up fields scenario passed.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
