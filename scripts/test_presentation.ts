import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildDeckHtml, countPeriod, deckContentSecurityPolicy, paginate, splitText, type DeckInput } from "../server/presentation-html";
import type { DashboardGoal, DashboardPeriod } from "../server/dashboard";
import type { Situation } from "../shared/goal-classification";
import { parseSiopsReport } from "../server/siops";

const cell = (situation: Situation | null, result = "1", hidden = false) =>
  ({ result, situation, parameter: null, justification: "", updatedAt: null, hidden });
const goal = (id: number, over: Partial<DashboardGoal> = {}, situation: Situation | null = "ATINGIDA"): DashboardGoal => ({
  id, code: `1.1.${id}`, description: `Meta ${id}`, indicator: "Indicador", unit: "Número", target: "1", sector: "", programmed: true,
  nature: "NAO_CUMULATIVA", lowerIsBetter: false, directiveId: 1, directiveLabel: "Diretriz 1", directiveName: "Gestão", directiveNumber: 1,
  objectiveId: 10, objectiveLabel: "1.1", objectiveName: "Planejamento", objectiveCode: "OBJ1", objectiveStatus: "FINALIZED",
  periods: { Q1: cell("NAO_ATINGIDA", "0"), Q2: cell(situation), Q3: cell(null, "", true), RAG: cell(null, "", true) }, ...over,
});
const deck = (period: DashboardPeriod, goals: DashboardGoal[], over: Partial<DeckInput> = {}) => buildDeckHtml({
  year: 2026, period, goals, followUps: new Map(), notes: new Map(), photos: [], finance: null, preview: false,
  showSituation: true, showJustifications: true, generatedAt: new Date("2026-12-30T12:00:00Z"), ...over,
});

const goals = [goal(1), goal(2, {}, "NAO_ATINGIDA"), goal(3, { programmed: false }), ...Array.from({ length: 7 }, (_, i) => goal(i + 4))];
const count = countPeriod(goals, "Q2");
assert.deepEqual([count.total, count.programmed, count.by.ATINGIDA, count.by.NAO_ATINGIDA, count.pending], [10, 9, 8, 1, 0]);
assert.equal(countPeriod(goals, "Q3").pending, 9);

const rdqa = deck("Q2", goals);
assert.match(rdqa, /8 metas \(88,9%\) atingiram o parâmetro no RDQA 2; eram 0 no RDQA 1/);
assert.match(rdqa, /metas 1 a 8 de 10/);
assert.match(rdqa, /metas 9 a 10 de 10/);
assert.ok(!rdqa.includes("RDQA 3"), "não mostra período posterior");
assert.ok(!rdqa.includes("PRÉVIA") && deck("Q2", goals, { preview: true }).includes("PRÉVIA"));
assert.match(deck("Q2", goals, { showSituation: false }), /<body class="nosit">/);

// Período oculto não vira zero nem "Sem resultado", e não entra na comparação
const hidden = deck("Q3", goals);
assert.match(hidden, /Em preenchimento/);
assert.ok(!hidden.includes("eram 8 no RDQA 2"));
assert.match(deck("RAG", goals.map((item) => ({ ...item, periods: { ...item.periods, RAG: cell("ATINGIDA", "3") } }))), /Relatório Anual de Gestão 2026/);

// O que é digitado nas metas não vira código, nem com cifrão
const attack = '<script>alert(1)</script><img src=x onerror=alert(1)>"\' $& $1';
const unsafe = deck("Q2", [goal(1, { description: attack, target: attack, objectiveName: attack, periods: { ...goal(1).periods, Q2: cell("ATINGIDA", attack) } })], {
  followUps: new Map([[1, { justification: attack, actionsDone: attack, pendingIssues: "", nextSteps: "", evidence: attack }]]),
  notes: new Map([[10, attack]]), photos: [{ id: 5, goalId: 1, caption: attack }],
});
assert.equal(unsafe.match(/<script/g)?.length, 1);
assert.ok(!unsafe.includes("<img src=x"));
assert.match(unsafe, /src="\/api\/anexos\/5"/);
assert.match(deckContentSecurityPolicy(), /script-src 'sha256-[^']+';/);

// Textos longos se dividem sem perder conteúdo
const long = Array.from({ length: 300 }, (_, i) => `Frase número ${i}.`).join(" ");
const parts = splitText(long, 10, 100);
assert.ok(parts.length > 3 && parts.every((part) => part.length <= 1000));
assert.equal(parts.join(" "), long);
assert.deepEqual(splitText("a".repeat(25), 1, 10).map((part) => part.length), [10, 10, 5]);
assert.deepEqual(splitText("um\n\ndois\ntrês", 2, 100), ["um\ndois", "três"]);
assert.deepEqual(paginate([3, 3, 3, 9, 1], (x) => x, 6), [[3, 3], [3], [9], [1]]);

// Financeiro: usa o Anexo 12 e avisa quando o bimestre é anterior ao fim do período
const report = parseSiopsReport(readFileSync("scripts/fixtures/siops/varginha_2026_bim4.html", "utf-8"));
const withFinance = deck("Q2", goals, { finance: report });
assert.match(withFinance, /Até agosto, a saúde liquidou R\$\s337,26\smi/);
assert.match(withFinance, /30,38%/);
assert.ok(!withFinance.includes("ainda não estava disponível"));
assert.match(deck("Q3", goals, { finance: report }), /vão até agosto/);

console.log("test_presentation: OK");
