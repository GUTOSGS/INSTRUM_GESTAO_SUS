/**
 * Arquivos enviados pelo app: documentos e fotos das metas e documentos
 * oficiais (PMS e PAS). Por padrão o conteúdo fica no próprio banco, que é
 * permanente e gratuito; o disco do Render gratuito é apagado a cada reinício.
 * Com um disco permanente contratado, basta definir FILES_DIR: os arquivos
 * novos passam a ir para lá e os antigos continuam abrindo pelo banco.
 * Com um armazenamento S3 configurado, os anexos das metas vão direto do
 * navegador para ele, em três passos: iniciar, enviar e concluir.
 */
import express, { type Express, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, asc, eq, inArray, like, lt, sql } from "drizzle-orm";
import {
  accounts, documentLinks, goalAttachments, goalTemplates, pasYears, storedFiles,
  type Account, type ResultPeriod,
  periodStatus,
} from "@shared/schema";
import {
  ATTACHMENT_PERIODS, FILE_TYPES, MAX_FILES_PER_PERIOD, MAX_FILE_BYTES, MAX_FILE_MB, attachmentPagePath, fileExtension,
  type AttachmentInfo, type AttachmentLimits,
} from "@shared/files";
import { db } from "./db";
import { objectStorage } from "./object-storage";
import { storage } from "./storage";

/** Espaço máximo dos arquivos no banco (o plano gratuito do Neon tem 1 GB). */
const DB_LIMIT_MB = Number(process.env.FILES_DB_LIMIT_MB) || 600;
/** Espaço máximo no armazenamento S3 (o plano gratuito do Neon tem 5 GB). */
const S3_LIMIT_MB = Number(process.env.FILES_S3_LIMIT_MB) || 4800;
/** Um envio iniciado e não concluído nesse prazo é descartado. */
const PENDING_MS = 60 * 60 * 1000;

export class FileError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

/** Confere se o início do arquivo combina com a extensão informada. */
export function contentMatchesExtension(content: Buffer, extension: string): boolean {
  const starts = (...bytes: number[]) => bytes.every((byte, index) => content[index] === byte);
  switch (extension) {
    case "pdf": return content.subarray(0, 1024).includes("%PDF-");
    case "jpg": case "jpeg": return starts(0xff, 0xd8, 0xff);
    case "png": return starts(0x89, 0x50, 0x4e, 0x47);
    case "webp": return content.toString("latin1", 0, 4) === "RIFF" && content.toString("latin1", 8, 12) === "WEBP";
    case "docx": case "xlsx": case "pptx": case "odt": case "ods": return starts(0x50, 0x4b);
    case "doc": case "xls": case "ppt": return starts(0xd0, 0xcf, 0x11, 0xe0);
    default: return !content.includes(0); // csv, txt
  }
}

/** Valida nome e tamanho; devolve o nome limpo e o tipo que será servido. */
export function checkFileInfo(rawName: unknown, sizeBytes: number, maxMb = MAX_FILE_MB) {
  const name = (typeof rawName === "string" ? rawName : "")
    .normalize("NFC").replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, "_").trim();
  const extension = fileExtension(name);
  if (!name || !FILE_TYPES[extension]) {
    throw new FileError("Tipo de arquivo não aceito. Envie PDF, foto (JPG, PNG, WEBP), Word, Excel, PowerPoint, CSV ou TXT.");
  }
  if (!Number.isInteger(sizeBytes) || sizeBytes <= 0) throw new FileError("O arquivo está vazio.");
  if (sizeBytes > maxMb * 1024 * 1024) throw new FileError(`O arquivo passa de ${maxMb} MB.`, 413);
  const stem = name.slice(0, -(extension.length + 1)).slice(0, 150);
  return { fileName: `${stem}.${extension}`, mimeType: FILE_TYPES[extension] };
}

function checkContent(fileName: string, start: Buffer) {
  if (!contentMatchesExtension(start, fileExtension(fileName))) {
    throw new FileError("O conteúdo do arquivo não corresponde à extensão. Salve o arquivo de novo e tente outra vez.");
  }
}

/** Valida o arquivo inteiro, inclusive o conteúdo. */
export function checkFile(rawName: unknown, content: Buffer) {
  const info = checkFileInfo(rawName, content.length);
  checkContent(info.fileName, content);
  return info;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Fila de envios ao banco: um por vez, para dois envios juntos não passarem do limite. */
let uploadQueue: Promise<unknown> = Promise.resolve();
function inUploadQueue<T>(task: () => Promise<T>): Promise<T> {
  const run = uploadQueue.then(task);
  uploadQueue = run.catch(() => {});
  return run;
}

/** Grava o arquivo e, na mesma transação, o vínculo dele (meta ou documento oficial). */
async function saveFile<T>(
  input: { fileName: string; mimeType: string; content: Buffer; accountId: number; isPublic?: boolean },
  link: (tx: Tx, fileId: number) => Promise<T>
): Promise<T> {
  const { content, accountId, isPublic, ...info } = input;
  const base = { ...info, sizeBytes: content.length, isPublic: isPublic ? 1 : 0, uploadedByAccountId: accountId };
  const dir = process.env.FILES_DIR;
  if (dir) {
    const diskName = randomUUID();
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, diskName), content);
    try {
      return await inUploadQueue(() => db.transaction(async (tx) => {
        const [file] = await tx.insert(storedFiles).values({ ...base, storage: "DISK", diskName }).returning({ id: storedFiles.id });
        return link(tx, file.id);
      }));
    } catch (error) {
      await unlink(path.join(dir, diskName)).catch(() => {});
      throw error;
    }
  }
  return inUploadQueue(async () => {
    const [{ used }] = await db.select({ used: sql<number>`coalesce(sum(${storedFiles.sizeBytes}), 0)::float8` })
      .from(storedFiles).where(eq(storedFiles.storage, "DB"));
    if (used + content.length > DB_LIMIT_MB * 1024 * 1024) {
      throw new FileError("O espaço para anexos acabou. Avise o administrador do sistema.", 507);
    }
    return db.transaction(async (tx) => {
      const [file] = await tx.insert(storedFiles).values({ ...base, storage: "DB", content }).returning({ id: storedFiles.id });
      return link(tx, file.id);
    });
  });
}

async function removeStoredFile(fileId: number) {
  const [file] = await db.delete(storedFiles).where(eq(storedFiles.id, fileId))
    .returning({ diskName: storedFiles.diskName, storage: storedFiles.storage });
  if (!file?.diskName) return;
  if (file.storage.startsWith("S3")) {
    // O registro já saiu: se a remoção falhar, sobra um arquivo sem uso, que não aparece para ninguém.
    await objectStorage()?.remove(file.diskName).catch((error) => console.error("Anexo não removido do armazenamento:", error));
  } else if (process.env.FILES_DIR) {
    await unlink(path.join(process.env.FILES_DIR, file.diskName)).catch(() => {});
  }
}

/** Conteúdo guardado no banco ou no disco. */
async function localContent(file: typeof storedFiles.$inferSelect) {
  if (file.storage !== "DISK") return file.content;
  return readFile(path.join(process.env.FILES_DIR || "", file.diskName || "")).catch(() => null);
}

/** Conteúdo de um anexo, de onde quer que esteja guardado; null se não for encontrado. */
export async function readAttachment(attachmentId: number): Promise<Buffer | null> {
  const [row] = await db.select({ file: storedFiles }).from(goalAttachments)
    .innerJoin(storedFiles, eq(storedFiles.id, goalAttachments.fileId))
    .where(eq(goalAttachments.id, attachmentId));
  if (!row) return null;
  if (row.file.storage !== "S3") return localContent(row.file);
  return (row.file.diskName && await objectStorage()?.read(row.file.diskName)) || null;
}

async function sendStoredFile(res: Response, fileId: number, isPublic: boolean) {
  const [file] = await db.select().from(storedFiles).where(eq(storedFiles.id, fileId));
  if (!file) return res.status(404).json({ message: "Arquivo não encontrado." });
  const inline = file.mimeType === "application/pdf" || file.mimeType.startsWith("image/");
  const ascii = file.fileName.normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "");
  const encoded = encodeURIComponent(file.fileName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const disposition = `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
  if (file.storage === "S3") {
    const store = objectStorage();
    if (!store || !file.diskName) return res.status(503).json({ message: "O armazenamento de anexos não está configurado." });
    res.setHeader("Cache-Control", "no-store");
    return res.redirect(302, await store.downloadUrl(file.diskName, file.mimeType, disposition));
  }
  const content = await localContent(file);
  if (!content) return res.status(404).json({ message: "O conteúdo do arquivo não foi encontrado." });
  res.setHeader("Content-Type", file.mimeType);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", isPublic ? "public, max-age=86400" : "private, max-age=3600");
  res.setHeader("Content-Disposition", disposition);
  return res.send(content);
}

/** Anexos das metas informadas, sem o conteúdo. */
export async function listAttachments(goalTemplateIds: number[], year: number): Promise<AttachmentInfo[]> {
  if (goalTemplateIds.length === 0) return [];
  const rows = await db.select({
    id: goalAttachments.id,
    goalTemplateId: goalAttachments.goalTemplateId,
    period: goalAttachments.period,
    fileName: storedFiles.fileName,
    mimeType: storedFiles.mimeType,
    sizeBytes: storedFiles.sizeBytes,
    createdAt: storedFiles.createdAt,
    username: accounts.username,
    displayName: accounts.displayName,
  })
    .from(goalAttachments)
    .innerJoin(storedFiles, eq(storedFiles.id, goalAttachments.fileId))
    .leftJoin(accounts, eq(accounts.id, storedFiles.uploadedByAccountId))
    .where(and(inArray(goalAttachments.goalTemplateId, goalTemplateIds), eq(goalAttachments.year, year)))
    .orderBy(asc(goalAttachments.id));
  return rows.map(({ username, displayName, createdAt, ...row }) => ({
    ...row, createdAt: createdAt.toISOString(), uploadedBy: displayName || username || "",
  }));
}

const rawBody = express.raw({ type: () => true, limit: MAX_FILE_BYTES });

/** Lê o corpo só depois de conferir a permissão, com a mensagem de limite em português. */
function readBody(req: Request, res: Response): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    rawBody(req, res, (error?: any) => {
      if (error?.type === "entity.too.large") return reject(new FileError(`O arquivo passa de ${MAX_FILE_MB} MB.`, 413));
      if (error) return reject(error);
      resolve(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
    });
  });
}

function replyFileError(res: Response, error: unknown) {
  if (error instanceof FileError) return res.status(error.status).json({ message: error.message });
  throw error;
}

export function registerFileRoutes(app: Express, deps: {
  requireAdminAccount: (req: Request, res: Response) => Promise<Account | null>;
  resolvePasYear: (req: Request, res: Response) => Promise<number | null>;
  objectiveExists: (year: number, objectiveId: number) => Promise<boolean>;
  canEdit: (accountId: number, objectiveId: number) => Promise<boolean>;
}) {
  objectStorage()?.ensureCors().catch((error) => console.error("Armazenamento de anexos:", error.message));

  const requireLogin = (req: Request, res: Response) => {
    if (req.session.accountId) return req.session.accountId;
    res.status(401).json({ message: "Faça login para ver os anexos." });
    return null;
  };
  /** Mesma regra dos resultados: quem edita o objetivo, enquanto o período não está finalizado. */
  const checkEditable = async (accountId: number, objectiveId: number, year: number, period: ResultPeriod) => {
    if (!await deps.canEdit(accountId, objectiveId)) throw new FileError("Sem permissão para editar este objetivo.", 403);
    const status = await storage.getObjectiveStatus(objectiveId, year);
    if (periodStatus(status, period) !== "DRAFT") {
      throw new FileError("Objetivo finalizado/conferido. Desfaça a finalização para editar.", 423);
    }
  };

  app.get("/api/pas-:year/objectives/:id/attachments", async (req, res) => {
    const year = await deps.resolvePasYear(req, res);
    if (year === null || !requireLogin(req, res)) return;
    const templates = await storage.getGoalTemplatesByObjective(Number(req.params.id), year);
    return res.json(await listAttachments(templates.map((template) => template.id), year));
  });

  /** Confere ano, objetivo, meta, período e permissão. Responde o erro e devolve null se algo falhar. */
  const uploadTarget = async (req: Request, res: Response) => {
    const year = await deps.resolvePasYear(req, res);
    if (year === null) return null;
    const accountId = requireLogin(req, res);
    if (!accountId) return null;
    const objectiveId = Number(req.params.id);
    const goalTemplateId = Number(req.query.goalTemplateId);
    const period = String(req.query.period) as ResultPeriod;
    if (!await deps.objectiveExists(year, objectiveId)) throw new FileError("Objetivo não encontrado.", 404);
    if (!ATTACHMENT_PERIODS.includes(period)) throw new FileError("Período inválido.");
    await checkEditable(accountId, objectiveId, year, period);
    const templates = await storage.getGoalTemplatesByObjective(objectiveId, year);
    if (!templates.some((template) => template.id === goalTemplateId)) throw new FileError("Meta não encontrada neste objetivo.", 404);
    return { year, accountId, objectiveId, goalTemplateId, period };
  };
  type Target = NonNullable<Awaited<ReturnType<typeof uploadTarget>>>;

  const checkFileCount = async (executor: Pick<Tx, "select">, { goalTemplateId, year, period }: Target) => {
    const [{ count }] = await executor.select({ count: sql<number>`count(*)::int` }).from(goalAttachments).where(and(
      eq(goalAttachments.goalTemplateId, goalTemplateId), eq(goalAttachments.year, year), eq(goalAttachments.period, period)));
    if (count >= MAX_FILES_PER_PERIOD) {
      throw new FileError(`Esta meta já tem ${MAX_FILES_PER_PERIOD} anexos neste período. Exclua um para enviar outro.`, 409);
    }
  };
  /** Vincula o arquivo à meta. Chamar dentro da fila de envios, para o limite de anexos valer. */
  const linkToGoal = async (tx: Tx, target: Target, fileId: number) => {
    await checkFileCount(tx, target);
    const { goalTemplateId, year, period } = target;
    const [row] = await tx.insert(goalAttachments).values({ goalTemplateId, year, period, fileId }).returning();
    return row.id;
  };
  const auditUpload = ({ accountId, objectiveId, period, year, goalTemplateId }: Target, attachmentId: number, fileName: string, sizeBytes: number) =>
    storage.createAuditLog({
      accountId, objectiveId, period, year, action: "ADD_ATTACHMENT",
      details: JSON.stringify({ attachmentId, goalTemplateId, fileName, sizeBytes }),
    });

  app.get("/api/anexos-limites", (_req, res) => {
    const direct = objectStorage() !== null;
    const limits: AttachmentLimits = { direct, maxFileMb: MAX_FILE_MB };
    return res.json(limits);
  });

  // Envio simples: o arquivo passa pelo site e fica no banco (ou no disco).
  app.post("/api/pas-:year/objectives/:id/attachments", async (req, res) => {
    try {
      const target = await uploadTarget(req, res);
      if (!target) return;
      await checkFileCount(db, target);
      const content = await readBody(req, res);
      const info = checkFile(req.query.fileName, content);
      const attachmentId = await saveFile(
        { ...info, content, accountId: target.accountId }, (tx, fileId) => linkToGoal(tx, target, fileId));
      await auditUpload(target, attachmentId, info.fileName, content.length);
      return res.status(201).json({ id: attachmentId });
    } catch (error) {
      return replyFileError(res, error);
    }
  });

  // Envio direto, passo 1: reserva o espaço e devolve o link para o navegador enviar.
  app.post("/api/pas-:year/objectives/:id/attachments/iniciar", async (req, res) => {
    try {
      const target = await uploadTarget(req, res);
      if (!target) return;
      const store = objectStorage();
      if (!store) throw new FileError("O armazenamento de anexos não está configurado.", 503);
      const sizeBytes = Number(req.query.sizeBytes);
      const info = checkFileInfo(req.query.fileName, sizeBytes);
      await checkFileCount(db, target);
      const expired = await db.select({ id: storedFiles.id }).from(storedFiles).where(and(
        eq(storedFiles.storage, "S3_PENDING"), lt(storedFiles.createdAt, new Date(Date.now() - PENDING_MS))));
      for (const { id } of expired) await removeStoredFile(id);
      const key = `${target.year}/${randomUUID()}`;
      const fileId = await inUploadQueue(async () => {
        const [{ used }] = await db.select({ used: sql<number>`coalesce(sum(${storedFiles.sizeBytes}), 0)::float8` })
          .from(storedFiles).where(like(storedFiles.storage, "S3%"));
        if (used + sizeBytes > S3_LIMIT_MB * 1024 * 1024) {
          throw new FileError("O espaço para anexos acabou. Avise o administrador do sistema.", 507);
        }
        const [file] = await db.insert(storedFiles).values({
          ...info, sizeBytes, storage: "S3_PENDING", diskName: key, uploadedByAccountId: target.accountId, createdAt: new Date(),
        }).returning({ id: storedFiles.id });
        return file.id;
      });
      // Pelo cabeçalho, e não no JSON: o link vale como senha e não deve ir para registros.
      res.setHeader("X-Upload-Url", await store.uploadUrl(key));
      res.setHeader("Cache-Control", "no-store");
      return res.status(201).json({ fileId });
    } catch (error) {
      return replyFileError(res, error);
    }
  });

  // Passo 2: confere o que chegou e vincula à meta. O que não confere é apagado.
  app.post("/api/pas-:year/objectives/:id/attachments/concluir", async (req, res) => {
    try {
      const target = await uploadTarget(req, res);
      if (!target) return;
      const store = objectStorage();
      const fileId = Number(req.query.fileId);
      const [file] = Number.isInteger(fileId) ? await db.select().from(storedFiles).where(and(
        eq(storedFiles.id, fileId), eq(storedFiles.storage, "S3_PENDING"),
        eq(storedFiles.uploadedByAccountId, target.accountId))) : [];
      if (!store || !file?.diskName) throw new FileError("Envio não encontrado. Tente de novo.", 404);
      const received = await store.inspect(file.diskName);
      if (!received) throw new FileError("O arquivo não chegou ao armazenamento. Tente de novo.");
      let attachmentId: number;
      try {
        if (received.size !== file.sizeBytes) throw new FileError("O arquivo chegou incompleto. Tente de novo.");
        checkContent(file.fileName, received.head);
        attachmentId = await inUploadQueue(() => db.transaction(async (tx) => {
          const [confirmed] = await tx.update(storedFiles).set({ storage: "S3" })
            .where(and(eq(storedFiles.id, fileId), eq(storedFiles.storage, "S3_PENDING"))).returning({ id: storedFiles.id });
          if (!confirmed) throw new FileError("Envio já concluído.", 409);
          return linkToGoal(tx, target, fileId);
        }));
      } catch (error) {
        // Só apaga se ainda estiver pendente: um pedido repetido não derruba o anexo já salvo.
        const [pending] = await db.select({ id: storedFiles.id }).from(storedFiles)
          .where(and(eq(storedFiles.id, fileId), eq(storedFiles.storage, "S3_PENDING")));
        if (error instanceof FileError && pending) await removeStoredFile(fileId);
        throw error;
      }
      await auditUpload(target, attachmentId, file.fileName, file.sizeBytes);
      return res.status(201).json({ id: attachmentId });
    } catch (error) {
      return replyFileError(res, error);
    }
  });

  app.get("/api/anexos/:id", async (req, res) => {
    // Link aberto no navegador sem login: vai para a tela de entrada e, depois, para o arquivo.
    if (!req.session.accountId && /^\d+$/.test(req.params.id) && req.get("accept")?.includes("text/html")) {
      return res.redirect(302, attachmentPagePath(Number(req.params.id)));
    }
    if (!requireLogin(req, res)) return;
    const id = Number(req.params.id);
    const [attachment] = Number.isInteger(id)
      ? await db.select().from(goalAttachments).where(eq(goalAttachments.id, id)) : [];
    if (!attachment) return res.status(404).json({ message: "Anexo não encontrado." });
    return sendStoredFile(res, attachment.fileId, false);
  });

  app.delete("/api/anexos/:id", async (req, res) => {
    const accountId = requireLogin(req, res);
    if (!accountId) return;
    const id = Number(req.params.id);
    const [found] = Number.isInteger(id)
      ? await db.select({ attachment: goalAttachments, objectiveId: goalTemplates.objectiveId, fileName: storedFiles.fileName })
        .from(goalAttachments)
        .innerJoin(goalTemplates, eq(goalTemplates.id, goalAttachments.goalTemplateId))
        .innerJoin(storedFiles, eq(storedFiles.id, goalAttachments.fileId))
        .where(eq(goalAttachments.id, id)) : [];
    if (!found) return res.status(404).json({ message: "Anexo não encontrado." });
    const { attachment, objectiveId, fileName } = found;
    try {
      await checkEditable(accountId, objectiveId, attachment.year, attachment.period);
    } catch (error) {
      return replyFileError(res, error);
    }
    await db.delete(goalAttachments).where(eq(goalAttachments.id, id));
    await removeStoredFile(attachment.fileId);
    await storage.createAuditLog({
      accountId, objectiveId, period: attachment.period, year: attachment.year, action: "DELETE_ATTACHMENT",
      details: JSON.stringify({ attachmentId: id, goalTemplateId: attachment.goalTemplateId, fileName }),
    });
    return res.json({ ok: true });
  });

  // Documentos oficiais guardados no app: abrem sem login.
  app.get("/api/documentos-oficiais/:id", async (req, res) => {
    const id = Number(req.params.id);
    const [file] = Number.isInteger(id)
      ? await db.select({ id: storedFiles.id }).from(storedFiles)
        .where(and(eq(storedFiles.id, id), eq(storedFiles.isPublic, 1))) : [];
    if (!file) return res.status(404).json({ message: "Documento não encontrado." });
    return sendStoredFile(res, id, true);
  });

  /** ?tipo=pms ou ?tipo=pas&ano=2027. Substitui o documento atual. */
  app.post("/api/admin/documentos-oficiais", async (req, res) => {
    const account = await deps.requireAdminAccount(req, res);
    if (!account) return;
    const isPms = req.query.tipo === "pms";
    const year = Number(req.query.ano);
    try {
      if (!isPms && (req.query.tipo !== "pas" || !Number.isInteger(year) || !await storage.getPasYear(year))) {
        throw new FileError("PAS não cadastrada.", 404);
      }
      const content = await readBody(req, res);
      const info = checkFile(req.query.fileName, content);
      if (info.mimeType !== "application/pdf") throw new FileError("O documento oficial deve ser um PDF.");
      const previousUrl = isPms
        ? (await storage.getDocumentLinks()).pmsUrl
        : (await storage.getPasYear(year))?.documentUrl;
      const url = await saveFile({ ...info, content, accountId: account.id, isPublic: true }, async (tx, fileId) => {
        const newUrl = `/api/documentos-oficiais/${fileId}`;
        if (!isPms) {
          await tx.update(pasYears).set({ documentUrl: newUrl }).where(eq(pasYears.year, year));
        } else {
          const [links] = await tx.select().from(documentLinks).limit(1);
          if (links) await tx.update(documentLinks).set({ pmsUrl: newUrl, updatedAt: new Date() }).where(eq(documentLinks.id, links.id));
          else await tx.insert(documentLinks).values({ pmsUrl: newUrl });
        }
        return newUrl;
      });
      const previousId = /^\/api\/documentos-oficiais\/(\d+)$/.exec(previousUrl || "")?.[1];
      if (previousId) await removeStoredFile(Number(previousId));
      await storage.createAuditLog({
        accountId: account.id, year: isPms ? null : year, action: "UPLOAD_OFFICIAL_DOCUMENT",
        details: JSON.stringify({ tipo: isPms ? "PMS" : "PAS", fileName: info.fileName, url }),
      });
      return res.status(201).json({ url });
    } catch (error) {
      return replyFileError(res, error);
    }
  });
}
