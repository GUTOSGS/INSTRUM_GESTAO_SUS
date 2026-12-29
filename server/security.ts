/**
 * Proteções de acesso: limite de tentativas de senha, encerramento de sessões
 * e cabeçalhos de segurança do navegador.
 */
import type { NextFunction, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "./db";

const WINDOW_MS = 15 * 60 * 1000;

/**
 * Conta tentativas por chave numa janela de 15 minutos. Fica na memória: o site
 * roda em um processo só. `take` conta antes de conferir a senha, para que
 * pedidos simultâneos não passem do limite.
 */
export function createAttemptLimiter(limit: number, now: () => number = Date.now) {
  const attempts = new Map<string, { count: number; resetAt: number }>();
  return {
    /** false = passou do limite. */
    take(key: string): boolean {
      const time = now();
      if (attempts.size > 5000) {
        attempts.forEach((item, name) => { if (item.resetAt <= time) attempts.delete(name); });
        // Ainda cheio: descarta o mais antigo, para a memória não crescer sem fim.
        if (attempts.size > 5000) attempts.delete(attempts.keys().next().value as string);
      }
      const current = attempts.get(key);
      if (!current || current.resetAt <= time) {
        attempts.set(key, { count: 1, resetAt: time + WINDOW_MS });
        return true;
      }
      current.count++;
      return current.count <= limit;
    },
    clear(key: string) { attempts.delete(key); },
  };
}

/** A senha igual ao nome de usuário foi pública no GitHub: nunca é aceita. */
export function isGuessablePassword(username: string, password: string) {
  return password.trim().toLowerCase() === username.trim().toLowerCase();
}

/** Encerra as sessões abertas da conta; `keepSid` preserva a de quem fez a troca. */
export async function endSessions(accountId: number, keepSid = "") {
  await db.execute(sql`DELETE FROM "session" WHERE sess->>'accountId' = ${String(accountId)} AND sid <> ${keepSid}`);
}

export function contentSecurityPolicy(env: NodeJS.ProcessEnv = process.env) {
  let storage = "";
  // O navegador envia os anexos direto ao armazenamento S3, quando configurado.
  try { storage = env.AWS_ENDPOINT_URL_S3 ? ` ${new URL(env.AWS_ENDPOINT_URL_S3).origin}` : ""; } catch { /* endereço inválido */ }
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    `connect-src 'self'${storage}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function securityHeaders(production = process.env.NODE_ENV === "production") {
  const policy = contentSecurityPolicy();
  return (req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (production) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000");
      // Só nas páginas: nos PDFs a política atrapalharia o leitor do navegador.
      if (!/^\/(api|documentos)\//.test(req.path)) res.setHeader("Content-Security-Policy", policy);
    }
    next();
  };
}
