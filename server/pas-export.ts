/**
 * Exportação da PAS com tudo o que foi preenchido: resultados, justificativas,
 * acompanhamento, links, fotos e demais anexos, em Excel ou PDF. Pode ser usada a
 * qualquer momento, sem precisar finalizar o objetivo.
 */
import type { Express, Request, Response } from "express";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import {
  GOAL_FOLLOW_UP_FIELDS, GOAL_FOLLOW_UP_FIELD_NAMES, annualTargetFor, pasCycleFor,
  type GoalResult, type GoalTemplate, type ResultPeriod,
} from "@shared/schema";
import type { AttachmentInfo } from "@shared/files";
import {
  PERIOD_LABELS, addEvidenceSheets, brDate, linkCell, linksIn, photoLoader, renderPdfAttachments, writeWithLinks, type PhotoLoader,
} from "./export-evidence";
import { listAttachments } from "./files";
import { storage } from "./storage";

const PERIODS: ResultPeriod[] = ["Q1", "Q2", "Q3", "RAG"];
const STATUS_LABELS = { DRAFT: "Em edição", FINALIZED: "Finalizado", REVIEWED: "Conferido" };

export interface PasExportSection {
  directive: string;
  objective: string;
  status: keyof typeof STATUS_LABELS;
  notes: string;
  ragStatus: keyof typeof STATUS_LABELS;
  ragNotes: string;
  goals: Array<{ template: GoalTemplate; results: GoalResult[]; attachments: AttachmentInfo[] }>;
}
export interface PasExportData {
  year: number;
  site: string;
  sections: PasExportSection[];
  /** Nome de quem gravou, por id da conta. */
  authors: Map<number, string>;
}

const hasFollowUp = (result: GoalResult) =>
  GOAL_FOLLOW_UP_FIELD_NAMES.some((name) => result[GOAL_FOLLOW_UP_FIELDS[name].column].trim() !== "");
const isFilled = (result: GoalResult) => result.resultValue.trim() !== "" || hasFollowUp(result);

function addSheet(workbook: ExcelJS.Workbook, name: string, columns: Array<[string, number]>) {
  const sheet = workbook.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = columns.map(([header, width]) => ({ header, width, style: { alignment: { vertical: "top", wrapText: true } } }));
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF004552" } };
  header.height = 32;
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  return sheet;
}

export async function buildPasWorkbook(data: PasExportData, loadPhoto: PhotoLoader) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "SEMUS Varginha";
  const results = addSheet(workbook, "Resultados", [
    ["Diretriz", 26], ["Objetivo", 30], ["Situação", 13], ["Nº", 9], ["Meta", 52], ["Indicador", 40],
    ["Meta do plano", 14], [`Meta ${data.year}`, 14], ["Unidade", 14],
    ...PERIODS.map((period): [string, number] => [PERIOD_LABELS[period], 14]), ["Observações do objetivo", 50],
    ["Situação do RAG", 13], ["Observações do RAG", 50],
  ]);
  const followUp = addSheet(workbook, "Justificativas", [
    ["Objetivo", 30], ["Nº", 9], ["Meta", 46], ["Período", 10], ["Resultado", 14],
    ...GOAL_FOLLOW_UP_FIELD_NAMES.map((name): [string, number] => [GOAL_FOLLOW_UP_FIELDS[name].label, 44]),
    ["Preenchido por", 24], ["Atualizado em", 18],
  ]);
  for (const section of data.sections) {
    for (const { template, results: goalResults } of section.goals) {
      const metaNo = template.metaNo || "";
      results.addRow([
        section.directive, section.objective, STATUS_LABELS[section.status], metaNo, template.metaDescription,
        template.monitoringIndicator, template.planTarget, annualTargetFor(template, data.year), template.unitOfMeasure,
        ...PERIODS.map((period) => goalResults.find((result) => result.period === period)?.resultValue || ""),
        section.notes, STATUS_LABELS[section.ragStatus], section.ragNotes,
      ]);
      for (const period of PERIODS) {
        const result = goalResults.find((item) => item.period === period);
        if (result && isFilled(result)) {
          const row = followUp.addRow([
            section.objective, metaNo, template.metaDescription, PERIOD_LABELS[period], result.resultValue,
            ...GOAL_FOLLOW_UP_FIELD_NAMES.map((name) => result[GOAL_FOLLOW_UP_FIELDS[name].column]),
            data.authors.get(result.updatedByAccountId ?? 0) || "", brDate(result.updatedAt),
          ]);
          // Uma célula do Excel aceita um link só; com mais de um, a aba Links traz todos.
          GOAL_FOLLOW_UP_FIELD_NAMES.forEach((name, index) => {
            const text = result[GOAL_FOLLOW_UP_FIELDS[name].column];
            const links = linksIn(text);
            if (links.length === 1) linkCell(row.getCell(6 + index), text, links[0]);
          });
        }
      }
    }
  }
  await addEvidenceSheets(workbook, (name, columns) => addSheet(workbook, name, columns), {
    goals: data.sections.flatMap((section) => section.goals.map((goal) => ({ ...goal, objective: section.objective }))),
    periods: PERIODS, site: data.site, loadPhoto,
  });
  return workbook;
}

export async function renderPasPdf(doc: PDFKit.PDFDocument, data: PasExportData, loadPhoto: PhotoLoader) {
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom;
  const space = (height: number) => { if (doc.y + height > bottom()) doc.addPage(); };
  const line = (label: string, value: string) => {
    if (!value.trim()) return;
    space(24);
    doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#333").text(`${label}: `, left + 8, doc.y, { continued: true, width: width - 8 });
    writeWithLinks(doc.font("Helvetica"), value.replace(/\r/g, "").trim(), width - 8);
  };

  doc.font("Helvetica-Bold").fontSize(15).fillColor("#004552").text(`Programação Anual de Saúde ${data.year}`, left, doc.y, { width });
  doc.font("Helvetica").fontSize(9).fillColor("#555")
    .text(`Secretaria Municipal de Saúde de Varginha. Resultados e justificativas exportados em ${brDate(new Date())}.`, { width });

  for (const [index, section] of Array.from(data.sections.entries())) {
    if (index > 0) doc.addPage(); else doc.moveDown(1);
    doc.font("Helvetica").fontSize(9).fillColor("#555").text(section.directive, left, doc.y, { width });
    doc.font("Helvetica-Bold").fontSize(13).fillColor("#004552").text(section.objective, { width });
    doc.font("Helvetica").fontSize(9).fillColor("#555").text(`Situação dos RDQAs: ${STATUS_LABELS[section.status]}. Situação do RAG: ${STATUS_LABELS[section.ragStatus]}.`, { width });
    if (section.notes.trim()) writeWithLinks(doc, `Observações: ${section.notes.trim()}`, width);
    if (section.ragNotes.trim()) writeWithLinks(doc, `Observações do RAG: ${section.ragNotes.trim()}`, width);

    for (const { template, results, attachments } of section.goals) {
      const title = `${template.metaNo ? `${template.metaNo}  ` : ""}${template.metaDescription}`;
      doc.font("Helvetica-Bold").fontSize(9.5);
      space(doc.heightOfString(title, { width }) + 50);
      doc.moveDown(0.8);
      doc.moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(0.5).strokeColor("#ccc").stroke();
      doc.moveDown(0.3);
      doc.fillColor("#111").text(title, left, doc.y, { width });
      doc.font("Helvetica").fontSize(8.5).fillColor("#555").text(
        `Meta ${data.year}: ${annualTargetFor(template, data.year) || "não informada"}   Unidade: ${template.unitOfMeasure || "não informada"}`, { width }
      );
      const filled = (period: ResultPeriod) => results.some((result) => result.period === period && result.resultValue.trim());
      const values = PERIODS.filter((period) => period !== "RAG" || filled(period)).map((period) =>
        `${PERIOD_LABELS[period]}: ${results.find((result) => result.period === period)?.resultValue.trim() || "sem resultado"}`);
      doc.font("Helvetica-Bold").fillColor("#111").text(values.join("    "), { width });
      for (const period of PERIODS) {
        const result = results.find((item) => item.period === period);
        const periodFiles = attachments.filter((file) => file.period === period);
        if ((!result || !hasFollowUp(result)) && periodFiles.length === 0) continue;
        space(periodFiles.length && !(result && hasFollowUp(result)) ? 220 : 30);
        doc.moveDown(0.3);
        doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#004552").text(PERIOD_LABELS[period], left, doc.y, { width });
        if (result) for (const name of GOAL_FOLLOW_UP_FIELD_NAMES) {
          line(GOAL_FOLLOW_UP_FIELDS[name].label, result[GOAL_FOLLOW_UP_FIELDS[name].column]);
        }
        if (periodFiles.length) {
          await renderPdfAttachments(doc, { files: periodFiles, site: data.site, loadPhoto, left: left + 8, width: width - 8 });
        }
      }
    }
  }
}

async function collect(year: number, site: string, include: (objectiveId: number) => boolean): Promise<PasExportData> {
  const [tree, templates, results, statuses, allAccounts] = await Promise.all([
    storage.getDirectivesWithObjectives(pasCycleFor(year)),
    storage.getAllGoalTemplatesForYear(year),
    storage.getAllGoalResultsForYear(year),
    storage.getAllObjectiveStatuses(year),
    storage.getAllAccounts(),
  ]);
  const included = templates.filter((template) => include(template.objectiveId));
  const attachments = await listAttachments(included.map((template) => template.id), year);
  const sections = tree.flatMap((directive) => directive.objectives
    .filter((objective) => include(objective.id))
    .map((objective): PasExportSection => {
      const status = statuses.find((item) => item.objectiveId === objective.id);
      return {
        directive: directive.name, objective: objective.name,
        status: status?.status ?? "DRAFT", notes: status?.notes ?? "",
        ragStatus: status?.ragStatus ?? "DRAFT", ragNotes: status?.ragNotes ?? "",
        goals: included.filter((template) => template.objectiveId === objective.id).map((template) => ({
          template,
          results: results.filter((result) => result.goalTemplateId === template.id),
          attachments: attachments.filter((file) => file.goalTemplateId === template.id),
        })),
      };
    }));
  const order = (section: PasExportSection) => section.goals[0]?.template.metaNo || "";
  sections.sort((a, b) => order(a).localeCompare(order(b), "pt-BR", { numeric: true }));
  return { year, site, sections, authors: new Map(allAccounts.map((item) => [item.id, item.displayName || item.username])) };
}

export function registerPasExportRoutes(app: Express, deps: {
  resolvePasYear: (req: Request, res: Response) => Promise<number | null>;
}) {
  const handle = async (req: Request, res: Response) => {
    const year = await deps.resolvePasYear(req, res);
    if (year === null) return;
    const account = req.session.accountId ? await storage.getAccountById(req.session.accountId) : undefined;
    if (!account) return res.status(401).json({ message: "Faça login para exportar." });
    // Um objetivo: qualquer usuário. A PAS inteira: administração, Secretário e consulta; os demais baixam os seus.
    const objectiveId = req.params.id === undefined ? null : Number(req.params.id);
    const own = new Set((await storage.getPermissionsByAccountId(account.id)).map((item) => item.objectiveId));
    const data = await collect(year, `${req.protocol}://${req.get("host")}`, (id) =>
      objectiveId !== null ? id === objectiveId : account.role !== "EDITOR" || own.has(id));
    if (data.sections.length === 0) return res.status(404).json({ message: "Não há objetivos para exportar." });

    const slug = objectiveId === null ? "" : `_${data.sections[0].objective.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "_").toLowerCase().slice(0, 50)}`;
    const format = String(req.params.format);
    if (format !== "xlsx" && format !== "pdf") return res.status(404).json({ message: "Formato não disponível." });
    await storage.createAuditLog({ accountId: account.id, objectiveId, year, action: "EXPORT_PAS", details: JSON.stringify({ format }) });
    res.setHeader("Content-Disposition", `attachment; filename="pas_${year}${slug}.${format}"`);
    res.setHeader("Cache-Control", "no-store");
    const loadPhoto = photoLoader(() => res.destroyed);
    if (format === "xlsx") {
      const content = await (await buildPasWorkbook(data, loadPhoto)).xlsx.writeBuffer();
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      return res.send(Buffer.from(content));
    }
    res.setHeader("Content-Type", "application/pdf");
    const doc = new PDFDocument({ size: "A4", margin: 40 });
    doc.pipe(res);
    await renderPasPdf(doc, data, loadPhoto);
    doc.end();
  };
  app.get("/api/pas-:year/objectives/:id/export/:format", handle);
  app.get("/api/pas-:year/export/:format", handle);
}
