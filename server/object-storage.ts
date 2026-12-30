/**
 * Armazenamento de arquivos grandes compatível com S3 (Neon Object Storage ou
 * Cloudflare R2). O navegador envia e baixa direto de lá por links assinados e
 * temporários: o arquivo não passa pela memória do site.
 * Sem as variáveis abaixo, os anexos ficam no banco, com limite menor.
 */
import { createHash } from "node:crypto";
import { AwsClient } from "aws4fetch";

const LINK_SECONDS = 15 * 60;

export function objectStorage(env: NodeJS.ProcessEnv = process.env) {
  const { AWS_ENDPOINT_URL_S3: endpoint, AWS_ACCESS_KEY_ID: accessKeyId, AWS_SECRET_ACCESS_KEY: secretAccessKey } = env;
  if (!endpoint || !accessKeyId || !secretAccessKey) return null;
  const client = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: env.AWS_REGION || "us-east-1", retries: 2 });
  const base = `${endpoint.replace(/\/+$/, "")}/${env.ATTACHMENTS_BUCKET || "anexos"}`;
  const objectUrl = (key: string) => `${base}/${key}`;
  const presign = async (method: "GET" | "PUT", key: string, query: Record<string, string> = {}) => {
    const url = new URL(objectUrl(key));
    url.searchParams.set("X-Amz-Expires", String(LINK_SECONDS));
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
    return (await client.sign(url.toString(), { method, aws: { signQuery: true } })).url;
  };
  return {
    uploadUrl: (key: string) => presign("PUT", key),
    downloadUrl: (key: string, contentType: string, disposition: string) =>
      presign("GET", key, { "response-content-type": contentType, "response-content-disposition": disposition }),
    /** Conteúdo inteiro; null se o arquivo não existe. */
    async read(key: string): Promise<Buffer | null> {
      const response = await client.fetch(objectUrl(key), { signal: AbortSignal.timeout(30_000) });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`Armazenamento de anexos respondeu ${response.status}.`);
      return Buffer.from(await response.arrayBuffer());
    },
    /** Tamanho real e primeiros bytes; null se o arquivo não chegou. */
    async inspect(key: string): Promise<{ size: number; head: Buffer } | null> {
      const response = await client.fetch(objectUrl(key), { headers: { Range: "bytes=0-4095" } });
      if (response.status === 404 || response.status === 416) return null;
      if (!response.ok) throw new Error(`Armazenamento de anexos respondeu ${response.status}.`);
      const total = /\/(\d+)$/.exec(response.headers.get("content-range") || "")?.[1] ?? response.headers.get("content-length");
      return { size: Number(total), head: Buffer.from(await response.arrayBuffer()) };
    },
    async remove(key: string) {
      const response = await client.fetch(objectUrl(key), { method: "DELETE" });
      if (!response.ok && response.status !== 404) throw new Error(`Armazenamento de anexos respondeu ${response.status}.`);
    },
    /** Sem uma regra CORS o navegador não consegue enviar. Cria uma só se faltar. */
    async ensureCors() {
      const current = await client.fetch(`${base}?cors`);
      if (current.status !== 404) {
        if (!current.ok) throw new Error(`Armazenamento de anexos respondeu ${current.status}. Confira o bucket e a credencial.`);
        return;
      }
      if ((await current.text()).includes("NoSuchBucket")) throw new Error("O bucket dos anexos não existe. Confira ATTACHMENTS_BUCKET.");
      const body = "<CORSConfiguration><CORSRule><AllowedOrigin>*</AllowedOrigin><AllowedMethod>PUT</AllowedMethod><AllowedMethod>GET</AllowedMethod><AllowedHeader>*</AllowedHeader><MaxAgeSeconds>3600</MaxAgeSeconds></CORSRule></CORSConfiguration>";
      const saved = await client.fetch(`${base}?cors`, {
        method: "PUT", body, headers: { "Content-MD5": createHash("md5").update(body).digest("base64") },
      });
      if (!saved.ok) throw new Error(`Não foi possível liberar o envio pelo navegador (${saved.status}).`);
    },
  };
}
