import { FILE_TYPES, MAX_FILE_BYTES, MAX_FILE_MB, fileExtension } from "@shared/files";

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

/** Envia um arquivo; `url` já traz os parâmetros do destino. */
export async function uploadFile(url: string, original: File) {
  if (!FILE_TYPES[fileExtension(original.name)]) {
    throw new Error(`${original.name}: tipo não aceito. Envie PDF, foto (JPG, PNG, WEBP), Word, Excel, PowerPoint, CSV ou TXT.`);
  }
  const file = await shrinkPhoto(original);
  if (file.size > MAX_FILE_BYTES) throw new Error(`${original.name}: passa de ${MAX_FILE_MB} MB.`);
  const response = await fetch(`${url}${url.includes("?") ? "&" : "?"}fileName=${encodeURIComponent(file.name)}`, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: file,
    credentials: "include",
  });
  if (!response.ok) throw new Error(errorText(new Error((await response.text()) || response.statusText)));
  return response.json();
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
