/**
 * Monta a apresentação do Conselho Municipal de Saúde (RDQA ou RAG) em uma
 * página HTML única, no estilo da apresentação da PAS 2026: slides 1600 x 900,
 * setas do teclado, sumário e detalhes ao clicar na meta.
 *
 * Todo título com número sai de uma conta sobre os dados recebidos. Nada aqui
 * interpreta resultado: o que não está preenchido aparece como não preenchido.
 */
import { createHash } from "node:crypto";
import { SITUATIONS, SITUATION_LABELS, type Situation } from "@shared/goal-classification";
import {
  ASPS_MINIMUM_PERCENT, SUBFUNCTION_LABELS, officialAspsPercent, officialPhase, type SiopsReport,
} from "@shared/siops";
import type { DashboardGoal, DashboardPeriod } from "./dashboard";

export interface DeckFollowUp {
  justification: string;
  actionsDone: string;
  pendingIssues: string;
  nextSteps: string;
  evidence: string;
}
export interface DeckPhoto { id: number; goalId: number; caption: string }
export interface DeckInput {
  year: number;
  period: DashboardPeriod;
  goals: DashboardGoal[];
  /** Textos do período, por id da meta. */
  followUps: Map<number, DeckFollowUp>;
  /** Observações do período, por id do objetivo. */
  notes: Map<number, string>;
  photos: DeckPhoto[];
  /** Último Anexo 12 disponível até o fim do período; null = sem slides financeiros. */
  finance: SiopsReport | null;
  /** Há texto ou resultado ainda não finalizado nesta apresentação. */
  preview: boolean;
  showSituation: boolean;
  showJustifications: boolean;
  generatedAt: Date;
}

export const PERIOD_NAMES: Record<DashboardPeriod, string> = { Q1: "RDQA 1", Q2: "RDQA 2", Q3: "RDQA 3", RAG: "RAG" };
const MONTHS: Record<DashboardPeriod, string> = {
  Q1: "janeiro a abril", Q2: "maio a agosto", Q3: "setembro a dezembro", RAG: "janeiro a dezembro",
};
const ORDER: DashboardPeriod[] = ["Q1", "Q2", "Q3", "RAG"];
const COLORS: Record<Situation, string> = {
  ATINGIDA: "var(--ok)", NAO_ATINGIDA: "var(--no)", SEM_APURACAO: "var(--sa)",
  POSSIVEL_NSA: "var(--nsa)", SEM_RESULTADO: "var(--sr)", REQUER_VALIDACAO: "var(--rv)",
};
const DARK_TEXT = new Set<Situation>(["SEM_RESULTADO", "REQUER_VALIDACAO"]);
const GOALS_PER_SLIDE = 8;
export const PHOTOS_PER_OBJECTIVE = 6;

export const esc = (value: unknown) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const num = (value: number, digits = 0) =>
  value.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const pct = (part: number, total: number) => (total ? `${num((part / total) * 100, 1)}%` : "—");
const plural = (count: number, one: string, many: string) => `${num(count)} ${count === 1 ? one : many}`;
const paragraphs = (text: string) => esc(text.replace(/\r/g, "").trim()).replace(/\n+/g, "<br>");

interface Count { by: Record<Situation, number>; programmed: number; total: number; pending: number }
export function countPeriod(goals: DashboardGoal[], period: DashboardPeriod): Count {
  const by = Object.fromEntries(SITUATIONS.map((item) => [item, 0])) as Record<Situation, number>;
  let programmed = 0;
  let pending = 0;
  for (const goal of goals) {
    if (!goal.programmed) continue;
    programmed++;
    const { situation } = goal.periods[period];
    if (situation) by[situation]++; else pending++;
  }
  return { by, programmed, total: goals.length, pending };
}

const situationChip = (goal: DashboardGoal, period: DashboardPeriod) => {
  if (!goal.programmed) return '<span class="chip np">Não programada</span>';
  const { situation } = goal.periods[period];
  if (!situation) return "";
  return `<span class="chip sit${DARK_TEXT.has(situation) ? " lt" : ""}" style="--c:${COLORS[situation]}">${SITUATION_LABELS[situation]}</span>`;
};

function bar(count: Count, thin = false) {
  const segment = (value: number, label: string, color: string, light: boolean) => {
    if (!value) return "";
    const width = (value / count.programmed) * 100;
    const text = !thin && width >= 9 ? `${value} (${pct(value, count.programmed)})` : width >= 2.5 ? String(value) : "";
    return `<i class="${light ? "lt" : ""}" style="width:${width}%;background:${color}" title="${label}: ${value}">${text}</i>`;
  };
  return `<div class="bar${thin ? " thin" : ""}">${SITUATIONS.map((item) =>
    segment(count.by[item], SITUATION_LABELS[item], COLORS[item], DARK_TEXT.has(item))).join("")}${
    segment(count.pending, "Em preenchimento", "var(--pend)", true)}</div>`;
}
const legend = (pending: boolean) => `<div class="leg">${SITUATIONS.map((item) =>
  `<span style="--c:${COLORS[item]}">${SITUATION_LABELS[item]}</span>`).join("")}${
  pending ? '<span style="--c:var(--pend)">Em preenchimento</span>' : ""}</div>`;

const meter = (percent: number | null, color: string, label: string) =>
  `<div class="hb"><i style="width:${Math.max(0, Math.min(percent ?? 0, 100))}%;background:${color}"></i><em style="left:${
    Math.max(0, Math.min(percent ?? 0, 100)) > 62 ? 0 : Math.max(0, percent ?? 0)}%" class="${(percent ?? 0) > 62 ? "in" : ""}">${label}</em></div>`;

const kpi = (value: string, label: string, cls = "", small = "") =>
  `<div class="kpi ${cls}"><b>${value}</b><span>${label}</span>${small ? `<small>${small}</small>` : ""}</div>`;

const money = (value: number | null | undefined) => {
  if (value === null || value === undefined) return "—";
  if (Math.abs(value) >= 1e6) return `R$\u00a0${num(value / 1e6, 2)}\u00a0mi`;
  return `R$\u00a0${num(value, 0)}`;
};
const share = (part: number | null | undefined, total: number | null | undefined) =>
  part === null || part === undefined || !total ? null : (part / total) * 100;
const pct2 = (value: number | null) => (value === null ? "—" : `${num(value, 2)}%`);

interface Slide { id: string; title: string; html: string; cls?: string; situationOnly?: boolean; toc?: string }

/** Agrupa mantendo a ordem em que as metas chegam (diretriz, objetivo, código). */
function groupBy<T, K>(items: T[], key: (item: T) => K): Array<[K, T[]]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const list = groups.get(key(item));
    if (list) list.push(item); else groups.set(key(item), [item]);
  }
  return Array.from(groups);
}

/** Reparte textos longos em slides pela altura que ocupam. */
export function paginate<T>(items: T[], size: (item: T) => number, capacity: number): T[][] {
  const pages: T[][] = [];
  let used = 0;
  for (const item of items) {
    const height = size(item);
    if (!pages.length || used + height > capacity) { pages.push([]); used = 0; }
    pages[pages.length - 1].push(item);
    used += height;
  }
  return pages;
}

/** Linhas que o texto ocupa, com `width` letras por linha. */
export const countLines = (text: string, width: number) =>
  text.split("\n").reduce((total, line) => total + Math.max(1, Math.ceil(line.length / width)), 0);

/** Corta em blocos de até `maxLines` linhas, sem perder texto. */
export function splitText(text: string, maxLines: number, width: number): string[] {
  const max = maxLines * width;
  const lines = text.replace(/\r/g, "").split("\n").map((line) => line.trim()).filter(Boolean).flatMap((line) => {
    const pieces: string[] = [];
    let rest = line;
    while (rest.length > max) {
      const window = rest.slice(0, max);
      const sentence = window.lastIndexOf(". ") + 1;
      const at = sentence > max * 0.5 ? sentence : window.lastIndexOf(" ") > 0 ? window.lastIndexOf(" ") : max;
      pieces.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    return [...pieces, rest];
  });
  return paginate(lines, (line) => countLines(line, width), maxLines).map((page) => page.join("\n"));
}

function financeSlides(report: SiopsReport, input: DeckInput): Slide[] {
  const total = report.despesasTotais.total;
  const asps = officialAspsPercent(report);
  const phase = officialPhase(report.bimestre);
  const until = ["fevereiro", "abril", "junho", "agosto", "outubro", "dezembro"][report.bimestre - 1];
  const expected = { Q1: 2, Q2: 4, Q3: 6, RAG: 6 }[input.period];
  const source = `Fonte: SIOPS, Anexo 12 do RREO, ${report.bimestre}º bimestre de ${report.ano}${
    report.homologadoEm ? `, homologado em ${esc(report.homologadoEm.split(" ")[0])}` : ""}. Valores acumulados desde janeiro.`;
  const late = report.bimestre < expected
    ? `<p class="note">Os dados do SIOPS vão até ${until}: o bimestre que fecha o período ainda não estava disponível no app.</p>` : "";
  const executed = share(total?.liquidada, total?.dotacaoAtualizada);
  const slides: Slide[] = [{
    id: "financeiro", title: "Execução financeira", toc: "despesas, aplicação própria e receitas", cls: "dark", html: `
<div class="kick">Execução orçamentária e financeira da saúde</div>
<h1 style="font-size:58px">Até ${until}, a saúde liquidou ${money(total?.liquidada)}${executed === null ? "" : `, ${pct2(executed)} da dotação`}</h1>
<div class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr))">
${kpi(money(total?.dotacaoAtualizada), "dotação atualizada")}${kpi(money(total?.empenhada), "empenhado")}
${kpi(money(total?.paga), "pago")}${kpi(pct2(asps), "da receita própria aplicada em saúde", "", `Mínimo constitucional: ${ASPS_MINIMUM_PERCENT}%`)}
</div>
<div class="stages">${(["empenhada", "liquidada", "paga"] as const).map((key) => {
      const value = share(total?.[key], total?.dotacaoAtualizada);
      return `<span>${{ empenhada: "Empenhada", liquidada: "Liquidada", paga: "Paga" }[key]}</span>${
        meter(value, "var(--lime)", `${pct2(value)} da dotação`)}`;
    }).join("")}</div>
${late}<p class="src">${source} Aplicação própria pela despesa ${phase === "empenhada" ? "empenhada" : "liquidada"}${
      report.bimestre === 6 ? "." : "; a avaliação definitiva é anual."}</p>`,
  }];
  const lines = report.despesasTotais.linhas.filter((line) => (line.dotacaoAtualizada ?? 0) > 0 || (line.liquidada ?? 0) > 0);
  if (lines.length) {
    const label = (line: (typeof lines)[number]) =>
      SUBFUNCTION_LABELS[line.chave as keyof typeof SUBFUNCTION_LABELS] ?? line.rotulo;
    const top = [...lines].sort((a, b) => (b.liquidada ?? 0) - (a.liquidada ?? 0))[0];
    const topShare = share(top.liquidada, total?.liquidada);
    slides.push({
      id: "fin-areas", title: "Despesa por área", html: `
<div class="kick">Despesa por subfunção, todas as fontes, até ${until}</div>
<h2>${esc(label(top))} responde por ${topShare === null ? "—" : `${num(topShare, 1)}%`} do valor liquidado</h2>
<table class="fin"><thead><tr><th>Área</th><th class="num">Dotação atualizada</th><th class="num">Liquidado</th><th style="width:620px">Liquidado em relação à dotação</th></tr></thead><tbody>
${lines.map((line) => {
        const value = share(line.liquidada, line.dotacaoAtualizada);
        return `<tr><td>${esc(label(line))}</td><td class="num">${money(line.dotacaoAtualizada)}</td><td class="num">${money(line.liquidada)}</td><td>${meter(value, "var(--mint)", pct2(value))}</td></tr>`;
      }).join("")}
<tr class="tot"><td>Total</td><td class="num">${money(total?.dotacaoAtualizada)}</td><td class="num">${money(total?.liquidada)}</td><td>${meter(executed, "var(--mint)", pct2(executed))}</td></tr>
</tbody></table><p class="src">${source}</p>`,
    });
  }
  const clean = (text: string) => text.replace(/\s*-?\s*\([IVXL]+\)\s*(=.*)?$/i, "").replace(/\s+/g, " ").trim();
  const transfers = report.receitasAdicionais;
  const base = report.receitasBase.total;
  const rows = [
    ...(base ? [{ ...base, rotulo: "Impostos e transferências constitucionais (base do mínimo)" }] : []),
    ...transfers.linhas.filter((line) => /Uni[aã]o|Estado/i.test(line.rotulo)).map((line) => ({ ...line, rotulo: `Transferências para a saúde: ${clean(line.rotulo)}` })),
    ...(transfers.total ? [{ ...transfers.total, rotulo: "Total das receitas adicionais para a saúde" }] : []),
  ];
  if (rows.length) slides.push({
    id: "fin-receitas", title: "Receitas", html: `
<div class="kick">Receitas até ${until}</div>
<h2>${transfers.total ? `Receitas adicionais para a saúde somam ${money(transfers.total.realizada)}` : "Receitas que financiam a saúde"}</h2>
<table class="fin"><thead><tr><th>Receita</th><th class="num">Previsão atualizada</th><th class="num">Realizada</th><th class="num">% realizado</th></tr></thead><tbody>
${rows.map((line) => `<tr><td>${esc(line.rotulo)}</td><td class="num">${money(line.previsaoAtualizada)}</td><td class="num">${money(line.realizada)}</td><td class="num">${pct2(line.percentual)}</td></tr>`).join("")}
</tbody></table><p class="note">A primeira linha é a base de cálculo do mínimo de ${ASPS_MINIMUM_PERCENT}%, e não o valor aplicado em saúde.</p><p class="src">${source}</p>`,
  });
  return slides;
}

export function buildDeckHtml(input: DeckInput): string {
  const { year, period, goals } = input;
  const name = PERIOD_NAMES[period];
  const isRag = period === "RAG";
  const periods = ORDER.slice(0, ORDER.indexOf(period) + 1);
  const previous = period === "Q1" || isRag ? null : periods[periods.length - 2];
  const shown = isRag ? [period] : previous ? [previous, period] : [period];
  const now = countPeriod(goals, period);
  const before = previous ? countPeriod(goals, previous) : null;
  const directives = groupBy(goals, (goal) => goal.directiveId);
  const objectives = groupBy(goals, (goal) => goal.objectiveId);
  const reached = now.by.ATINGIDA;
  /** Com objetivos em preenchimento, o percentual sobre todas as metas enganaria. */
  const assessed = now.programmed - now.pending;
  const reachedOf = (count: Count) => (count.programmed && count.pending === count.programmed ? "—" : num(count.by.ATINGIDA));
  const where = isRag ? `no RAG ${year}` : `no ${name}`;
  const anyPending = shown.some((item) => countPeriod(goals, item).pending > 0);
  const informed = goals.filter((goal) => goal.programmed && goal.periods[period].result.trim()).length;
  const slides: Slide[] = [];
  const add = (slide: Slide) => slides.push(slide);

  add({ id: "capa", title: "Capa", cls: "dark", html: `
<div style="margin-top:auto" class="kick">Secretaria Municipal de Saúde de Varginha · Conselho Municipal de Saúde</div>
<h1 style="max-width:1400px">${isRag ? `Relatório Anual de Gestão ${year}` : `${num(ORDER.indexOf(period) + 1)}º Relatório Detalhado do Quadrimestre Anterior de ${year}`}</h1>
<p class="sub" style="font-size:30px;color:#fff">Resultados das metas da Programação Anual de Saúde ${year}, ${MONTHS[period]}</p>
<div class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr));margin-top:20px">
${kpi(num(goals.length), `metas na PAS ${year}`)}${kpi(num(now.programmed), `metas programadas para ${year}`)}
${kpi(reachedOf(now), `atingiram o parâmetro ${where}`, "sit")}${kpi(num(informed), `com resultado informado ${where}`, "nsit")}
${kpi(num(objectives.length), `objetivos em ${plural(directives.length, "diretriz", "diretrizes")}`)}
</div>
<p class="sub" style="margin-bottom:auto">${input.preview ? "<b>Prévia: contém informações ainda não finalizadas pelos responsáveis.</b>" : ""}</p>` });

  add({ id: "sumario", title: "Sumário", html: `<div class="kick">Roteiro</div><h2>O que esta apresentação mostra</h2><div class="toc">@@TOC@@</div>` });

  add({ id: "criterios", title: "Como ler as situações", toc: "critérios de classificação", situationOnly: true, html: `
<div class="kick">Como ler</div><h2>Cada meta programada recebe uma situação, calculada pelo resultado informado</h2>
<div class="row" style="flex:1;gap:40px"><table style="flex:1.35"><thead><tr><th style="width:210px">Situação</th><th>Critério</th></tr></thead><tbody>
${([
    ["ATINGIDA", "Resultado igual ou superior ao parâmetro. Quando menor é melhor, igual ou inferior ao limite."],
    ["NAO_ATINGIDA", "Resultado numérico que não alcança o parâmetro do período."],
    ["SEM_APURACAO", "Meta programada com registro de que não houve apuração, ou sem número."],
    ["POSSIVEL_NSA", "Registro de que não se aplica ou de que não houve casos. Depende de confirmação."],
    ["SEM_RESULTADO", "Campo de resultado vazio. Não é convertido em zero."],
    ["REQUER_VALIDACAO", "Há resultado, mas meta, indicador ou unidade não permitem comparação direta."],
  ] as Array<[Situation, string]>).map(([key, text]) => `<tr><td><span class="chip${DARK_TEXT.has(key) ? " lt" : ""}" style="--c:${COLORS[key]}">${SITUATION_LABELS[key]}</span></td><td>${text}</td></tr>`).join("")}
<tr><td><span class="chip np">Não programada</span></td><td>Sem programação em ${year}. Fica fora do cálculo de alcance.</td></tr>
</tbody></table><div style="flex:1;display:flex;flex-direction:column;gap:18px">
<div class="card"><h3>Metas não cumulativas</h3><p>Percentuais, coberturas, razões e implantação (0 ou 1). Comparação direta com a meta anual.</p></div>
<div class="card"><h3>Metas cumulativas</h3><p>${isRag ? "Contagens. No RAG, o resultado do ano é comparado com a meta anual cheia." : "Contagens. O parâmetro do quadrimestre é a meta anual dividida por três."}</p></div>
${isRag ? "" : '<div class="note">“Não atingida” no quadrimestre não significa descumprimento da meta anual, que é avaliada no RAG.</div>'}
</div></div>` });

  const delta = before && !before.pending && !now.pending ? reached - before.by.ATINGIDA : null;
  add({ id: "panorama", title: "Panorama geral", toc: "situação de todas as metas", situationOnly: true, html: `
<div class="kick">Panorama das ${num(now.programmed)} metas programadas</div>
<h2>${now.pending ? `${num(reached)} das ${num(assessed)} metas já finalizadas atingiram` : `${num(reached)} metas (${pct(reached, now.programmed)}) atingiram`} o parâmetro ${where}${
    delta === null ? "" : delta === 0 ? `, o mesmo número do ${PERIOD_NAMES[previous!]}` : `; eram ${num(before!.by.ATINGIDA)} no ${PERIOD_NAMES[previous!]}`}</h2>
<div class="row" style="flex:1;gap:44px"><div class="kpis" style="width:330px;align-content:start">
${kpi(num(now.total), `metas na PAS ${year}`)}${kpi(num(now.programmed), `programadas (${pct(now.programmed, now.total)})`)}${kpi(num(now.total - now.programmed), "não programadas, fora do cálculo")}
</div><div style="flex:1;display:flex;flex-direction:column;gap:22px">
${shown.map((item) => `<div><h3 style="margin-bottom:10px">${PERIOD_NAMES[item]} · ${MONTHS[item]}</h3>${bar(countPeriod(goals, item))}</div>`).join("")}
${legend(anyPending)}
<table><thead><tr><th>Situação</th>${shown.map((item) => `<th class="num">${PERIOD_NAMES[item]}</th>`).join("")}</tr></thead><tbody>
${SITUATIONS.map((key) => `<tr><td>${SITUATION_LABELS[key]}</td>${shown.map((item) => {
    const count = countPeriod(goals, item);
    return `<td class="num">${num(count.by[key])} (${pct(count.by[key], count.programmed)})</td>`;
  }).join("")}</tr>`).join("")}
${anyPending ? `<tr><td>Em preenchimento</td>${shown.map((item) => `<td class="num">${num(countPeriod(goals, item).pending)}</td>`).join("")}</tr>` : ""}
</tbody></table></div></div>` });

  add({ id: "diretrizes", title: "Situação por diretriz", toc: "comparação entre as diretrizes", situationOnly: true, html: `
<div class="kick">Metas programadas por diretriz</div><h2>Situação das metas em cada diretriz</h2>
<div class="ob">${directives.map(([, list]) => {
    const count = countPeriod(list, period);
    return `<div class="nm">Diretriz ${list[0].directiveNumber} · ${esc(list[0].directiveName)}<small>${plural(list.length, "meta", "metas")}, ${num(count.programmed)} programadas</small></div>
<div class="pair">${shown.map((item) => `<div><span class="lb">${PERIOD_NAMES[item]}</span>${bar(countPeriod(list, item), true)}</div>`).join("")}</div>
<div class="pc">${pct(count.by.ATINGIDA, count.programmed - count.pending)}<small>atingidas</small></div>`;
  }).join("")}</div>${legend(anyPending)}` });

  add({ id: "alcance", title: "Alcance por objetivo", toc: "percentual de metas atingidas", situationOnly: true, html: `
<div class="kick">Percentual das metas programadas que atingiram o parâmetro</div><h2>Alcance por objetivo ${where}</h2>
<div class="alc">${objectives.map(([, list]) => {
    const count = countPeriod(list, period);
    const label = count.pending === count.programmed ? "em preenchimento" : `${pct(count.by.ATINGIDA, count.programmed)} (${count.by.ATINGIDA} de ${count.programmed})`;
    return `<div class="nm">${esc(list[0].objectiveLabel)} ${esc(list[0].objectiveName)}</div>${meter(share(count.by.ATINGIDA, count.programmed), "var(--mint)", label)}`;
  }).join("")}</div>` });

  for (const [directiveId, directiveGoals] of directives) {
    const { directiveNumber, directiveName } = directiveGoals[0];
    const own = groupBy(directiveGoals, (goal) => goal.objectiveId);
    add({ id: `d${directiveId}`, title: `Diretriz ${directiveNumber}`, toc: directiveName, cls: "dark", html: `
<div class="kick">Diretriz ${directiveNumber}</div><h1 style="font-size:60px">${esc(directiveName)}</h1>
<div class="cards" style="grid-template-columns:repeat(${Math.min(own.length, 3)},minmax(0,1fr));margin:auto 0">
${own.map(([, list]) => {
      const count = countPeriod(list, period);
      return `<div class="kpi"><small>Objetivo ${esc(list[0].objectiveLabel)} · ${esc(list[0].objectiveName)}</small><b class="sit">${count.pending === count.programmed && count.programmed ? "—" : pct(count.by.ATINGIDA, count.programmed - count.pending)}</b><span class="sit">das metas programadas atingidas ${where}</span><b class="nsit">${plural(list.length, "meta", "metas")}</b><span>${num(count.programmed)} programadas para ${year}</span></div>`;
    }).join("")}</div>` });

    for (const [objectiveId, list] of own) {
      const { objectiveLabel, objectiveName } = list[0];
      const key = `o${objectiveId}`;
      const heading = `${esc(objectiveLabel)} ${esc(objectiveName)}`;
      const small = (right: string) => `<div class="hd"><h2>${heading}</h2><span>${right}</span></div>`;
      const count = countPeriod(list, period);
      add({ id: key, title: `${objectiveLabel} ${objectiveName}`, toc: plural(list.length, "meta", "metas"), html: `
<div class="kick">Diretriz ${directiveNumber} · Objetivo ${esc(objectiveLabel)}</div><h2>${esc(objectiveName)}</h2>
<div class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr));margin-top:20px">
${kpi(num(list.length), list.length === 1 ? "meta" : "metas")}${kpi(num(count.programmed), "programadas")}${kpi(num(list.length - count.programmed), "não programadas")}
${kpi(reachedOf(count), `atingiram o parâmetro ${where}`, "sit")}${kpi(num(list.filter((goal) => goal.programmed && goal.periods[period].result.trim()).length), `com resultado ${where}`, "nsit")}
</div>
${count.pending ? `<p class="note">O ${name} deste objetivo ainda não foi finalizado pelo responsável.</p>` : ""}
<div class="sit" style="display:flex;flex-direction:column;gap:22px;margin:auto 0">
${count.programmed ? shown.map((item) => `<div><h3 style="margin-bottom:8px">${PERIOD_NAMES[item]}</h3>${bar(countPeriod(list, item))}</div>`).join("") + legend(shown.some((item) => countPeriod(list, item).pending > 0)) : ""}
</div>` });

      for (let start = 0; start < list.length; start += GOALS_PER_SLIDE) {
        const page = list.slice(start, start + GOALS_PER_SLIDE);
        add({ id: `${key}-m${start / GOALS_PER_SLIDE + 1}`, title: "", html: `
${small(`metas ${start + 1} a ${start + page.length} de ${list.length}`)}
<table class="mt"><thead><tr><th>Meta</th><th>Descrição e indicador</th><th>Meta ${year}</th>${periods.map((item) => `<th>${PERIOD_NAMES[item]}</th>`).join("")}</tr></thead><tbody>
${page.map((goal) => `<tr class="m${goal.programmed ? "" : " off"}" data-goal="${goal.id}" tabindex="0"><td class="cd">${esc(goal.code)}</td>
<td><div class="ds">${esc(goal.description)}</div><div class="in">Indicador: ${esc(goal.indicator)}</div></td>
<td class="mg">${goal.programmed ? `<div class="v">${esc(goal.target)} <span class="u">${esc(goal.unit)}</span></div>` : '<div class="v t">—</div>'}</td>
${periods.map((item) => {
          const cell = goal.periods[item];
          const text = cell.hidden ? "Em preenchimento" : cell.result.trim() || (goal.programmed ? "Sem resultado" : "—");
          const numeric = !cell.hidden && /^[\d.,%\s-]{1,12}$/.test(text);
          // Situação só no período apresentado e no anterior; os demais ficam como histórico.
          return `<td class="rs"><div class="v${numeric ? "" : " t"}">${esc(text)}</div>${goal.programmed && shown.includes(item) ? situationChip(goal, item) : ""}</td>`;
        }).join("")}</tr>`).join("")}
</tbody></table>` });
      }

      if (input.showJustifications) {
        const texts = list.flatMap((goal) => {
          const item = input.followUps.get(goal.id);
          if (!item || !goal.programmed) return [];
          const blocks = ([["Justificativa", item.justification], ["Ações realizadas", item.actionsDone],
            ["Pendências", item.pendingIssues], ["Próximas etapas", item.nextSteps]] as const)
            .flatMap(([label, text]) => splitText(text, 9, 125).map((part, index) => ({ label: index ? `${label} (continuação)` : label, part })));
          return blocks.map((block, index) => ({ goal, ...block, first: index === 0 }));
        });
        paginate(texts, (item) => (item.first ? 50 : 0) + 10 + (countLines(item.part, 125) + 1) * 25, 680)
          .forEach((page, index) => add({ id: `${key}-j${index + 1}`, title: "", html: `
${small(`justificativas e providências ${where}`)}
<div class="jus">${page.map((item, position) => `${item.first || position === 0 ? `<h3>${esc(item.goal.code)} · <span>${esc(item.goal.description)}</span></h3>` : ""}<p><b>${item.label}:</b> ${paragraphs(item.part)}</p>`).join("")}</div>` }));
        splitText(input.notes.get(objectiveId) ?? "", 20, 105).forEach((part, index) => add({ id: `${key}-n${index + 1}`, title: "", html: `
${small(`observações do responsável ${where}`)}<div class="jus" style="font-size:21px"><p>${paragraphs(part)}</p></div>` }));
      }

      const byId = new Map(list.map((goal) => [goal.id, goal]));
      const photos = input.photos.filter((photo) => byId.has(photo.goalId));
      if (photos.length) {
        const visible = photos.slice(0, PHOTOS_PER_OBJECTIVE);
        const columns = visible.length <= 2 ? visible.length : visible.length === 4 ? 2 : 3;
        add({ id: `${key}-f`, title: "", html: `
${small(photos.length > visible.length ? `${visible.length} de ${photos.length} fotos anexadas` : plural(photos.length, "foto anexada", "fotos anexadas"))}
<div class="fotos" style="grid-template-columns:repeat(${columns},minmax(0,1fr));grid-template-rows:repeat(${Math.ceil(visible.length / columns)},minmax(0,1fr))">
${visible.map((photo) => `<figure><img data-foto loading="lazy" src="/api/anexos/${photo.id}" alt="${esc(photo.caption)}"><figcaption><b>${esc(byId.get(photo.goalId)!.code)}</b> ${esc(byId.get(photo.goalId)!.description)}</figcaption></figure>`).join("")}</div>` });
      }
    }
  }

  if (input.finance) slides.push(...financeSlides(input.finance, input));

  const ranking = objectives.map(([, list]) => ({ goal: list[0], count: countPeriod(list, period) }))
    .filter(({ count }) => count.programmed > 0 && count.pending === 0);
  const full = ranking.filter(({ count }) => count.by.ATINGIDA === count.programmed);
  const aspsPercent = input.finance ? officialAspsPercent(input.finance) : null;
  const items = [
    `<li><b>${num(now.programmed)} das ${num(now.total)} metas da PAS ${year}</b> foram programadas para ${year}, em ${plural(directives.length, "diretriz", "diretrizes")} e ${plural(objectives.length, "objetivo", "objetivos")}.</li>`,
    `<li><b>${num(informed)} metas programadas</b> têm resultado informado ${where}.</li>`,
    `<li class="sit"><b>${now.pending ? `${num(reached)} das ${num(assessed)} metas já finalizadas` : `${num(reached)} metas (${pct(reached, now.programmed)})`}</b> atingiram o parâmetro${before && !before.pending && !now.pending ? `; no ${PERIOD_NAMES[previous!]} foram ${num(before.by.ATINGIDA)} (${pct(before.by.ATINGIDA, before.programmed)})` : ""}.</li>`,
    `<li class="sit"><b>${num(now.by.NAO_ATINGIDA)}</b> não atingiram; <b>${num(now.by.SEM_APURACAO)}</b> estão sem apuração e <b>${num(now.by.SEM_RESULTADO)}</b> sem resultado preenchido.</li>`,
    full.length ? `<li class="sit"><b>Todas as metas programadas atingidas</b> em: ${full.map(({ goal }) => esc(goal.objectiveName)).join(", ")}.</li>` : "",
    now.pending ? `<li><b>${num(now.pending)} metas programadas</b> ainda estão em preenchimento.</li>` : "",
    input.finance ? `<li><b>${money(input.finance.despesasTotais.total?.liquidada)}</b> liquidados na saúde até o ${input.finance.bimestre}º bimestre${aspsPercent === null ? "" : `; ${pct2(aspsPercent)} da receita própria aplicada, para um mínimo de ${ASPS_MINIMUM_PERCENT}%`}.</li>` : "",
  ];
  add({ id: "sintese", title: "Síntese", toc: "mensagens finais", cls: "dark", html: `
<div class="kick">Síntese para o Conselho</div><h1 style="font-size:58px">${isRag ? `O que o ano de ${year} mostra` : `O que o ${name} mostra`}</h1><ul class="k">${items.join("")}</ul>
<p class="src" style="margin-top:auto">Metas e resultados: sistema de prestação de contas da SEMUS Varginha.${input.finance ? " Finanças: SIOPS." : ""}</p>` });

  const toc = slides.filter((slide) => slide.toc)
    .map((slide) => `<button type="button" data-go="${slide.id}"${slide.situationOnly ? ' class="sit"' : ""}>${esc(slide.title)}<span>${esc(slide.toc)}</span></button>`).join("");
  const generated = input.generatedAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const footer = `SEMUS Varginha · PAS ${year} · ${name} · gerada em ${generated}${input.preview ? " · PRÉVIA" : ""}`;
  const sections = slides.map((slide, index) =>
    `<section class="slide ${slide.cls ?? ""}${slide.situationOnly ? " sitslide" : ""}" id="s-${slide.id}" aria-label="${esc(slide.title)}">${
      slide.html.replace("@@TOC@@", () => toc)}${index ? `<div class="foot"><span>${footer}</span><span class="n"></span></div>` : ""}</section>`).join("\n");

  const details = goals.map((goal) => {
    const item = input.followUps.get(goal.id);
    const text = (label: string, value: string | undefined) => (value?.trim() ? `<dt>${label}</dt><dd>${paragraphs(value)}</dd>` : "");
    return `<template id="g-${goal.id}"><div class="kick">Objetivo ${esc(goal.objectiveLabel)} · ${esc(goal.objectiveName)}</div><h3>Meta ${esc(goal.code)}</h3><p>${esc(goal.description)}</p><dl>
<dt>Indicador</dt><dd>${esc(goal.indicator)}</dd><dt>Meta ${year}</dt><dd>${goal.programmed ? `${esc(goal.target)} ${esc(goal.unit)}` : "Não programada"}</dd>
${periods.map((each) => `<dt>${PERIOD_NAMES[each]}</dt><dd>${goal.periods[each].hidden ? "Em preenchimento" : esc(goal.periods[each].result.trim() || "Sem resultado")} ${goal.programmed ? situationChip(goal, each) : ""}</dd>`).join("")}
${text("Justificativa", item?.justification)}${text("Ações realizadas", item?.actionsDone)}${text("Pendências", item?.pendingIssues)}${text("Próximas etapas", item?.nextSteps)}${text("Evidências / links", item?.evidence)}</dl></template>`;
  }).join("");

  const title = `${name} ${year} · Conselho Municipal de Saúde de Varginha`;
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@600;700;800&amp;family=Inter:wght@400;500;600;700&amp;display=swap" rel="stylesheet">
<style>${STYLE}</style></head>
<body class="${input.showSituation ? "" : "nosit"}">
<div id="prog"></div><div id="wrap"><div id="stage">
${sections}
</div></div>
<div id="ui"><button id="bPrev" aria-label="Slide anterior">◀</button><div id="pg"></div><button id="bNext" aria-label="Próximo slide">▶</button>
<button id="bSit" title="Mostrar ou ocultar a situação das metas (tecla S)"><i aria-hidden="true"></i>Situação</button><button id="bMenu">Sumário</button><button id="bPdf" title="Escolha Salvar como PDF na janela de impressão">PDF</button><button id="bFs">Tela cheia</button></div>
<div id="help">← → navegar · M sumário · F tela cheia · S situação · H esconder botões · clique na meta para ver detalhes</div>
<div class="ov" id="ovMenu"><div class="box" role="dialog" aria-label="Sumário"><button class="x" data-close aria-label="Fechar">×</button><h3>Sumário</h3><div class="toc" style="margin-top:16px">${toc}</div></div></div>
<div class="ov" id="ovMeta"><div class="box" role="dialog" aria-label="Detalhes da meta"><button class="x" data-close aria-label="Fechar">×</button><div id="metaBox"></div></div></div>
${details}
<script>${SCRIPT}</script></body></html>`;
}

const STYLE = `
:root{--g:#00463c;--g2:#0b5c50;--lime:#e6f5c8;--mint:#7fc6a8;--ink:#14231f;--mut:#5d6b67;--line:#dfe6e3;--soft:#f3f7f5;--ok:#1a8158;--no:#cf3f29;--sa:#66717f;--nsa:#3b6fce;--sr:#c3c9d1;--rv:#eaa823;--pend:#e7ecea}
*{box-sizing:border-box;min-width:0}
html,body{margin:0;height:100%;background:#0c1d19;overflow:hidden}
body{font:16px/1.45 Inter,system-ui,"Segoe UI",Arial,sans-serif;color:var(--ink);-webkit-print-color-adjust:exact;print-color-adjust:exact}
#wrap{position:fixed;inset:0;overflow:hidden}
#stage{width:1600px;height:900px;position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#fff;box-shadow:0 20px 60px rgba(0,0,0,.4);overflow:hidden}
.slide{position:absolute;inset:0;padding:56px 76px 70px;display:none;flex-direction:column;gap:22px;background:#fff;overflow:hidden}
.slide.on{display:flex}.slide.dark{background:var(--g);color:#fff}
h1,h2,h3{font-family:"Inter Tight",Inter,sans-serif;margin:0;line-height:1.1;letter-spacing:-.01em;text-wrap:balance}
h1{font-size:70px;font-weight:800}h2{font-size:42px;font-weight:700;color:var(--g)}h3{font-size:24px;font-weight:700}
.kick{font-size:20px;font-weight:600;color:var(--g2)}.dark .kick{color:var(--lime)}
.sub{font-size:20px;margin:0;color:var(--mut)}.dark .sub{color:#cfe3dc}
.src{font-size:15px;margin:0;color:var(--mut)}.dark .src{color:#cfe3dc}
.foot{position:absolute;left:76px;right:76px;bottom:24px;display:flex;justify-content:space-between;font-size:14px;color:var(--mut)}.dark .foot{color:#a9cfc4}
.row{display:flex;gap:28px}.kpis,.cards{display:grid;gap:18px}
.kpi{background:var(--soft);border-radius:14px;padding:20px 24px}
.kpi b{display:block;font:800 46px/1.05 "Inter Tight",Inter,sans-serif;color:var(--g);white-space:nowrap}
.kpi span{display:block;font-size:17px;color:var(--mut);margin-top:6px}.kpi small{display:block;font-size:17px;font-weight:600;margin:6px 0}
.dark .kpi{background:rgba(255,255,255,.08)}.dark .kpi b{color:#fff}.dark .kpi span{color:#cfe3dc}.dark .kpi small{color:var(--lime)}
.bar{display:flex;height:44px;border-radius:8px;overflow:hidden;background:#eef2f0;flex:1}
.bar i{display:flex;align-items:center;justify-content:center;font-style:normal;font-weight:700;font-size:16px;color:#fff;white-space:nowrap;overflow:hidden}
.bar i.lt,.chip.lt{color:#1d2b27}.bar.thin{height:26px}.bar.thin i{font-size:13px}
.leg{display:flex;flex-wrap:wrap;gap:8px 22px;font-size:16px;color:var(--mut)}.leg span{display:flex;align-items:center;gap:8px}
.leg span::before{content:"";width:16px;height:16px;border-radius:4px;background:var(--c);border:1px solid rgba(0,0,0,.12)}
.chip{display:inline-block;padding:3px 10px;border-radius:99px;font-size:13px;font-weight:700;color:#fff;background:var(--c);white-space:nowrap}
.chip.np{background:#fff;color:var(--mut);border:1.5px dashed #a9b5b0}
table{border-collapse:collapse;width:100%}th{font-size:14px;font-weight:600;color:var(--mut);text-align:left;padding:8px 10px;border-bottom:2px solid var(--g)}
td{padding:9px 10px;border-bottom:1px solid var(--line);vertical-align:top;font-size:17px}.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.fin td{font-size:19px;padding:12px 10px;vertical-align:middle}.fin .tot td{font-weight:700;border-top:2px solid var(--g)}
.hd{display:flex;justify-content:space-between;align-items:baseline;gap:30px}.hd h2{font-size:34px}.hd span{font-size:17px;color:var(--mut);white-space:nowrap}
.mt tr.m{cursor:pointer}.mt tr.m:hover td,.mt tr.m:focus-visible td{background:var(--soft)}
.mt tr.off td{color:var(--mut)}
.mt .cd{font:700 18px "Inter Tight",Inter,sans-serif;color:var(--g);white-space:nowrap;width:86px}
.mt .ds{font-size:16.5px;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.mt .in{font-size:14px;color:var(--mut);margin-top:3px;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden}
.mt .v{font:700 20px/1.25 "Inter Tight",Inter,sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.mt .v.t{font:500 14px/1.3 Inter,sans-serif;color:var(--mut);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.mt .u{font:400 13px Inter,sans-serif;color:var(--mut)}.mt td.rs{width:158px}.mt td.mg{width:170px}.mt td.mg .v{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.mt .rs .chip{margin-top:5px}
.ob{flex:1;display:grid;grid-template-columns:360px 1fr 120px;gap:18px 20px;align-items:center;align-content:center}
.nm{font-size:17px;font-weight:600}.nm small,.pc small{display:block;font-size:14px;font-weight:500;color:var(--mut)}
.pc{font:700 20px "Inter Tight",Inter,sans-serif;text-align:right}.pc small{font-family:Inter,sans-serif}
.pair{display:flex;flex-direction:column;gap:5px}.pair>div{display:flex;align-items:center;gap:8px}.lb{font-size:13px;color:var(--mut);width:56px;flex:none}
.alc{flex:1;display:grid;grid-template-columns:440px 1fr;gap:9px 22px;align-content:center;align-items:center}
.hb{height:26px;border-radius:5px;background:#eef2f0;position:relative}.hb i{position:absolute;left:0;top:0;bottom:0;border-radius:5px}
.hb em{position:absolute;top:50%;transform:translateY(-50%);font-style:normal;font-size:15px;font-weight:700;padding-left:10px;white-space:nowrap;color:var(--ink)}
.stages{display:grid;grid-template-columns:130px 1fr;gap:12px 20px;align-items:center;font-size:18px;font-weight:600}
.dark .hb{height:34px;background:rgba(255,255,255,.14)}.dark .hb em{color:#fff}.dark .hb em.in{color:var(--g)}
.note{font-size:17px;margin:0;color:var(--mut);border-left:4px solid var(--mint);padding:8px 14px;background:var(--soft);border-radius:0 8px 8px 0}.dark .note{background:rgba(255,255,255,.08);color:#fff}
.card{border:1px solid var(--line);border-radius:14px;padding:20px 24px}.card h3{color:var(--g);margin-bottom:8px}.card p{margin:0;font-size:18px}
.jus{flex:1;font-size:17px;overflow:hidden}.jus h3{font-size:19px;color:var(--g);margin:18px 0 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.jus h3:first-child{margin-top:0}.jus h3 span{font:500 17px Inter,sans-serif}.jus p{margin:0 0 8px;overflow-wrap:anywhere}
.fotos{flex:1;display:grid;gap:18px;min-height:0}.fotos figure{margin:0;display:flex;flex-direction:column;gap:6px;min-height:0}.fotos img{flex:1;min-height:0;width:100%;object-fit:contain;background:var(--soft);border-radius:12px;font-size:16px;color:var(--mut)}
.fotos figcaption{font-size:15px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:none}.fotos figcaption b{color:var(--g)}
ul.k{margin:0;padding-left:26px;font-size:24px;line-height:1.45}ul.k li{margin-bottom:16px}
.toc{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:11px}
.toc button{all:unset;box-sizing:border-box;cursor:pointer;background:var(--soft);border-radius:12px;padding:11px 16px;font-size:17px;line-height:1.25;font-weight:600;color:var(--g)}.toc button span{display:block;font-size:14px;font-weight:500;color:var(--mut);margin-top:3px}
.toc button:hover,.toc button:focus-visible{background:var(--lime);outline:2px solid var(--g)}
body.nosit .sit,body.nosit .sitslide{display:none!important}body:not(.nosit) .nsit{display:none!important}
#ui{position:fixed;right:18px;bottom:16px;display:flex;gap:8px;z-index:20;transition:opacity .4s}
#ui button{all:unset;cursor:pointer;min-width:20px;height:44px;border-radius:10px;background:rgba(12,40,34,.86);color:#fff;display:flex;align-items:center;justify-content:center;gap:8px;font:600 15px Inter,sans-serif;padding:0 12px}
#ui button:hover,#ui button:focus-visible{background:#0b5c50;outline:2px solid var(--lime)}
#pg{color:#fff;background:rgba(12,40,34,.86);border-radius:10px;font:600 15px Inter,sans-serif;display:grid;place-items:center;padding:0 10px;white-space:nowrap}
#bSit i{font-style:normal;width:18px;height:18px;border-radius:4px;border:2px solid #fff;display:grid;place-items:center;font-size:13px;line-height:1}#bSit[aria-pressed="true"] i{background:var(--lime);border-color:var(--lime);color:var(--g)}#bSit[aria-pressed="true"] i::before{content:"✓"}
#help{position:fixed;left:18px;top:14px;color:#fff;background:rgba(12,40,34,.86);border-radius:8px;padding:6px 12px;font-size:13px;z-index:20;transition:opacity .4s}
body.idle #ui,body.idle #help,body.clean #ui,body.clean #help{opacity:0;pointer-events:none}
#prog{position:fixed;left:0;top:0;height:4px;background:var(--mint);z-index:21;transition:width .25s}body.clean #prog{opacity:0}
.ov{position:fixed;inset:0;background:rgba(5,20,16,.72);display:none;place-items:center;z-index:30}.ov.on{display:grid}
.box{background:#fff;border-radius:16px;width:min(1100px,92vw);max-height:88vh;overflow:auto;padding:30px 36px;position:relative}
.box .x{all:unset;cursor:pointer;position:absolute;right:16px;top:12px;width:44px;height:44px;display:grid;place-items:center;font-size:26px;color:var(--mut)}
.box h3{color:var(--g);font-size:26px}.box p{font-size:19px;margin:6px 0 0}.box dl{display:grid;grid-template-columns:200px 1fr;gap:10px 18px;margin:18px 0 0;font-size:17px}.box dt{color:var(--mut);font-weight:600}.box dd{margin:0;overflow-wrap:anywhere}
@media(max-width:760px){#ui{right:8px;gap:5px}#ui button{padding:0 9px}#help,#bPdf,#bFs{display:none!important}.box dl,.toc{grid-template-columns:1fr}#s-sumario .toc{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
@page{size:1600px 900px;margin:0}
@media print{html,body{height:auto;overflow:visible;background:#fff}#ui,#prog,#help,.ov{display:none!important}#wrap{position:static}#stage{position:static;transform:none!important;box-shadow:none;height:auto;overflow:visible}.slide{position:relative;inset:auto;display:flex;height:900px;break-after:page}}`;

const SCRIPT = `(function(){
var $=function(id){return document.getElementById(id)},els=[].slice.call(document.querySelectorAll('.slide')),cur=0,body=document.body;
function vis(){var hide=body.classList.contains('nosit');return els.filter(function(e){return !hide||!e.classList.contains('sitslide')})}
function show(el,keep){var v=vis(),n=v.indexOf(el);if(n<0){n=v.findIndex(function(e){return els.indexOf(e)>=els.indexOf(el)});if(n<0)n=v.length-1}
 cur=els.indexOf(v[n]);els.forEach(function(e,k){e.classList.toggle('on',k===cur)});
 v.forEach(function(e,k){var f=e.querySelector('.foot .n');if(f)f.textContent=(k+1)+' / '+v.length});
 $('pg').textContent=(n+1)+' / '+v.length;$('prog').style.width=(n+1)/v.length*100+'%';if(!keep)try{history.replaceState(null,'','#'+v[n].id.slice(2))}catch(e){}}
function step(d){var v=vis();show(v[Math.max(0,Math.min(v.length-1,v.indexOf(els[cur])+d))])}
function sit(on){body.classList.toggle('nosit',!on);$('bSit').setAttribute('aria-pressed',on);show(els[cur],true)}
function toggleSit(){sit(body.classList.contains('nosit'))}
function fit(){$('stage').style.transform='translate(-50%,-50%) scale('+Math.min(innerWidth/1600,innerHeight/900)+')'}
addEventListener('resize',fit);fit();
var last=null;
function open(id){last=document.activeElement;$(id).classList.add('on');$(id).querySelector('.x').focus()}
function close(){var on=document.querySelector('.ov.on');if(!on)return false;on.classList.remove('on');if(last&&last.focus)last.focus();return true}
function detail(row){var t=$('g-'+row.dataset.goal);if(!t)return;$('metaBox').replaceChildren(t.content.cloneNode(true));open('ovMeta')}
function full(){if(document.fullscreenElement)document.exitFullscreen();else if(document.documentElement.requestFullscreen)document.documentElement.requestFullscreen().catch(function(){})}
function pdf(){var b=$('bPdf'),imgs=[].slice.call(document.querySelectorAll('img[data-foto]'));b.textContent='Preparando…';
 var wait=Promise.all(imgs.map(function(i){i.loading='eager';if(i.complete&&i.src)return null;return new Promise(function(r){i.onload=i.onerror=r})}));
 Promise.race([wait,new Promise(function(r){setTimeout(r,60000)})]).then(function(){b.textContent='PDF';window.print()})}
document.addEventListener('click',function(e){var g=e.target.closest('[data-go]');if(g){close();show($('s-'+g.dataset.go));return}
 if(e.target.closest('[data-close]')||e.target.classList.contains('ov')){close();return}var r=e.target.closest('tr.m');if(r)detail(r)});
$('bPrev').onclick=function(){step(-1)};$('bNext').onclick=function(){step(1)};$('bMenu').onclick=function(){open('ovMenu')};$('bFs').onclick=full;$('bSit').onclick=toggleSit;$('bPdf').onclick=pdf;
document.addEventListener('keydown',function(e){if(e.ctrlKey||e.metaKey||e.altKey)return;var k=e.key;
 if(k==='Escape'){close();return}if(document.querySelector('.ov.on'))return;
 var onButton=e.target.closest&&e.target.closest('button');
 if(k==='Enter'&&e.target.matches&&e.target.matches('tr.m')){detail(e.target);return}
 if(k==='ArrowRight'||k==='PageDown'||(k===' '&&!onButton)){e.preventDefault();step(1)}else if(k==='ArrowLeft'||k==='PageUp'){e.preventDefault();step(-1)}
 else if(k==='Home')show(els[0]);else if(k==='End')show(els[els.length-1]);
 else if(k==='m'||k==='M')open('ovMenu');else if(k==='f'||k==='F')full();else if(k==='s'||k==='S')toggleSit();else if(k==='h'||k==='H')body.classList.toggle('clean')});
var x=null;document.addEventListener('touchstart',function(e){x=e.touches[0].clientX},{passive:true});
document.addEventListener('touchend',function(e){if(x===null||document.querySelector('.ov.on'))return;var d=e.changedTouches[0].clientX-x;x=null;if(Math.abs(d)>60)step(d<0?1:-1)});
var idle;function wake(){body.classList.remove('idle');clearTimeout(idle);idle=setTimeout(function(){body.classList.add('idle')},4000)}
['mousemove','keydown','touchstart'].forEach(function(n){document.addEventListener(n,wake,{passive:true})});wake();
$('bSit').setAttribute('aria-pressed',!body.classList.contains('nosit'));show($('s-'+location.hash.slice(1))||els[0],true);
})();`;

/** Só o roteiro acima pode rodar na página: nada digitado numa meta vira código. */
export function deckContentSecurityPolicy(photoOrigin = "") {
  return [
    "default-src 'none'",
    `script-src 'sha256-${createHash("sha256").update(SCRIPT).digest("base64")}'`,
    "style-src 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    `img-src 'self' data:${photoOrigin ? ` ${photoOrigin}` : ""}`,
    "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
  ].join("; ");
}
