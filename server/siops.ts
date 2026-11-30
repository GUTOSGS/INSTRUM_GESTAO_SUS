/**
 * Coleta do Anexo 12 do RREO (saúde) direto do SIOPS.
 *
 * O SIOPS não tem API JSON pública para o Anexo 12 (a API de dados abertos do
 * Ministério está sem documentação e o SICONFI/Tesouro não recebe o Anexo 12 dos
 * municípios). A consulta pública do SIOPS, porém, responde a um POST simples:
 *   http://siops.datasus.gov.br/rel_LRF.php
 * com ano, UF, bimestre e município. A página volta em HTML (ISO-8859-1) e é
 * lida aqui linha a linha. Se o layout mudar, a importação manual (arquivo HTML
 * salvo da mesma página) continua funcionando com o mesmo leitor.
 */
import {
  type Bimester,
  type ExpenseLine,
  type ExpenseValues,
  type PhaseValues,
  type RevenueLine,
  type SiopsReport,
  type SubfunctionKey,
} from "@shared/siops";

export const SIOPS_REPORT_URL = "http://siops.datasus.gov.br/rel_LRF.php";

/** Códigos do campo "cmbPeriodo" do formulário do SIOPS para cada bimestre. */
export const SIOPS_PERIOD_CODES: Record<Bimester, string> = { 1: "12", 2: "14", 3: "1", 4: "18", 5: "20", 6: "2" };

export class SiopsUnavailableError extends Error {}

// ---------------------------------------------------------------------------
// Leitura do HTML

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

function cellText(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

/** Todas as linhas <tr> do documento, na ordem, com o texto de cada célula. */
export function extractRows(html: string): string[][] {
  const clean = html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
  const rows: string[][] = [];
  const rowPattern = /<tr\b[^>]*>([\s\S]*?)(?=<tr\b|<\/table>|$)/gi;
  for (const match of Array.from(clean.matchAll(rowPattern))) {
    const cells = Array.from(match[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)(?=<t[dh]\b|<\/tr>|$)/gi)).map((cell) => cellText(cell[1]));
    if (cells.some((cell) => cell)) rows.push(cells);
  }
  return rows;
}

/** "1.234.567,89" -> 1234567.89; "N/A", "-" ou vazio -> null. */
export function parseBrNumber(value: string | undefined): number | null {
  if (!value) return null;
  const text = value.replace(/\s/g, "");
  if (!/^-?\(?[\d.]*,?\d+\)?$/.test(text)) return null;
  const negative = text.startsWith("-") || text.startsWith("(");
  const n = Number(text.replace(/[()\-]/g, "").replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

const norm = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

function subfunctionKey(label: string): SubfunctionKey {
  const t = norm(label);
  if (t.startsWith("TOTAL")) return "total";
  if (t.includes("ATENCAO BASICA")) return "atencao_basica";
  if (t.includes("HOSPITALAR")) return "assistencia_hospitalar";
  if (t.includes("PROFILATICO")) return "suporte_profilatico";
  if (t.includes("VIGILANCIA SANITARIA")) return "vigilancia_sanitaria";
  if (t.includes("VIGILANCIA EPIDEMIOLOGICA")) return "vigilancia_epidemiologica";
  if (t.includes("ALIMENTACAO")) return "alimentacao_nutricao";
  if (t.includes("OUTRAS SUBFUNC")) return "outras_subfuncoes";
  return "outro";
}

type Section =
  | "receitasBase"
  | "despesasAsps"
  | "apuracao"
  | "receitasAdicionais"
  | "despesasNaoComputadas"
  | "despesasTotais"
  | "ignorar";

function sectionFor(firstCell: string): Section | null {
  const t = norm(firstCell);
  if (t.startsWith("RECEITAS RESULTANTES DE IMPOSTOS")) return "receitasBase";
  if (t.startsWith("DESPESAS COM ACOES E SERVICOS PUBLICOS DE SAUDE (ASPS)")) return "despesasAsps";
  if (t.startsWith("APURACAO DO CUMPRIMENTO")) return "apuracao";
  if (t.startsWith("RECEITAS ADICIONAIS")) return "receitasAdicionais";
  if (t.startsWith("DESPESAS COM SAUDE POR SUBFUNC")) return "despesasNaoComputadas";
  if (t.startsWith("DESPESAS TOTAIS COM SAUDE")) return "despesasTotais";
  // Demais quadros (controle de restos a pagar, mínimo não cumprido etc.): não usados no painel.
  if (/^(CONTROLE|EXERCICIO DO EMPENHO|TOTAL DOS RESTOS|FONTE:|LIMITE NAO CUMPRIDO EM)/.test(t)) return "ignorar";
  return null;
}

function revenueLine(cells: string[]): RevenueLine {
  const [rotulo, previsaoInicial, previsaoAtualizada, realizada, percentual] = cells;
  return {
    rotulo,
    previsaoInicial: parseBrNumber(previsaoInicial),
    previsaoAtualizada: parseBrNumber(previsaoAtualizada),
    realizada: parseBrNumber(realizada),
    percentual: parseBrNumber(percentual),
  };
}

function expenseValues(cells: string[]): ExpenseValues {
  // rótulo | dot. inicial | dot. atualizada | empenhada | % | liquidada | % | paga | % | RP não processados
  return {
    dotacaoInicial: parseBrNumber(cells[1]),
    dotacaoAtualizada: parseBrNumber(cells[2]),
    empenhada: parseBrNumber(cells[3]),
    liquidada: parseBrNumber(cells[5]),
    paga: parseBrNumber(cells[7]),
    restosAPagar: parseBrNumber(cells[9]),
  };
}

const phases = (cells: string[]): PhaseValues => ({
  empenhada: parseBrNumber(cells[1]),
  liquidada: parseBrNumber(cells[2]),
  paga: parseBrNumber(cells[3]),
});

const isDataRow = (cells: string[]) => cells.length >= 2 && cells.slice(1).some((cell) => parseBrNumber(cell) !== null || norm(cell) === "N/A");

export function parseSiopsReport(html: string): SiopsReport {
  const rows = extractRows(html);
  const text = rows.map((row) => row.join(" ")).join("\n");

  const uf = /UF:\s*([^\n|]+?)\s*(?:MUNIC|$)/i.exec(text)?.[1]?.trim() ?? "";
  const municipio = /MUNIC[IÍ]PIO:\s*([^\n]+)/i.exec(text)?.[1]?.trim() ?? "";
  const bimMatch = /(\d)º\s*Bimestre\s+de\s+(\d{4})/i.exec(text);
  const yearMatch = /Exerc[ií]cio\s+de\s+(\d{4})/i.exec(text);
  const homologado = /Dados\s+Homologados\s+em\s+([\d/]+\s+[\d:]+)/i.exec(text)?.[1] ?? null;
  if (!bimMatch && !yearMatch) throw new SiopsUnavailableError("O SIOPS não devolveu o demonstrativo (período ainda não declarado ou município sem dados).");
  const bimestre = (bimMatch ? Number(bimMatch[1]) : 6) as Bimester;
  const ano = Number(bimMatch ? bimMatch[2] : yearMatch![1]);

  const report: SiopsReport = {
    uf,
    municipio,
    ano,
    bimestre,
    rotuloPeriodo: bimMatch ? `${bimestre}º Bimestre de ${ano}` : `Exercício de ${ano}`,
    homologadoEm: homologado,
    receitasBase: { linhas: [], total: null },
    despesasAsps: { linhas: [], total: null },
    apuracao: {
      totalAsps: { empenhada: null, liquidada: null, paga: null },
      valorAplicado: { empenhada: null, liquidada: null, paga: null },
      minimo: null,
      diferenca: { empenhada: null, liquidada: null, paga: null },
      limiteNaoCumprido: { empenhada: null, liquidada: null, paga: null },
      percentual: { empenhada: null, liquidada: null, paga: null },
    },
    receitasAdicionais: { linhas: [], total: null },
    despesasNaoComputadas: { linhas: [], total: null },
    despesasTotais: { linhas: [], total: null, recursosProprios: null },
  };

  let section: Section | null = null;
  let lastExpense: ExpenseLine | null = null;
  for (const cells of rows) {
    const next = sectionFor(cells[0]);
    if (next) { section = next; lastExpense = null; continue; }
    if (!section || section === "ignorar" || !isDataRow(cells)) continue;
    const label = cells[0];
    const t = norm(label);

    if (section === "receitasBase" || section === "receitasAdicionais") {
      const line = revenueLine(cells);
      const target = report[section];
      if (t.startsWith("TOTAL")) target.total = line;
      else target.linhas.push(line);
      continue;
    }

    if (section === "apuracao") {
      if (t.includes("(XII)")) report.apuracao.totalAsps = phases(cells);
      else if (t.includes("(XVI)")) report.apuracao.valorAplicado = phases(cells);
      else if (t.includes("(XVII)") && t.includes("15%")) report.apuracao.minimo = parseBrNumber(cells[1]);
      else if (t.includes("(XIX)")) report.apuracao.limiteNaoCumprido = phases(cells);
      else if (t.includes("(XVIII)")) report.apuracao.diferenca = phases(cells);
      else if (t.startsWith("PERCENTUAL DA RECEITA")) report.apuracao.percentual = phases(cells);
      continue;
    }

    // Quadros de despesa por subfunção.
    const values = expenseValues(cells);
    if (t.startsWith("DESPESAS CORRENTES") || t.startsWith("DESPESAS DE CAPITAL")) {
      if (lastExpense) lastExpense[t.startsWith("DESPESAS CORRENTES") ? "correntes" : "capital"] = values;
      continue;
    }
    const line: ExpenseLine = { rotulo: label, chave: subfunctionKey(label), ...values, correntes: null, capital: null };
    const target = report[section];
    if (section === "despesasTotais" && t.includes("RECURSOS PROPRIOS")) {
      report.despesasTotais.recursosProprios = line;
    } else if (line.chave === "total") {
      target.total = line;
    } else if (line.chave !== "outro") {
      target.linhas.push(line);
      lastExpense = line;
    }
  }

  if (report.apuracao.percentual.empenhada === null && report.apuracao.percentual.liquidada === null) {
    throw new SiopsUnavailableError("Demonstrativo sem o percentual aplicado em ASPS: o layout do SIOPS pode ter mudado.");
  }
  return report;
}

// ---------------------------------------------------------------------------
// Consulta ao SIOPS

export interface SiopsTarget {
  ibge: string;
  municipio: string;
}

export async function fetchSiopsReport(target: SiopsTarget, year: number, bimester: Bimester, timeoutMs = 45_000): Promise<{ html: string; report: SiopsReport }> {
  const body = new URLSearchParams({
    cmbAno: String(year),
    cmbUF: target.ibge.slice(0, 2),
    cmbPeriodo: SIOPS_PERIOD_CODES[bimester],
    "cmbMunicipio[]": target.ibge.slice(0, 6),
    BtConsultar: "Consultar",
  });
  const response = await fetch(SIOPS_REPORT_URL, {
    method: "POST",
    body,
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": "Mozilla/5.0 (compatible; painel-gestao-sus/1.0)",
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`SIOPS respondeu ${response.status}.`);
  const html = new TextDecoder("latin1").decode(await response.arrayBuffer());
  const report = parseSiopsReport(html);
  if (report.ano !== year || report.bimestre !== bimester) {
    throw new SiopsUnavailableError(`O SIOPS devolveu ${report.rotuloPeriodo} em vez do ${bimester}º bimestre de ${year}.`);
  }
  if (norm(report.municipio) !== norm(target.municipio)) {
    throw new Error(`O SIOPS devolveu o município "${report.municipio}" em vez de "${target.municipio}".`);
  }
  return { html, report };
}
