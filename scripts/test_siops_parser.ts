import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseSiopsReport, parseBrNumber, SiopsUnavailableError } from "../server/siops";
import { officialAspsPercent, economicCategoryTotals } from "../shared/siops";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/siops/${name}`, import.meta.url), "utf8");

assert.equal(parseBrNumber("1.234.567,89"), 1234567.89);
assert.equal(parseBrNumber("-901.509,45"), -901509.45);
assert.equal(parseBrNumber("N/A"), null);
assert.equal(parseBrNumber(""), null);

// 4º bimestre de 2026 (RDQA 2), conferido com a página do SIOPS.
const bim4 = parseSiopsReport(fixture("varginha_2026_bim4.html"));
assert.equal(bim4.municipio, "Varginha");
assert.equal(bim4.uf, "Minas Gerais");
assert.equal(bim4.ano, 2026);
assert.equal(bim4.bimestre, 4);
assert.equal(bim4.homologadoEm, "24/09/26 16:00:49");
assert.equal(bim4.receitasBase.total?.realizada, 521713926.9);
assert.equal(bim4.receitasBase.linhas.length, 12);
assert.equal(bim4.despesasAsps.linhas.length, 7);
assert.equal(bim4.despesasAsps.linhas[0].chave, "atencao_basica");
assert.equal(bim4.despesasAsps.linhas[0].liquidada, 29979077.79);
assert.equal(bim4.despesasAsps.linhas[0].correntes?.empenhada, 30516585.73);
assert.equal(bim4.despesasAsps.linhas[1].capital?.restosAPagar, 1610381.78);
assert.equal(bim4.despesasAsps.total?.empenhada, 185891880.45);
assert.deepEqual(bim4.apuracao.percentual, { empenhada: 35.63, liquidada: 30.38, paga: 29.82 });
assert.equal(bim4.apuracao.minimo, 78257089.03);
assert.deepEqual(bim4.apuracao.diferenca, { empenhada: 107634791.42, liquidada: 80255561.92, paga: 77345887.15 });
assert.deepEqual(bim4.apuracao.limiteNaoCumprido, { empenhada: 0, liquidada: 0, paga: 0 });
assert.equal(bim4.apuracao.valorAplicado.liquidada, 158512650.95);
assert.equal(officialAspsPercent(bim4), 30.38);
assert.equal(bim4.receitasAdicionais.total?.realizada, 156873656.84);
assert.equal(bim4.receitasAdicionais.linhas.find((l) => l.rotulo.startsWith("Provenientes da União"))?.realizada, 120879293.44);
assert.equal(bim4.despesasNaoComputadas.total?.empenhada, 221662602.8);
assert.equal(bim4.despesasTotais.linhas.length, 7);
assert.equal(bim4.despesasTotais.total?.empenhada, 407554483.25);
assert.equal(bim4.despesasTotais.recursosProprios?.empenhada, 197771746.31);
const cat = economicCategoryTotals(bim4);
assert.ok(Math.abs((cat.correntes.empenhada ?? 0) + (cat.capital.empenhada ?? 0) - 407554483.25) < 0.01);

// Exercício fechado (6º bimestre de 2025): vale a despesa empenhada.
const bim6 = parseSiopsReport(fixture("varginha_2025_bim6.html"));
assert.equal(bim6.ano, 2025);
assert.equal(bim6.bimestre, 6);
assert.equal(bim6.rotuloPeriodo, "Exercício de 2025");
assert.equal(officialAspsPercent(bim6), 26.78);
assert.equal(bim6.apuracao.minimo, 108759363.67);

// 2º bimestre de 2026 (RDQA 1).
const bim2 = parseSiopsReport(fixture("varginha_2026_bim2.html"));
assert.equal(bim2.ano, 2026);
assert.equal(bim2.bimestre, 2);
assert.ok((officialAspsPercent(bim2) ?? 0) > 15);

assert.throws(() => parseSiopsReport("<html><body>Nenhum dado</body></html>"), SiopsUnavailableError);

console.log("SIOPS: leitura do Anexo 12 conferida (2º e 4º bim de 2026, exercício 2025).");
