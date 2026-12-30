/** Lado maior das fotos dentro do arquivo baixado, para ele não ficar pesado. */
const MAX_SIDE = 1400;

async function toDataUrl(src: string): Promise<string> {
  const response = await fetch(src, { credentials: "same-origin" });
  if (!response.ok) throw new Error(`Foto respondeu ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob());
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.82);
}

/**
 * Põe as fotos dentro da página da apresentação, para o arquivo abrir sem login.
 * Uma por vez: a conversão acontece no navegador, sem pesar no servidor.
 */
export async function embedPhotos(html: string): Promise<{ html: string; failed: number }> {
  const sources = Array.from(new Set(html.match(/\/api\/anexos\/\d+(?=")/g) ?? []));
  let failed = 0;
  const embedded = new Map<string, string>();
  for (const src of sources) {
    try {
      embedded.set(src, await toDataUrl(src));
    } catch {
      failed++;
      embedded.set(src, "data:,");
    }
  }
  return { html: html.replace(/src="(\/api\/anexos\/\d+)"/g, (_all, src) => `src="${embedded.get(src)}"`), failed };
}
