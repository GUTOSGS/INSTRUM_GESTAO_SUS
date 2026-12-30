import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { PassThrough } from "node:stream";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import sharp from "sharp";
import { linksIn, photoLoader, reducePhoto, renderPdfAttachments, type PhotoLoader } from "../server/export-evidence";
import { objectStorage } from "../server/object-storage";
import { buildPasWorkbook, type PasExportData } from "../server/pas-export";
import type { AttachmentInfo } from "../shared/files";
import type { GoalResult, GoalTemplate } from "../shared/schema";

assert.deepEqual(linksIn("Ata: https://a.br/x?y=1, www.b.br e de novo https://a.br/x?y=1"), ["https://a.br/x?y=1", "https://www.b.br/"]);
assert.deepEqual(linksIn("javascript:alert(1) http://"), []);
assert.deepEqual(linksIn(`https://a.br/${"x".repeat(2100)}`), []);

async function main() {
  // Foto do celular em pé: reduzida, girada e sem os metadados do aparelho
  const original = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#cc2200" } })
    .withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const photo = await reducePhoto(original);
  assert.deepEqual([photo.width, photo.height], [667, 1000]);
  assert.equal((await sharp(photo.data).metadata()).exif, undefined);
  for (const format of ["png", "webp"] as const) {
    assert.equal((await sharp((await reducePhoto(await sharp(original).toFormat(format).toBuffer())).data).metadata()).format, "jpeg");
  }

  const file = (id: number, fileName: string, mimeType: string): AttachmentInfo =>
    ({ id, goalTemplateId: 1, period: "Q1", fileName, mimeType, sizeBytes: 2048, createdAt: "2026-12-30T12:00:00Z", uploadedBy: "Fulano" });
  const attachments = [file(1, "acao.jpg", "image/jpeg"), file(2, "ata.pdf", "application/pdf"), file(3, "quebrada.png", "image/png")];
  const loadPhoto: PhotoLoader = async ({ id }) => id === 1 ? photo : null;
  const data = {
    year: 2026, site: "https://site", authors: new Map(),
    sections: [{
      directive: "D", objective: "O", status: "DRAFT", notes: "", ragStatus: "DRAFT", ragNotes: "",
      goals: [{
        template: { id: 1, metaNo: "1.1.1", metaDescription: "Meta", annualTargets: {} } as unknown as GoalTemplate,
        results: [{
          period: "Q1", resultValue: "10", justification: "", actionsDone: "Ver www.b.br", pendingIssues: "", nextSteps: "",
          evidence: "https://a.br/1 e https://a.br/2",
        } as unknown as GoalResult],
        attachments,
      }],
    }],
  } as PasExportData;
  const reopened = new ExcelJS.Workbook();
  await reopened.xlsx.load(await (await buildPasWorkbook(data, loadPhoto)).xlsx.writeBuffer());
  const links = reopened.getWorksheet("Links")!;
  assert.deepEqual([2, 3, 4].map((row) => links.getCell(row, 6).hyperlink), ["https://www.b.br/", "https://a.br/1", "https://a.br/2"]);
  const sheet = reopened.getWorksheet("Anexos")!;
  assert.equal(sheet.getImages().length, 1);
  assert.deepEqual([2, 3, 4].map((row) => sheet.getCell(row, 6).hyperlink), [1, 2, 3].map((id) => `https://site/?anexo=${id}`));
  assert.match(sheet.getCell(4, 5).text, /link/);

  // PDF: a foto entra; o que não abre e os demais arquivos viram link
  const doc = new PDFDocument({ compress: false });
  const chunks: Buffer[] = [];
  const output = doc.pipe(new PassThrough());
  output.on("data", (chunk) => chunks.push(chunk));
  await renderPdfAttachments(doc, { files: attachments, site: "https://site", loadPhoto, left: 40, width: 500 });
  doc.end();
  await new Promise((resolve) => output.on("end", resolve));
  const pdf = Buffer.concat(chunks).toString("latin1");
  assert.equal(pdf.match(/\/Subtype \/Image/g)?.length, 1);
  for (const id of [1, 2, 3]) assert.ok(pdf.includes(`https://site/?anexo=${id})`), `link ${id}`);

  // Leitura do anexo guardado no bucket privado: pedido assinado; arquivo ausente vira null
  const server = createServer((req, res) => {
    const found = req.url === "/anexos/2026/a" && /^AWS4-HMAC-SHA256/.test(req.headers.authorization ?? "");
    res.writeHead(found ? 200 : 404).end(found ? original : "");
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const bucket = objectStorage({
    AWS_ENDPOINT_URL_S3: `http://localhost:${(server.address() as AddressInfo).port}`, AWS_ACCESS_KEY_ID: "a", AWS_SECRET_ACCESS_KEY: "b",
  } as unknown as NodeJS.ProcessEnv)!;
  assert.deepEqual(await bucket.read("2026/a"), original);
  assert.equal(await bucket.read("2026/b"), null);

  // Quem desistiu do download não faz o servidor buscar mais fotos
  assert.equal(await photoLoader(() => true)(attachments[0]), null);
  console.log("test_export_evidence: OK");
  process.exit(0);
}
main().catch((error) => { console.error(error); process.exit(1); });
