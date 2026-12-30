/** Regras dos arquivos anexados, usadas no navegador e no servidor. */
export const MAX_FILE_MB = 10;
export const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024;
/** Anexos por meta e período. */
export const MAX_FILES_PER_PERIOD = 5;

export interface AttachmentLimits { maxFileMb: number; direct: boolean }

const OFFICE = "application/vnd.openxmlformats-officedocument";
export const FILE_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  doc: "application/msword",
  docx: `${OFFICE}.wordprocessingml.document`,
  xls: "application/vnd.ms-excel",
  xlsx: `${OFFICE}.spreadsheetml.sheet`,
  ppt: "application/vnd.ms-powerpoint",
  pptx: `${OFFICE}.presentationml.presentation`,
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  csv: "text/csv; charset=utf-8",
  txt: "text/plain; charset=utf-8",
};
export const FILE_ACCEPT = Object.keys(FILE_TYPES).map((extension) => `.${extension}`).join(",");

/** Períodos preenchidos na tela da PAS. */
export const ATTACHMENT_PERIODS = ["Q1", "Q2", "Q3", "RAG"] as const;

export function fileExtension(name: string) {
  const match = /\.([a-z0-9]+)$/i.exec(name.trim());
  // Object.hasOwn evita aceitar nomes como "x.constructor".
  const extension = match?.[1].toLowerCase() ?? "";
  return Object.prototype.hasOwnProperty.call(FILE_TYPES, extension) ? extension : "";
}

export function formatFileSize(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("pt-BR")} KB`;
}

/**
 * Endereço do anexo para usar fora do app (exportações). Abre a página do app,
 * que pede o login se preciso e segue para o arquivo. O Excel consulta o link
 * sem a sessão do navegador, por isso não pode ser o endereço direto.
 */
export const ATTACHMENT_PARAM = "anexo";
export const attachmentPagePath = (id: number) => `/?${ATTACHMENT_PARAM}=${id}`;

export interface AttachmentInfo {
  id: number;
  goalTemplateId: number;
  period: "Q1" | "Q2" | "Q3" | "RAG";
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  uploadedBy: string;
}
