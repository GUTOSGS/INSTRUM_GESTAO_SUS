/**
 * Links copiados do Gmail ou da busca vêm embrulhados (google.com/url?q=...) e
 * abrem uma página de aviso. Troca cada um pelo endereço de destino.
 */
export function cleanLinks(text: string) {
  return text.replace(/https?:\/\/(?:www\.)?google\.com(?:\.br)?\/url\?\S+/gi, (wrapped) => {
    try {
      const params = new URL(wrapped).searchParams;
      const target = params.get("q") || params.get("url") || "";
      return /^https?:\/\//i.test(target) ? target : wrapped;
    } catch {
      return wrapped;
    }
  });
}

/** Separa o texto em trechos comuns e links (http, https ou www), na ordem em que aparecem. */
export function splitLinks(text: string): { text: string; href?: string }[] {
  const parts: { text: string; href?: string }[] = [];
  let end = 0;
  for (const match of Array.from(text.matchAll(/(?:https?:\/\/|\bwww\.)[^\s<>"]+/gi))) {
    // Pontuação no fim da frase não faz parte do endereço.
    const link = match[0].replace(/[.,;:!?)\]}']+$/, "");
    if (match.index > end) parts.push({ text: text.slice(end, match.index) });
    parts.push({ text: link, href: /^www\./i.test(link) ? `https://${link}` : link });
    end = match.index + link.length;
  }
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
}
