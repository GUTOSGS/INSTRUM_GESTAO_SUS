import { readFileSync } from "fs";
import path from "path";
import assert from "node:assert/strict";
import { classifyGoal, parseNumber, isProgrammed, natureFor } from "../shared/goal-classification";

const s = (input: Parameters<typeof classifyGoal>[0]) => classifyGoal(input).situation;

// Leitura de números no formato brasileiro e com símbolos.
assert.equal(parseNumber("80%"), 80);
assert.equal(parseNumber("1.234,5"), 1234.5);
assert.equal(parseNumber("1.00"), 1);
assert.equal(parseNumber("≥1"), 1);
assert.equal(parseNumber("abaixo de 20%"), 20);
assert.equal(parseNumber("Sem apuração"), null);

// Programação.
assert.equal(isProgrammed("0"), false);
assert.equal(isProgrammed(""), false);
assert.equal(isProgrammed("-"), false);
assert.equal(isProgrammed("Não programada"), false);
assert.equal(isProgrammed("80%"), true);
assert.equal(isProgrammed("baseline"), true);

// Natureza.
assert.equal(natureFor("Número", "Número de capacitações realizadas"), "CUMULATIVA");
assert.equal(natureFor("Percentual", ""), "NAO_CUMULATIVA");
assert.equal(natureFor("situação (0–1)", ""), "NAO_CUMULATIVA");
assert.equal(natureFor("Número", "Situação de implantação do serviço"), "NAO_CUMULATIVA");

// Não cumulativa: compara direto com a meta anual.
assert.equal(s({ unit: "%", target: "80%", result: "80", period: "Q1" }), "ATINGIDA");
assert.equal(s({ unit: "%", target: "80%", result: "79,9%", period: "Q1" }), "NAO_ATINGIDA");
// Cumulativa: meta anual ÷ 3 no quadrimestre, meta cheia no RAG.
assert.equal(s({ unit: "Número", target: "12", result: "4", period: "Q2" }), "ATINGIDA");
assert.equal(s({ unit: "Número", target: "12", result: "3", period: "Q2" }), "NAO_ATINGIDA");
assert.equal(s({ unit: "Número", target: "12", result: "4", period: "RAG" }), "NAO_ATINGIDA");
assert.equal(classifyGoal({ unit: "Número", target: "12", result: "4", period: "Q1" }).parameter, 4);
// Menor é melhor.
assert.equal(s({ code: "5.1.6", indicator: "% de abandono de casos", unit: "%", target: "30%", result: "25", period: "Q1" }), "ATINGIDA");
assert.equal(s({ code: "5.1.6", indicator: "% de abandono de casos", unit: "%", target: "30%", result: "35", period: "Q1" }), "NAO_ATINGIDA");
assert.equal(s({ code: "5.1.6", indicator: "% de contatos analisados", unit: "%", target: "50%", result: "60", period: "Q1" }), "ATINGIDA");
assert.equal(s({ code: "2.2.27", unit: "Percentual", target: "abaixo de 20%", result: "15%", period: "Q1" }), "ATINGIDA");
// Zero continua número.
assert.equal(s({ unit: "Número", target: "3", result: "0", period: "Q1" }), "NAO_ATINGIDA");
// Situações sem número.
assert.equal(s({ unit: "%", target: "80%", result: "", period: "Q1" }), "SEM_RESULTADO");
assert.equal(s({ unit: "%", target: "80%", result: "Sem apuração", period: "Q1" }), "SEM_APURACAO");
assert.equal(s({ unit: "%", target: "80%", result: "Sem apuração", justification: "Não houve casos do agravo no período; NSA", period: "Q1" }), "POSSIVEL_NSA");
assert.equal(s({ unit: "%", target: "80%", result: "NSA", period: "Q1" }), "POSSIVEL_NSA");
// Requer validação: meta sem número ou resultado misturado com texto.
assert.equal(s({ unit: "Número", target: "baseline", result: "12", period: "Q1" }), "REQUER_VALIDACAO");
assert.equal(s({ unit: "Número", target: "3", result: "2 capacitações e 1 oficina em andamento", period: "Q1" }), "REQUER_VALIDACAO");
// Não programada.
assert.equal(s({ unit: "Número", target: "0", result: "1", period: "Q1" }), null);

// Regras cadastradas na meta têm prioridade sobre as automáticas.
assert.equal(s({ unit: "Número", target: "1", result: "1", nature: "NAO_CUMULATIVA", period: "Q1" }), "ATINGIDA");
assert.equal(classifyGoal({ unit: "Número", target: "1", result: "1", nature: "NAO_CUMULATIVA", period: "Q1" }).parameter, 1);
assert.equal(s({ unit: "Percentual", target: "30", result: "0", lowerIsBetter: 1, period: "Q1" }), "ATINGIDA");
assert.equal(s({ code: "1.1.12", unit: "Número", target: "27", result: "40", lowerIsBetter: 0, period: "Q1" }), "ATINGIDA");
assert.equal(s({ unit: "Percentual", target: "60", result: "60", validationNote: "Ação e indicador divergem", period: "Q1" }), "REQUER_VALIDACAO");
assert.equal(s({ unit: "Percentual", target: "60", result: "Sem Apuração", validationNote: "x", period: "Q1" }), "SEM_APURACAO");

// Os dados de 2026 reproduzem o resumo do Consolidado PAS 2026 (4.1 ajustado em 30/12/2026).
{
  const pas = JSON.parse(readFileSync(path.resolve("data/pas_2026.json"), "utf-8"));
  const results = JSON.parse(readFileSync(path.resolve("data/resultados_pas_2026.json"), "utf-8"));
  const byCode = new Map<string, any>(results.map((item: any) => [item.code, item]));
  const totals: Record<string, Record<string, number>> = { Q1: {}, Q2: {} };
  let rows = 0;
  for (const section of pas) {
    for (const row of section.rows) {
      rows++;
      for (const period of ["Q1", "Q2"] as const) {
        const data = byCode.get(row.code)?.periods?.[period];
        const c = classifyGoal({
          code: row.code, indicator: row.indicator, unit: row.targetUnit, target: row.target2026,
          result: data?.result, justification: data?.justification, period,
          nature: row.nature, lowerIsBetter: row.lowerIsBetter, validationNote: row.validationNotes?.[period],
        });
        const key = c.programmed ? c.situation! : "NAO_PROGRAMADA";
        totals[period][key] = (totals[period][key] || 0) + 1;
      }
    }
  }
  assert.equal(rows, 330);
  assert.deepEqual(totals.Q1, { ATINGIDA: 131, NAO_ATINGIDA: 133, SEM_APURACAO: 15, POSSIVEL_NSA: 9, REQUER_VALIDACAO: 15, NAO_PROGRAMADA: 27 });
  assert.deepEqual(totals.Q2, { ATINGIDA: 138, NAO_ATINGIDA: 106, SEM_APURACAO: 30, POSSIVEL_NSA: 8, SEM_RESULTADO: 9, REQUER_VALIDACAO: 12, NAO_PROGRAMADA: 27 });
}

console.log("test_goal_classification: OK");
