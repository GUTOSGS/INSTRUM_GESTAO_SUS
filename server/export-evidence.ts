/**
 * Fotos, links e arquivos das metas dentro das exportações em Excel e PDF.
 * As fotos entram reduzidas; os demais arquivos entram como link, que pede login.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type ExcelJS from "exceljs";
import { attachmentPagePath, formatFileSize, type AttachmentInfo } from "@shared/files";
import { splitLinks } from "@shared/links";
import {
  GOAL_FOLLOW_UP_FIELDS, GOAL_FOLLOW_UP_FIELD_NAMES, type GoalResult, type GoalTemplate, type ResultPeriod,
} from "@shared/schema";
import { readAttachment } from "./files";

export const PERIOD_LABELS: Record<ResultPeriod, string> = { Q1: "RDQA 1", Q2: "RDQA 2", Q3: "RDQA 3", RAG: "RAG" };
const LINK_COLOR = "#0563C1";
/** Lado maior da foto no documento, em pixels. */
const PHOTO_PX = 1000;
/** Total de fotos por documento. O site gratuito tem 512 MB de memória. */
const PHOTO_BUDGET_BYTES = 40 * 1024 * 1024;
const PHOTO_CACHE = path.join(tmpdir(), "semus-fotos");
/** O Excel recusa endereços maiores que isto. */
const MAX_URL = 2000;

export interface Photo { data: Buffer; width: number; height: number }
export type PhotoLoader = (file: AttachmentInfo) => Promise<Photo | null>;
export interface GoalEvidence {
  objective: string;
  template: GoalTemplate;
  results: GoalResult[];
  attachments: AttachmentInfo[];
}

export const isPhoto = (file: AttachmentInfo) => file.mimeType.startsWith("image/");
export const attachmentUrl = (site: string, file: AttachmentInfo) => `${site}${attachmentPagePath(file.id)}`;
export const brDate = (value: Date | string | null | undefined) =>
  value ? new Date(value).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "";

/** JPEG na posição certa, menor e sem os dados do aparelho (localização, data). */
export async function reducePhoto(content: Buffer): Promise<Photo> {
  // Carregado só aqui: se faltar no servidor, o app abre e as fotos saem como link.
  const { default: sharp } = await import("sharp");
  sharp.cache(false);
  sharp.concurrency(1);
  const { data, info } = await sharp(content)
    .rotate()
    .resize({ width: PHOTO_PX, height: PHOTO_PX, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 75 })
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** Uma foto por vez, mesmo com duas exportações juntas. */
let photoQueue: Promise<unknown> = Promise.resolve();

/** A foto reduzida fica no disco temporário: a próxima exportação não baixa de novo. */
async function cachedPhoto(file: AttachmentInfo): Promise<Photo | null> {
  const cacheFile = path.join(PHOTO_CACHE, `${file.id}-${Date.parse(file.createdAt)}.jpg`);
  const cached = await readFile(cacheFile).catch(() => null);
  const content = cached ?? await readAttachment(file.id);
  if (!content) return null;
  const photo = await reducePhoto(content);
  if (!cached) {
    await mkdir(PHOTO_CACHE, { recursive: true }).then(() => writeFile(cacheFile, photo.data)).catch(() => {});
  }
  return photo;
}

/** Um por exportação. Devolve null quando a foto não abre ou o limite do documento acabou. */
export function photoLoader(isCancelled: () => boolean): PhotoLoader {
  let used = 0;
  return (file) => {
    const run = photoQueue.then(async () => {
      if (isCancelled() || used >= PHOTO_BUDGET_BYTES) return null;
      try {
        const photo = await cachedPhoto(file);
        used += photo?.data.length ?? 0;
        return photo;
      } catch (error) {
        console.error(`Foto do anexo ${file.id} fora da exportação:`, (error as Error).message);
        return null;
      }
    });
    photoQueue = run;
    return run;
  };
}

/** Links válidos de um texto, sem repetir. */
export function linksIn(text: string): string[] {
  const links = splitLinks(text).flatMap(({ href }) => {
    if (!href) return [];
    try {
      const url = new URL(href).href;
      return url.length <= MAX_URL ? [url] : [];
    } catch {
      return [];
    }
  });
  return Array.from(new Set(links));
}

/** Links de todos os campos de texto de um resultado, com o nome do campo. */
export function resultLinks(result: GoalResult) {
  return GOAL_FOLLOW_UP_FIELD_NAMES.flatMap((name) => {
    const { column, label } = GOAL_FOLLOW_UP_FIELDS[name];
    return linksIn(result[column]).map((url) => ({ label, url }));
  });
}

export function linkCell(cell: ExcelJS.Cell, text: string, hyperlink: string) {
  cell.value = { text, hyperlink };
  cell.font = { color: { argb: "FF0563C1" }, underline: true };
}

type AddSheet = (name: string, columns: Array<[string, number]>) => ExcelJS.Worksheet;
const EMU = 9525;
const PHOTO_CELL = { width: 240, height: 180 };

/** Abas "Links" (um por linha, clicável) e "Anexos" (com a foto na própria linha). */
export async function addEvidenceSheets(workbook: ExcelJS.Workbook, addSheet: AddSheet, options: {
  goals: GoalEvidence[]; periods: ResultPeriod[]; site: string; loadPhoto: PhotoLoader;
}) {
  const links = addSheet("Links", [["Objetivo", 30], ["Nº", 9], ["Meta", 46], ["Período", 10], ["Campo", 20], ["Link", 80]]);
  const files = addSheet("Anexos", [
    ["Objetivo", 30], ["Nº", 9], ["Meta", 46], ["Período", 10], ["Foto", 36], ["Arquivo (abre com login)", 46], ["Tamanho", 12],
    ["Enviado por", 24], ["Enviado em", 18],
  ]);
  for (const { objective, template, results, attachments } of options.goals) {
    for (const period of options.periods) {
      const goalCells = [objective, template.metaNo || "", template.metaDescription, PERIOD_LABELS[period]];
      const result = results.find((item) => item.period === period);
      if (result) for (const { label, url } of resultLinks(result)) {
        linkCell(links.addRow([...goalCells, label]).getCell(6), url, url);
      }
      for (const file of attachments.filter((item) => item.period === period)) {
        const url = attachmentUrl(options.site, file);
        const row = files.addRow([...goalCells, "", "", formatFileSize(file.sizeBytes), file.uploadedBy, brDate(file.createdAt)]);
        linkCell(row.getCell(6), file.fileName, url);
        if (!isPhoto(file)) continue;
        const photo = await options.loadPhoto(file);
        if (!photo) {
          row.getCell(5).value = "Abra a foto pelo link ao lado";
          continue;
        }
        const scale = Math.min(PHOTO_CELL.width / photo.width, PHOTO_CELL.height / photo.height, 1);
        const corner = (x: number, y: number) => ({
          nativeCol: 4, nativeColOff: Math.round(x * EMU), nativeRow: row.number - 1, nativeRowOff: Math.round(y * EMU),
        });
        row.height = (photo.height * scale + 10) * 0.75;
        // Presa aos dois cantos da célula: a foto some junto com a linha quando se usa o filtro.
        files.addImage(workbook.addImage({ buffer: photo.data as unknown as ExcelJS.Buffer, extension: "jpeg" }), {
          tl: corner(5, 5), br: corner(5 + photo.width * scale, 5 + photo.height * scale), editAs: "twoCell",
          hyperlinks: { hyperlink: url, tooltip: file.fileName },
        } as unknown as ExcelJS.ImageRange);
      }
    }
  }
}

/** Escreve um texto com os links clicáveis, a partir da posição atual. */
export function writeWithLinks(doc: PDFKit.PDFDocument, text: string, width: number) {
  const parts = splitLinks(text);
  parts.forEach((part, index) => {
    const url = part.href ? linksIn(part.href)[0] : undefined;
    doc.fillColor(url ? LINK_COLOR : "#333")
      .text(part.text, { width, link: url ?? null, underline: Boolean(url), continued: index < parts.length - 1 });
  });
}

/** Fotos em duas colunas (três na folha deitada) e, depois, a lista dos demais arquivos com link. */
export async function renderPdfAttachments(doc: PDFKit.PDFDocument, options: {
  files: AttachmentInfo[]; site: string; loadPhoto: PhotoLoader; left: number; width: number;
}) {
  const { files, site, left, width } = options;
  const gap = 12;
  const columns = width > 600 ? 3 : 2;
  const columnWidth = (width - gap * (columns - 1)) / columns;
  const maxHeight = 180;
  const listed = files.filter((file) => !isPhoto(file));
  let row: Array<{ file: AttachmentInfo; photo: Photo }> = [];
  const flush = () => {
    if (row.length === 0) return;
    const sized = row.map(({ file, photo }) => {
      const scale = Math.min(columnWidth / photo.width, maxHeight / photo.height, 1);
      return { file, photo, width: photo.width * scale, height: photo.height * scale };
    });
    const height = Math.max(...sized.map((item) => item.height));
    if (doc.y + height + 24 > doc.page.height - doc.page.margins.bottom) doc.addPage();
    const top = doc.y + 4;
    sized.forEach((item, index) => {
      const x = left + index * (columnWidth + gap);
      const url = attachmentUrl(site, item.file);
      doc.image(item.photo.data, x, top, { width: item.width, height: item.height, link: url });
      doc.font("Helvetica").fontSize(7.5).fillColor(LINK_COLOR)
        .text(item.file.fileName, x, top + height + 3, { width: columnWidth, height: 9, ellipsis: true, lineBreak: true, link: url });
    });
    doc.x = left;
    doc.y = top + height + 16;
    row = [];
  };
  for (const file of files.filter(isPhoto)) {
    const photo = await options.loadPhoto(file);
    if (!photo) { listed.push(file); continue; }
    row.push({ file, photo });
    if (row.length === columns) flush();
  }
  flush();
  if (listed.length === 0) return;
  if (doc.y + 24 > doc.page.height - doc.page.margins.bottom) doc.addPage();
  doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#333").text("Arquivos (o link pede login):", left, doc.y, { width });
  for (const file of listed) {
    doc.font("Helvetica").fontSize(8.5).fillColor(LINK_COLOR)
      .text(file.fileName, left, doc.y, { width, link: attachmentUrl(site, file), underline: true, continued: true })
      .fillColor("#555").text(` (${formatFileSize(file.sizeBytes)})`, { link: null, underline: false });
  }
}

/** Links, fotos e arquivos por meta, para o PDF em que o objetivo é só uma tabela. */
export async function renderGoalEvidence(doc: PDFKit.PDFDocument, options: {
  goals: GoalEvidence[]; periods: ResultPeriod[]; site: string; loadPhoto: PhotoLoader;
}) {
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const space = (height: number) => { if (doc.y + height > doc.page.height - doc.page.margins.bottom) doc.addPage(); };
  let started = false;
  for (const { template, results, attachments } of options.goals) {
    for (const period of options.periods) {
      const result = results.find((item) => item.period === period);
      const links = result ? resultLinks(result) : [];
      const files = attachments.filter((item) => item.period === period);
      if (links.length === 0 && files.length === 0) continue;
      if (!started) {
        space(80);
        doc.moveDown(1);
        doc.font("Helvetica-Bold").fontSize(11).fillColor("#004552").text("Links, fotos e arquivos", left, doc.y, { width });
        started = true;
      }
      const title = `${template.metaNo || ""} ${template.metaDescription}`.trim();
      doc.font("Helvetica-Bold").fontSize(9);
      // O título não fica sozinho no pé da página, separado das fotos.
      space(doc.heightOfString(title, { width }) + (files.some(isPhoto) ? 230 : 40));
      doc.moveDown(0.5);
      doc.fillColor("#111").text(title, left, doc.y, { width });
      doc.fontSize(8.5).fillColor("#004552").text(PERIOD_LABELS[period], left, doc.y, { width });
      for (const { url } of links) writeWithLinks(doc.font("Helvetica").fontSize(8.5), url, width);
      if (files.length) await renderPdfAttachments(doc, { files, site: options.site, loadPhoto: options.loadPhoto, left, width });
    }
  }
  doc.fillColor("#000").strokeColor("#000");
}
