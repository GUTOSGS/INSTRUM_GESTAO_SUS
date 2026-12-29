import { FILE_TYPES, MAX_FILE_MB, fileExtension } from "@shared/files";

/** Mensagem do servidor, sem o código HTTP nem o JSON em volta. */
export function errorText(error: Error) {
  const raw = error.message.replace(/^\d+:\s*/, "");
  try {
    return (JSON.parse(raw) as { message?: string }).message || raw;
  } catch {
    return raw;
  }
}

const MAX_PHOTO_SIDE = 1920;

/** Reduz fotos grandes de celular (vários MB) para algo em torno de 500 KB. */
async function shrinkPhoto(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 600 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

/** Envia direto ao armazenamento, com o andamento. O fetch não informa o progresso do envio. */
function putWithProgress(url: string, file: File, onProgress: (percent: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100)); };
    request.onload = () => request.status < 300 ? resolve() : reject(new Error("O armazenamento recusou o arquivo. Tente de novo."));
    request.onerror = () => reject(new Error("A conexão caiu durante o envio. Tente de novo."));
    request.send(file);
  });
}

async function readResponse(response: Response) {
  if (!response.ok) throw new Error(errorText(new Error((await response.text()) || response.statusText)));
  return response;
}

interface UploadOptions { maxFileMb?: number; direct?: boolean; onProgress?: (percent: number) => void }

/**
 * Envia um arquivo; `url` já traz os parâmetros do destino. Com `direct`, o
 * arquivo vai do navegador para o armazenamento, sem passar pelo site.
 */
export async function uploadFile(
  url: string, original: File,
  { maxFileMb = MAX_FILE_MB, direct = false, onProgress = () => {} }: UploadOptions = {}
) {
  if (!FILE_TYPES[fileExtension(original.name)]) {
    throw new Error(`${original.name}: tipo não aceito. Envie PDF, foto (JPG, PNG, WEBP), Word, Excel, PowerPoint, CSV ou TXT.`);
  }
  const file = await shrinkPhoto(original);
  if (file.size > maxFileMb * 1024 * 1024) throw new Error(`${original.name}: passa de ${maxFileMb} MB.`);
  const name = `fileName=${encodeURIComponent(file.name)}`;
  if (direct) {
    const [path, query] = url.split("?");
    const post = (step: string, extra: string) =>
      fetch(`${path}/${step}?${query}&${extra}`, { method: "POST", credentials: "include" }).then(readResponse);
    const started = await post("iniciar", `${name}&sizeBytes=${file.size}`);
    const { fileId } = await started.json() as { fileId: number };
    await putWithProgress(started.headers.get("X-Upload-Url") || "", file, onProgress);
    return (await post("concluir", `fileId=${fileId}`)).json();
  }
  const response = await fetch(`${url}${url.includes("?") ? "&" : "?"}${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: file,
    credentials: "include",
  });
  return (await readResponse(response)).json();
}

/** Baixa a resposta como arquivo, mostrando o erro do servidor se houver. */
export async function saveResponse(response: Response, fallbackName: string) {
  const name = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") || "")?.[1] || fallbackName;
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
