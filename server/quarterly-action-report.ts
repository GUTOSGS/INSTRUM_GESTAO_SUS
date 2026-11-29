import ExcelJS from "exceljs";
import type { storage } from "./storage";

export type QuarterlyActionReportRows =
  Awaited<ReturnType<typeof storage.getQuarterlyActionReportRows>>;

const isFilled = (value: string | null | undefined) => Boolean(value?.trim());
const asDate = (value: Date | string | null | undefined) =>
  value ? new Date(value) : null;

function styleSheet(sheet: ExcelJS.Worksheet, widths: number[]) {
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF004552" } };
  header.height = 32;
  header.alignment = { vertical: "middle", wrapText: true };
  sheet.columns.forEach((column, index) => { column.width = widths[index] ?? 22; });
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: sheet.columnCount },
  };
  sheet.eachRow((row, number) => {
    if (number > 1) row.alignment = { vertical: "top", wrapText: true };
  });
}

const headers = [
  "Ano", "Ciclo", "Situação da linha", "ID da linha", "Diretriz",
  "Código do objetivo", "Objetivo", "Código de origem", "Nº da ação",
  "Descrição da meta", "Ação", "Indicador de monitoramento", "Linha-base",
  "Meta do plano", "Unidade", "Resultado Q1", "Atualização Q1",
  "ID resultado Q1", "Resultado Q2", "Atualização Q2", "ID resultado Q2",
  "Data do arquivamento", "Motivo do arquivamento",
  "Justificativa Q1", "Ações realizadas Q1", "Pendências Q1", "Próximas etapas Q1", "Evidências Q1",
  "Justificativa Q2", "Ações realizadas Q2", "Pendências Q2", "Próximas etapas Q2", "Evidências Q2",
];

const followUp = (result: QuarterlyActionReportRows[number]["q1"]) => [
  result?.justification || "",
  result?.actionsDone || "",
  result?.pendingIssues || "",
  result?.nextSteps || "",
  result?.evidence || "",
];

function addActionRow(
  sheet: ExcelJS.Worksheet,
  { template, objective, directive, q1, q2 }: QuarterlyActionReportRows[number]
) {
  sheet.addRow([
    template.year,
    directive.cycle,
    template.orderNum < 0 ? "ARQUIVADA / SUBSTITUÍDA" : "ATUAL",
    template.id,
    directive.name,
    objective.code,
    objective.name,
    template.metaNo || "",
    template.orderNum >= 0 ? template.orderNum + 1 : "",
    template.metaDescription,
    template.actions,
    template.monitoringIndicator,
    template.baselineIndicator,
    template.planTarget,
    template.unitOfMeasure,
    q1?.resultValue || "",
    asDate(q1?.updatedAt),
    q1?.id || "",
    q2?.resultValue || "",
    asDate(q2?.updatedAt),
    q2?.id || "",
    asDate(template.archivedAt),
    template.archivedReason || "",
    ...followUp(q1),
    ...followUp(q2),
  ]);
}

function formatYearList(years: number[]) {
  return years.length === 1 ? String(years[0]) : `${years.slice(0, -1).join(", ")} E ${years[years.length - 1]}`;
}

export function buildQuarterlyActionReportWorkbook(
  rows: QuarterlyActionReportRows,
  generatedAt = new Date()
) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "SEMUS Varginha";
  workbook.created = generatedAt;
  const summary = workbook.addWorksheet("Resumo");
  const years = Array.from(new Set(rows.map(({ template }) => template.year))).sort((a, b) => a - b);
  summary.addRow([`RELATÓRIO INTEGRAL DE AÇÕES E RESULTADOS Q1/Q2 — ${years.length ? formatYearList(years) : "sem dados"}`]);
  summary.addRow(["Gerado em", generatedAt]);
  summary.addRow(["Origem", "Registros da base consultada no momento da geração"]);
  summary.addRow(["Critério", "Todas as ações atuais; além das linhas arquivadas com resultado preenchido em Q1 ou Q2. Nenhuma ação é excluída por status de rascunho."]);
  summary.addRow(["Observação", "Linhas arquivadas podem corresponder a versões anteriores de ações atuais; não são somadas ao total de ações atuais. Códigos repetidos não são consolidados."]);
  summary.addRow([]);
  summary.addRow(["Ano", "Ações atuais", "Atuais com Q1", "Atuais com Q2", "Atuais sem Q1/Q2", "Arquivadas com Q1/Q2", "Linhas preenchidas (atuais + arquivadas)"]);

  const filledSheet = workbook.addWorksheet("Q1-Q2 preenchidos");
  const allCurrentSheet = workbook.addWorksheet("Todas ações atuais");
  filledSheet.addRow(headers);
  allCurrentSheet.addRow(headers);

  for (const year of years) {
    const yearRows = rows.filter(({ template }) => template.year === year);
    const current = yearRows.filter(({ template }) => template.orderNum >= 0);
    const archived = yearRows.filter(({ template }) => template.orderNum < 0);
    const hasEither = (row: QuarterlyActionReportRows[number]) =>
      isFilled(row.q1?.resultValue) || isFilled(row.q2?.resultValue);
    summary.addRow([
      year,
      current.length,
      current.filter((row) => isFilled(row.q1?.resultValue)).length,
      current.filter((row) => isFilled(row.q2?.resultValue)).length,
      current.filter((row) => !hasEither(row)).length,
      archived.filter(hasEither).length,
      yearRows.filter(hasEither).length,
    ]);
  }

  for (const row of rows) {
    if (row.template.orderNum >= 0) addActionRow(allCurrentSheet, row);
    if (isFilled(row.q1?.resultValue) || isFilled(row.q2?.resultValue)) {
      addActionRow(filledSheet, row);
    }
  }

  summary.getColumn(1).width = 38;
  summary.getColumn(2).width = 28;
  for (let col = 3; col <= 7; col++) summary.getColumn(col).width = 26;
  summary.getRow(7).font = { bold: true, color: { argb: "FFFFFFFF" } };
  summary.getRow(7).fill = {
    type: "pattern", pattern: "solid", fgColor: { argb: "FF004552" },
  };
  summary.getRow(2).getCell(2).numFmt = "dd/mm/yyyy hh:mm";
  const widths = [
    10, 17, 25, 13, 35, 19, 36, 19, 14, 55, 55, 45,
    25, 25, 18, 32, 22, 18, 32, 22, 18, 22, 55,
    55, 45, 45, 45, 40, 55, 45, 45, 45, 40,
  ];
  for (const sheet of [filledSheet, allCurrentSheet]) {
    styleSheet(sheet, widths);
    for (const column of [17, 20, 22]) {
      sheet.getColumn(column).numFmt = "dd/mm/yyyy hh:mm";
    }
  }
  return workbook;
}