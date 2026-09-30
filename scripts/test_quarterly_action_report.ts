import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import {
  buildQuarterlyActionReportWorkbook,
  type QuarterlyActionReportRows,
} from "../server/quarterly-action-report";

const base = {
  objective: { code: "1.1", name: "Objetivo de teste" },
  directive: { cycle: "PAS_2026", name: "Diretriz de teste" },
};
const rows = [
  {
    ...base,
    template: {
      id: 10, year: 2026, orderNum: 0, metaNo: "01",
      metaDescription: "Meta A", actions: "Ação A",
      monitoringIndicator: "Indicador", baselineIndicator: "Base",
      planTarget: "10", unitOfMeasure: "un",
    },
    q1: { id: 101, resultValue: "Resultado Q1 atual", updatedAt: new Date("2026-04-01") },
    q2: null,
  },
  {
    ...base,
    template: {
      id: 11, year: 2026, orderNum: 1, metaNo: "02",
      metaDescription: "Meta B", actions: "Ação B",
      monitoringIndicator: "Indicador", baselineIndicator: "Base",
      planTarget: "10", unitOfMeasure: "un",
    },
    q1: null,
    q2: null,
  },
  {
    ...base,
    template: {
      id: 12, year: 2026, orderNum: -1, metaNo: "01",
      metaDescription: "Meta antiga", actions: "Ação antiga",
      monitoringIndicator: "Indicador antigo", baselineIndicator: "Base",
      planTarget: "10", unitOfMeasure: "un",
      archivedAt: new Date("2026-08-01"), archivedReason: "Versão preservada",
    },
    q1: null,
    q2: { id: 102, resultValue: "Resultado Q2 antigo", updatedAt: new Date("2026-08-02") },
  },
  {
    objective: base.objective,
    directive: { cycle: "PAS_2027", name: "Diretriz de teste" },
    template: {
      id: 13, year: 2027, orderNum: 0, metaNo: "03",
      metaDescription: "Meta C", actions: "Ação C",
      monitoringIndicator: "Indicador", baselineIndicator: "Base",
      planTarget: "10", unitOfMeasure: "un",
    },
    q1: null,
    q2: null,
  },
] as unknown as QuarterlyActionReportRows;

const buffer = await buildQuarterlyActionReportWorkbook(rows).xlsx.writeBuffer();
const reloaded = new ExcelJS.Workbook();
await reloaded.xlsx.load(buffer);
const summary = reloaded.getWorksheet("Resumo");
const filled = reloaded.getWorksheet("Q1-Q2 preenchidos");
const current = reloaded.getWorksheet("Todas ações atuais");
assert.ok(summary && filled && current);
assert.deepEqual(summary.getRow(8).values.slice(1), [2026, 2, 1, 0, 1, 1, 2]);
assert.deepEqual(summary.getRow(9).values.slice(1), [2027, 1, 0, 0, 1, 0, 0]);
assert.equal(current.rowCount, 4);
assert.equal(filled.rowCount, 3);
assert.equal(filled.getRow(2).getCell(16).value, "Resultado Q1 atual");
assert.equal(filled.getRow(3).getCell(3).value, "ARQUIVADA / SUBSTITUÍDA");
assert.equal(filled.getRow(3).getCell(19).value, "Resultado Q2 antigo");
assert.equal(filled.getRow(3).getCell(23).value, "Versão preservada");
console.log("Relatório integral Q1/Q2: planilha e contagens validadas.");