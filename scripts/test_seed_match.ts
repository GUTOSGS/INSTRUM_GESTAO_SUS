import assert from "node:assert/strict";
import { selectSafeTemplateMatch } from "../server/seed";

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

console.log("Seed match safeguards passed.");