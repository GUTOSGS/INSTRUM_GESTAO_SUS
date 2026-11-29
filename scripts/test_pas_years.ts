import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { annualTargetFor, planCycleFor, pasCycleFor, createPasYearSchema, updatePasYearSchema } from "../shared/schema";
import { annualTargetsFromRow, listPasDataYears } from "../server/seed";
import { pasYearFromPath, pasObjectivePath, currentPasYear } from "../client/src/lib/pas-years";

// Ciclo quadrienal de cada ano
assert.equal(planCycleFor(2026), "2026-2029");
assert.equal(planCycleFor(2029), "2026-2029");
assert.equal(planCycleFor(2030), "2030-2033");
assert.equal(pasCycleFor(2028), "PAS_2028");

// Meta anual: cadastro novo primeiro, colunas antigas como reserva
const legacy = { annualTargets: {}, annualTarget2026: "80%", annualTarget2027: "85%" };
assert.equal(annualTargetFor(legacy, 2026), "80%");
assert.equal(annualTargetFor(legacy, 2027), "85%");
assert.equal(annualTargetFor(legacy, 2028), "");
assert.equal(annualTargetFor({ ...legacy, annualTargets: { "2026": "90%", "2028": "95%" } }, 2026), "90%");
assert.equal(annualTargetFor({ ...legacy, annualTargets: { "2028": "95%" } }, 2028), "95%");
assert.equal(annualTargetFor({ ...legacy, annualTargets: { "2027": "  " } }, 2027), "85%");

// Linha do JSON da PAS: target2026, target2027, ... viram um mapa
assert.deepEqual(
  annualTargetsFromRow({ code: "1.1.1", target2026: "10", target2027: " 12 ", target2028: "", planTarget: "40" }),
  { "2026": "10", "2027": "12" }
);

// Anos descobertos pelos arquivos data/pas_<ano>.json
const dir = mkdtempSync(path.join(tmpdir(), "pas-years-"));
for (const name of ["pas_2027.json", "pas_2026.json", "pas_extraction_review.json", "goals_2025.json", "pas_2028.json.bak"]) {
  writeFileSync(path.join(dir, name), "[]");
}
assert.deepEqual(listPasDataYears(dir), [2026, 2027]);
assert.deepEqual(listPasDataYears(path.join(dir, "nao-existe")), []);

// Validação do cadastro
assert.equal(createPasYearSchema.safeParse({ year: 2028, copyFromYear: 2027 }).success, true);
assert.equal(createPasYearSchema.safeParse({ year: 2028 }).success, true);
assert.equal(createPasYearSchema.safeParse({ year: 28 }).success, false);
assert.equal(createPasYearSchema.safeParse({ year: 2028, documentUrl: "drive.google.com" }).success, false);
assert.equal(updatePasYearSchema.safeParse({ isCurrent: true }).success, true);
assert.equal(updatePasYearSchema.safeParse({ documentUrl: "https://drive.google.com/x" }).success, true);

// Ano na URL do app
assert.equal(pasYearFromPath("/pas-2028/objective/5"), 2028);
assert.equal(pasYearFromPath("/pas-2026/objective/5/conferencia"), 2026);
assert.equal(pasYearFromPath("/pas-2026"), 2026);
assert.equal(pasYearFromPath("/objective/5"), null);
assert.equal(pasYearFromPath("/pas-20261/objective/5"), null);
assert.equal(pasObjectivePath(2028, 7), "/pas-2028/objective/7");
assert.equal(currentPasYear(undefined), null);
assert.equal(currentPasYear([
  { year: 2026, planCycle: "2026-2029", isCurrent: false, documentUrl: "" },
  { year: 2027, planCycle: "2026-2029", isCurrent: true, documentUrl: "" },
  { year: 2028, planCycle: "2026-2029", isCurrent: false, documentUrl: "" },
]), 2027);
assert.equal(currentPasYear([{ year: 2026, planCycle: "2026-2029", isCurrent: false, documentUrl: "" }]), 2026);

console.log("PASS anos da PAS: ciclo, metas anuais, arquivos, validação e URL");
