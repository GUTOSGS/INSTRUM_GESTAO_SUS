import { writeFileSync } from "fs";
import mammoth from "mammoth";

const inputFile = process.argv[2] || "data/DIRETRIZES_OBJETIVOS_METAS_RESULTADOS_API_REPLIT_TABELAS_1772296482778.docx";
const outputFile = process.argv[3] || "data/goals_2025.json";

function textContent(html) {
  return html.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

function parseTds(rowHtml) {
  const cells = [];
  const tdRe = /<td(?:\s[^>]*)?>[\s\S]*?<\/td>/gi;
  let m;
  while ((m = tdRe.exec(rowHtml)) !== null) {
    const tdTag = m[0];
    const colspanMatch = tdTag.match(/colspan="(\d+)"/);
    const rowspanMatch = tdTag.match(/rowspan="(\d+)"/);
    cells.push({
      text: textContent(tdTag),
      colspan: colspanMatch ? parseInt(colspanMatch[1]) : 1,
      rowspan: rowspanMatch ? parseInt(rowspanMatch[1]) : 1,
    });
  }
  return cells;
}

const OBJECTIVE_MAP = {
  "OBJETIVO 1 – APS MUNICIPAL": { directive: "ATENÇÃO BÁSICA", objectiveName: "APS MUNICIPAL" },
  "OBJETIVO 2 – SAÚDE BUCAL": { directive: "ATENÇÃO BÁSICA", objectiveName: "SAÚDE BUCAL" },
  "OBJETIVO 3 – PICS": { directive: "ATENÇÃO BÁSICA", objectiveName: "PICS" },
  "OBJETIVO 1 – SAÚDE MENTAL": { directive: "MÉDIA E ALTA COMPLEXIDADE", objectiveName: "SAÚDE MENTAL" },
  "OBJETIVO 2 – ATENDIMENTOS DE SAÚDE MENTAL": { directive: "MÉDIA E ALTA COMPLEXIDADE", objectiveName: "ATENDIMENTOS DE SAÚDE MENTAL" },
  "OBJETIVO 3 – QUALIFICAÇÃO DA SAÚDE MENTAL": { directive: "MÉDIA E ALTA COMPLEXIDADE", objectiveName: "QUALIFICAÇÃO DA SAÚDE MENTAL" },
  "OBJETIVO 4 – ATENDIMENTO ESPECIALIZADO": { directive: "MÉDIA E ALTA COMPLEXIDADE", objectiveName: "ATENDIMENTO ESPECIALIZADO" },
  "OBJETIVO 5 – REGULAÇÃO, CONTROLE, AUDITORIA": { directive: "MÉDIA E ALTA COMPLEXIDADE", objectiveName: "REGULAÇÃO, CONTROLE, AUDITORIA" },
  "OBJETIVO 6 – FISIOTERAPIA": { directive: "MÉDIA E ALTA COMPLEXIDADE", objectiveName: "FISIOTERAPIA" },
  "OBJETIVO 7 – UPA": { directive: "MÉDIA E ALTA COMPLEXIDADE", objectiveName: "UPA" },
  "OBJETIVO 8 – HOSPITAL BOM PASTOR": { directive: "MÉDIA E ALTA COMPLEXIDADE", objectiveName: "HOSPITAL BOM PASTOR" },
  "OBJETIVO 1 – QUALIFICAÇÃO DA FARMÁCIA": { directive: "ASSISTÊNCIA FARMACÊUTICA", objectiveName: "QUALIFICAÇÃO DA FARMÁCIA" },
  "OBJETIVO 1 – VIGILÂNCIA EM SAÚDE/ EPIDEMIOLÓGICA/ SITUAÇÃO DE SAÚDE": { directive: "VIGILÂNCIA EM SAÚDE", objectiveName: "VIGILÂNCIA EM SAÚDE/ EPIDEMIOLÓGICA/ SITUAÇÃO DE SAÚDE" },
  "OBJETIVO 2 – VIGILÂNCIA AMBIENTAL": { directive: "VIGILÂNCIA EM SAÚDE", objectiveName: "VIGILÂNCIA AMBIENTAL" },
  "OBJETIVO 3 – SAÚDE DO TRABALHADOR": { directive: "VIGILÂNCIA EM SAÚDE", objectiveName: "SAÚDE DO TRABALHADOR" },
  "OBJETIVO 4 – ZOONOSES": { directive: "VIGILÂNCIA EM SAÚDE", objectiveName: "ZOONOSES" },
  "OBJETIVO 5 – VIGILÂNCIA SANITÁRIA": { directive: "VIGILÂNCIA EM SAÚDE", objectiveName: "VIGILÂNCIA SANITÁRIA" },
  "OBJETIVO 1 – QUALIFICAÇÃO DO PLANEJAMENTO": { directive: "ADMINISTRAÇÃO GERAL", objectiveName: "QUALIFICAÇÃO DO PLANEJAMENTO" },
};

function findObjective(text) {
  const clean = text.replace(/^[""\u201C\u201D]+|[""\u201C\u201D]+$/g, "").replace(/[""\u201C\u201D]/g, "").trim();
  for (const [key, val] of Object.entries(OBJECTIVE_MAP)) {
    if (clean.includes(key)) return val;
  }
  return null;
}

function isHeaderRow(cells) {
  return cells.some(c =>
    ["Nº", "Descrição da Meta", "Ações", "RESULTADOS", "Q1", "Q2", "Valor", "Ano", "Meta Prevista", "Meta Plano(2022-2025)", "Meta Plano (2022-2025)"].includes(c.text)
  );
}

function isObjectiveRow(cells) {
  if (cells.length === 1 && cells[0].colspan > 1) {
    return findObjective(cells[0].text);
  }
  return null;
}

function parseDataRow(cells, pendingMeta) {
  if (pendingMeta) {
    let ci = 0;
    const action = cells[ci] ? cells[ci].text : "";
    ci++;
    const indicator = cells[ci] ? cells[ci].text : "";
    ci++;
    const baseVal = cells[ci] ? cells[ci].text : "";
    ci++;
    const baseYear = cells[ci] ? cells[ci].text : "";
    ci++;
    const baseUnit = cells[ci] ? cells[ci].text : "";
    ci++;
    const planTarget = cells[ci] ? cells[ci].text : "";
    ci++;
    const unitOfMeasure = cells[ci] ? cells[ci].text : "";

    const baseline = baseYear ? `${baseVal} (${baseYear}) - ${baseUnit}` : baseVal || "";

    return {
      row: {
        metaNo: pendingMeta.metaNo,
        metaDescription: pendingMeta.metaDesc,
        actions: action.trim(),
        monitoringIndicator: indicator.trim(),
        baselineIndicator: baseline.trim(),
        planTarget: planTarget.trim(),
        unitOfMeasure: unitOfMeasure.trim(),
      },
      newPending: pendingMeta.remaining > 1 ? { ...pendingMeta, remaining: pendingMeta.remaining - 1 } : null,
    };
  }

  let ci = 0;
  const metaNo = cells[ci] ? cells[ci].text : "";
  const rowspan = cells[ci] ? cells[ci].rowspan : 1;
  ci++;
  const metaDesc = cells[ci] ? cells[ci].text : "";
  ci++;
  const action = cells[ci] ? cells[ci].text : "";
  ci++;
  const indicator = cells[ci] ? cells[ci].text : "";
  ci++;
  const baseVal = cells[ci] ? cells[ci].text : "";
  ci++;
  const baseYear = cells[ci] ? cells[ci].text : "";
  ci++;
  const baseUnit = cells[ci] ? cells[ci].text : "";
  ci++;
  const planTarget = cells[ci] ? cells[ci].text : "";
  ci++;
  const unitOfMeasure = cells[ci] ? cells[ci].text : "";

  const baseline = baseYear ? `${baseVal} (${baseYear}) - ${baseUnit}` : baseVal || "";

  return {
    row: {
      metaNo: metaNo.trim(),
      metaDescription: metaDesc.trim(),
      actions: action.trim(),
      monitoringIndicator: indicator.trim(),
      baselineIndicator: baseline.trim(),
      planTarget: planTarget.trim(),
      unitOfMeasure: unitOfMeasure.trim(),
    },
    newPending: rowspan > 1 ? { metaNo: metaNo.trim(), metaDesc: metaDesc.trim(), remaining: rowspan - 1 } : null,
  };
}

async function main() {
  const result = await mammoth.convertToHtml({ path: inputFile });
  const html = result.value;

  const tableRe = /<table>[\s\S]*?<\/table>/gi;
  const tables = [];
  let tm;
  while ((tm = tableRe.exec(html)) !== null) {
    tables.push(tm[0]);
  }

  const allSections = [];

  for (const tableHtml of tables) {
    const rowRe = /<tr>[\s\S]*?<\/tr>/gi;
    const rawRows = [];
    let rm;
    while ((rm = rowRe.exec(tableHtml)) !== null) {
      rawRows.push(rm[0]);
    }

    if (rawRows.length === 0) continue;

    let currentObj = null;
    let currentGoals = [];
    let pendingMeta = null;
    let inHeaders = false;

    for (let i = 0; i < rawRows.length; i++) {
      const cells = parseTds(rawRows[i]);
      if (cells.length === 0) continue;

      const objMatch = isObjectiveRow(cells);
      if (objMatch) {
        if (currentObj && currentGoals.length > 0) {
          allSections.push({
            directive: currentObj.directive,
            objective: currentObj.objectiveName,
            year: 2025,
            rows: currentGoals.map((r, idx) => ({ ...r, order: idx + 1 })),
          });
        }
        currentObj = objMatch;
        currentGoals = [];
        pendingMeta = null;
        inHeaders = true;
        continue;
      }

      if (isHeaderRow(cells)) {
        inHeaders = true;
        continue;
      }

      if (inHeaders && cells.some(c => c.text === "Unidade de Medida" || c.text === "Ano")) {
        continue;
      }

      inHeaders = false;

      if (!currentObj) {
        const firstRowText = textContent(rawRows[0]);
        const obj = findObjective(firstRowText);
        if (obj) {
          currentObj = obj;
          continue;
        }
        continue;
      }

      if (cells.length < 3) continue;

      const parsed = parseDataRow(cells, pendingMeta);
      if (parsed.row.metaNo || parsed.row.actions || parsed.row.metaDescription) {
        currentGoals.push(parsed.row);
      }
      pendingMeta = parsed.newPending;
    }

    if (currentObj && currentGoals.length > 0) {
      allSections.push({
        directive: currentObj.directive,
        objective: currentObj.objectiveName,
        year: 2025,
        rows: currentGoals.map((r, idx) => ({ ...r, order: idx + 1 })),
      });
    }
  }

  console.log(`\nExtracted ${allSections.length} objective sections:`);
  let total = 0;
  for (const s of allSections) {
    console.log(`  ${s.directive} > ${s.objective}: ${s.rows.length} rows`);
    total += s.rows.length;
  }
  console.log(`Total goal rows: ${total}`);

  writeFileSync(outputFile, JSON.stringify(allSections, null, 2), "utf-8");
  console.log(`Written to ${outputFile}`);
}

main().catch(console.error);
