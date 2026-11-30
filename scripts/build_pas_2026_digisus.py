"""
Gera data/pas_2026.json e data/resultados_pas_2026.json a partir das fontes
oficiais da PAS 2026 de Varginha:

  - Consolidado_PAS_RDQA_2026_..._UISAR_ESSE.docx (quadros por objetivo, a
    partir da pág. 17: meta, unidade, resultados RDQA 1 e 2, justificativas
    e lista de metas que requerem validação);
  - PAS_2026_RDQA1_RDQA2_Conselho_..._DigiSUS.docx (ação do RDQA e natureza
    de cada meta: C = cumulativa, NC = não cumulativa);
  - 1_rdaq_ 2026.pdf e 2_rdqa_2026.pdf (DigiSUS, quadro 7.1: linha de base,
    meta do plano e página de cada resultado).

Uso:
  python scripts/build_pas_2026_digisus.py <pasta com os arquivos>

Requer python-docx e o utilitário pdftotext (poppler).
"""
import json
import re
import subprocess
import sys
from pathlib import Path

import docx

UNITS = r"(Número|Percentual|Proporção|Razão|Taxa|Índice|Moeda|Coeficiente)"
# Metas em que menor é melhor (DigiSUS marca 5.1.21; 1.1.12 é tempo de espera
# em dias; 2.2.27 é redução da proporção de exodontias).
LOWER_IS_BETTER = {"1.1.12", "2.2.27", "5.1.21"}


def find(folder: Path, pattern: str) -> Path:
    found = sorted(folder.glob(pattern))
    if not found:
        sys.exit(f"Arquivo não encontrado: {pattern}")
    return found[0]


def split_target(cell: str):
    parts = cell.split("\n")
    return parts[0].strip(), (parts[1].strip() if len(parts) > 1 else "")


def read_consolidado(path: Path):
    document = docx.Document(str(path))
    rows, validation = [], {}
    for table in document.tables:
        header = [c.text.strip() for c in table.rows[0].cells]
        if header[:3] == ["Meta", "Período", "Motivo"]:
            for r in table.rows[1:]:
                code, period, reason = (c.text.strip() for c in r.cells)
                periods = [p for p, label in (("Q1", "RDQA 1"), ("Q2", "RDQA 2")) if label in period]
                validation[code] = {p: reason for p in periods}
        elif header and header[0].startswith("DESCRIÇÃO") and len(header) == 6:
            for r in table.rows[1:]:
                c = [x.text.strip() for x in r.cells]
                m = re.match(r"(\d+\.\d+\.\d+)\s*\n?(.*)", c[0], re.S)
                target, unit = split_target(c[2])
                ind = re.search(r"Indicador:\s*(.*)", c[1], re.S)
                rows.append({
                    "code": m.group(1), "description": m.group(2).strip(),
                    "indicator": ind.group(1).strip() if ind else c[1],
                    "target": target, "unit": unit,
                    "Q1": c[3], "Q2": c[4], "justification": c[5],
                })
    return rows, validation


def read_conselho(path: Path):
    document = docx.Document(str(path))
    out = {}
    for table in document.tables:
        header = [c.text.strip() for c in table.rows[0].cells]
        if not (header and header[0].startswith("DESCRIÇÃO") and len(header) == 7):
            continue
        for r in table.rows[1:]:
            c = [x.text.strip() for x in r.cells]
            code = re.match(r"(\d+\.\d+\.\d+)", c[0]).group(1)
            action = c[2]
            if "Sem faixa de ação" in action and "Ação Nº" not in action:
                action = ""
            elif "Ação Nº" in action:
                action = action[action.index("Ação Nº"):]
            out[code] = {
                "action": re.sub(r"\s+", " ", action).strip(),
                "nature": "CUMULATIVA" if c[6].startswith("C ") else "NAO_CUMULATIVA",
            }
    return out


def read_pdf(path: Path):
    text = subprocess.run(["pdftotext", "-layout", str(path), "-"], capture_output=True, text=True, check=True).stdout
    objective, page, out = None, 1, {}
    for line in text.split("\n"):
        page += line.count("\f")
        m = re.search(r"OBJETIVO Nº\s*(\d+)\s*\.(\d+)", line)
        if m:
            objective = f"{m.group(1)}.{m.group(2)}"
            continue
        m = re.match(r"^\s{2,10}(\d+)\.\s+\S", line)
        if not (m and objective and re.search(UNITS, line)):
            continue
        code = f"{objective}.{m.group(1)}"
        info = {"page": page, "baseline": "", "baselineYear": "", "planTarget": ""}
        year = re.search(r"\s(20\d\d)\s{2,}", line)
        units = list(re.finditer(UNITS, line))
        if year:
            end = units[-1].start() if units[-1].start() > year.end() else len(line)
            mid = re.split(r"\s{2,}", line[year.start():end].strip())
            rest = mid[1:-1]
            info["baselineYear"] = mid[0]
            if len(rest) == 2:
                info["baseline"], info["planTarget"] = rest
            elif len(rest) == 1:
                info["planTarget"] = rest[0]
        out[code] = info
    return out


def main():
    folder = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    repo = Path(__file__).resolve().parent.parent
    consolidado, validation = read_consolidado(find(folder, "Consolidado_PAS_RDQA_2026*.docx"))
    conselho = read_conselho(find(folder, "PAS_2026_RDQA1_RDQA2_Conselho*.docx"))
    pdf1 = read_pdf(find(folder, "1_rd*2026.pdf"))
    pdf2 = read_pdf(find(folder, "2_rdqa_2026.pdf"))
    assert len(consolidado) == 330, len(consolidado)

    # Diretrizes e objetivos do app (permissões dependem deles): mesma ordem
    # dos objetivos do DigiSUS (1.1, 2.1, 2.2, 3.1 ... 6.1).
    old = json.loads((repo / "data/pas_2026.json").read_text(encoding="utf-8"))
    sections = {}
    for section in old:
        first = section["rows"][0]["code"] if section["rows"] else ""
        key = ".".join(first.split(".")[:2])
        sections[key] = {k: section[k] for k in ("directive", "directiveSlug", "objectiveCode", "objective", "year")}
        sections[key]["rows"] = []

    results = []
    for row in consolidado:
        code = row["code"]
        key = ".".join(code.split(".")[:2])
        extra = conselho[code]
        p1 = pdf1.get(code, {})
        sections[key]["rows"].append({
            "code": code,
            "description": row["description"],
            "actions": extra["action"],
            "indicator": row["indicator"],
            "sector": "",
            "baselineValue": p1.get("baseline", ""),
            "baselineYear": p1.get("baselineYear", ""),
            "baselineUnit": row["unit"],
            "planTarget": p1.get("planTarget", ""),
            "targetUnit": row["unit"],
            "target2026": row["target"],
            "nature": extra["nature"],
            "lowerIsBetter": code in LOWER_IS_BETTER,
            "validationNotes": validation.get(code, {}),
        })
        periods = {}
        for period, pdf, label in (("Q1", pdf1, "RDQA 1/2026"), ("Q2", pdf2, "RDQA 2/2026")):
            value = row[period]
            if value in ("", "Campo vazio"):
                continue  # campo vazio no DigiSUS: fica sem resultado
            page = pdf.get(code, {}).get("page")
            periods[period] = {
                "result": value,
                "justification": row["justification"],
                "pendingIssues": validation.get(code, {}).get(period, ""),
                "evidence": f"DigiSUS {label}, quadro 7.1 (PAS), p. {page}." if page else f"DigiSUS {label}, quadro 7.1 (PAS).",
            }
        results.append({**{k: sections[key][k] for k in ("directiveSlug", "objectiveCode")}, "code": code, "periods": periods})

    pas = list(sections.values())
    (repo / "data/pas_2026.json").write_text(json.dumps(pas, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (repo / "data/resultados_pas_2026.json").write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{sum(len(s['rows']) for s in pas)} metas em {len(pas)} objetivos; {sum(len(r['periods']) for r in results)} resultados.")


if __name__ == "__main__":
    main()
