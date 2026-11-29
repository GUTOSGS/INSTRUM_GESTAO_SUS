import assert from "node:assert/strict";
import express from "express";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { getTemplateArchiveState, selectSafeTemplateMatch } from "../server/seed";
import { createPasGoalUpdateHandler, mapArchivedGoalHistory, renderArchivedGoalHistoryTxt, renderArchivedGoalHistoryWorkbook } from "../server/routes";
import ExcelJS from "exceljs";
import type { Directive, GoalResult, GoalTemplate, Objective } from "../shared/schema";

const historicResult = { id: 1 };
const duplicateHistoricResult = { id: 2 };
const templateWithoutResult = { id: 3 };

const resultIds = new Set([historicResult.id, duplicateHistoricResult.id]);

assert.equal(
  selectSafeTemplateMatch(
    [historicResult, templateWithoutResult],
    resultIds,
    new Set([historicResult.id])
  ),
  templateWithoutResult,
  "an ambiguous historical result must stay archived while a distinct no-result template may be reused"
);

assert.equal(
  selectSafeTemplateMatch(
    [historicResult, duplicateHistoricResult],
    resultIds,
    new Set([historicResult.id, duplicateHistoricResult.id])
  ),
  undefined,
  "multiple historical results for one source identity must never be reused"
);

assert.equal(
  selectSafeTemplateMatch([historicResult], resultIds, new Set()),
  historicResult,
  "a unique historical result may be preserved"
);

assert.equal(
  selectSafeTemplateMatch(
    [{ id: 10 }, { id: 11 }],
    new Set(),
    new Set()
  )?.id,
  11,
  "duplicate result-free templates must be reused deterministically instead of creating another duplicate"
);

console.log("Seed match safeguards passed.");

type PasRow = {
  code: string;
  description: string;
  actions: string;
  indicator: string;
};
type SimulatedTemplate = PasRow & { id: number; archived: boolean };
const normalize = (value: string) => value.replace(/\s+/g, " ").trim();
const normalizeAction = (value: string) =>
  normalize(value).replace(/^\d+\s*[.\-–]\s*/, "");
const sameMonitoringRow = (template: SimulatedTemplate, row: PasRow) =>
  normalize(template.description) === normalize(row.description) &&
  normalizeAction(template.actions) === normalizeAction(row.actions) &&
  normalize(template.indicator) === normalize(row.indicator);
const pasSource = JSON.parse(
  readFileSync(new URL("../data/pas_2026.json", import.meta.url), "utf8")
) as Array<{ directiveSlug: string; objectiveCode: string; rows: PasRow[] }>;
let nextTemplateId = 1;
const simulatedBySection = new Map<string, SimulatedTemplate[]>();
const synchronizeSource = () => {
  let additions = 0;
  for (const section of pasSource) {
    const key = `${section.directiveSlug}:${section.objectiveCode}`;
    const templates = simulatedBySection.get(key) || [];
    const usedIds = new Set<number>();
    for (const row of section.rows) {
      const matches = templates.filter(
        (template) => !usedIds.has(template.id) && sameMonitoringRow(template, row)
      );
      const match = selectSafeTemplateMatch(matches, new Set(), new Set());
      if (match) {
        usedIds.add(match.id);
        Object.assign(match, row, { archived: false });
      } else {
        const created = { ...row, id: nextTemplateId++, archived: false };
        templates.push(created);
        usedIds.add(created.id);
        additions++;
      }
    }
    templates.forEach((template) => {
      if (!usedIds.has(template.id)) template.archived = true;
    });
    simulatedBySection.set(key, templates);
  }
  return additions;
};
const sourceGoalCount = pasSource.reduce(
  (total, section) => total + section.rows.length,
  0
);
assert.equal(synchronizeSource(), sourceGoalCount);
const firstCounts = Array.from(simulatedBySection, ([key, templates]) => ({
  key,
  active: templates.filter((template) => !template.archived).length,
  archived: templates.filter((template) => template.archived).length,
}));
assert.equal(
  synchronizeSource(),
  0,
  "a second unchanged PAS synchronization must not create goals in any section"
);
const secondCounts = Array.from(simulatedBySection, ([key, templates]) => ({
  key,
  active: templates.filter((template) => !template.archived).length,
  archived: templates.filter((template) => template.archived).length,
}));
assert.deepEqual(
  secondCounts,
  firstCounts,
  "active and archived goal counts must remain stable on the second synchronization"
);
console.log("PAS 2026 repeated synchronization is idempotent in every section.");

const year = 2026 as const;
const originalCode = "TEST-ARCHIVE";
const historicResultValue = "Resultado histórico preservado";
const archivedAt = new Date("2026-08-01T10:00:00.000Z");
const directive = { id: 1, cycle: "PAS_2026", name: "Diretriz teste", slug: "teste" } satisfies Directive;
const objective = { id: 2, directiveId: 1, code: "OBJ1", name: "Objetivo teste", slug: "obj", orderNum: 1 } satisfies Objective;
let template = {
  id: 3, objectiveId: 2, year, orderNum: 1, metaNo: originalCode,
  metaDescription: "Meta substituída", actions: "Ação", monitoringIndicator: "Indicador",
  baselineIndicator: "0", planTarget: "1", unitOfMeasure: "unidade", sector: null,
  baselineValue: null, baselineYear: null, baselineUnit: null, annualTargets: {}, annualTarget2026: null,
  annualTarget2027: null, archivedAt: null, archivedReason: null,
} satisfies GoalTemplate;
const result = {
  id: 4, goalTemplateId: template.id, year, period: "Q2",
  resultValue: historicResultValue, updatedByAccountId: 9,
  updatedAt: new Date("2026-06-30T12:00:00.000Z"),
} satisfies GoalResult;

const archiveState = getTemplateArchiveState(template, {
  isUsed: false, hasResult: true, isAmbiguous: true, isRetired: false, archivedAt,
});
template = { ...template, ...archiveState };
const rerunState = getTemplateArchiveState(template, {
  isUsed: false, hasResult: true, isAmbiguous: true, isRetired: false,
  archivedAt: new Date("2026-09-01T10:00:00.000Z"),
});
template = { ...template, ...rerunState };
assert.equal(template.archivedAt?.toISOString(), archivedAt.toISOString());
assert.equal(template.archivedReason, "Meta sem correspondência inequívoca na sincronização; resultado preservado para revisão.");

const history = [{ template, results: [result], objective, directive }];
const adminItem = mapArchivedGoalHistory(history)[0];
  assert.equal(adminItem.cycle, "PAS_2026");
  assert.equal(adminItem.objectiveCode, objective.code);
  assert.equal(adminItem.originalCode, originalCode);
  assert.equal(adminItem.archivedReason, template.archivedReason);
  assert.equal(adminItem.archivedAt?.toISOString(), archivedAt.toISOString());
  assert.equal(adminItem.results[0]?.resultValue, historicResultValue);

const txt = renderArchivedGoalHistoryTxt(history, year, new Date("2026-09-04T12:00:00.000Z"));
  for (const expected of [
    "PAS_2026", objective.code, originalCode, historicResultValue,
    template.archivedReason!, archivedAt.toISOString(),
  ]) assert.ok(txt.includes(expected), `TXT must preserve ${expected}`);

const workbook = renderArchivedGoalHistoryWorkbook(history);
const xlsx = await workbook.xlsx.writeBuffer();
const loadedWorkbook = new ExcelJS.Workbook();
await loadedWorkbook.xlsx.load(xlsx);
const historySheet = loadedWorkbook.getWorksheet("Histórico arquivado");
assert.ok(historySheet, "Excel history worksheet must exist");
assert.equal(historySheet.getRow(2).getCell(1).value, "PAS_2026");
assert.equal(historySheet.getRow(2).getCell(6).value, originalCode);
assert.equal(historySheet.getRow(2).getCell(13).value, template.archivedReason);
assert.equal((historySheet.getRow(2).getCell(14).value as Date).toISOString(), archivedAt.toISOString());
assert.equal(historySheet.getRow(2).getCell(16).value, historicResultValue);

let storedResult = result.resultValue;
let upsertCalls = 0;
const routeStorage = {
  async getObjectiveStatus() { return undefined; },
  async getGoalTemplatesByObjective() { return []; },
  async upsertGoalResult() { upsertCalls++; storedResult = "alterado"; return result; },
  async upsertGoalResultFields() { upsertCalls++; storedResult = "alterado"; return result; },
  async upsertObjectiveStatus() { throw new Error("must not update status"); },
  async createAuditLog() { throw new Error("must not create audit log"); },
};
const app = express();
app.use(express.json());
app.put("/api/pas/2026/objectives/:id/goals", createPasGoalUpdateHandler(year, {
  storage: routeStorage,
  requireAuth: async () => 9,
  objectiveExists: async () => true,
  canEdit: async () => true,
}));
const server = createServer(app);
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
try {
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const response = await fetch(`http://127.0.0.1:${address.port}/api/pas/2026/objectives/${objective.id}/goals`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ updates: [{ goalTemplateId: template.id, results: { Q2: "alterado" } }] }),
  });
  assert.equal(response.status, 423);
  assert.match((await response.json()).message, /arquivadas/);
  assert.equal(upsertCalls, 0);
  assert.equal(storedResult, historicResultValue);
} finally {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
console.log("Archived goal synchronization scenario passed.");