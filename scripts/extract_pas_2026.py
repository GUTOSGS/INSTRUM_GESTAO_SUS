"""Normalize the PAS 2026 DOCX tables into the application's seed format."""

from __future__ import annotations

import json
import re
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

try:
    from .pas_official_actions import apply_official_action_review
except ImportError:
    from pas_official_actions import apply_official_action_review


PROJECT_ROOT = Path(__file__).resolve().parent.parent
SOURCE = PROJECT_ROOT / "attached_assets/pas_varginha_2026_final_1787273820792.docx"
OUTPUT = PROJECT_ROOT / "data/pas_2026.json"
NAMESPACE = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
CODE = re.compile(r"^\d+(?:\.\d+)+$")

SECTIONS = [
    (range(0, 2), "administracao-geral", "ADMINISTRAÇÃO GERAL", "OBJ1", "Qualificação do planejamento e da gestão"),
    (range(2, 3), "atencao-basica", "ATENÇÃO BÁSICA", "OBJ1", "Atenção Primária à Saúde"),
    (range(3, 4), "atencao-basica", "ATENÇÃO BÁSICA", "OBJ2", "Saúde Bucal"),
    (range(4, 5), "media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ1", "Saúde Mental"),
    (range(5, 6), "media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ2", "Atenção Especializada Ambulatorial"),
    (range(6, 7), "media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ3", "Regulação do Acesso"),
    (range(7, 8), "media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ4", "Fisioterapia"),
    (range(8, 9), "media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ5", "Unidade de Pronto Atendimento (UPA)"),
    (range(9, 10), "media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ6", "Hospital Bom Pastor"),
    (range(10, 11), "assistencia-farmaceutica", "ASSISTÊNCIA FARMACÊUTICA", "OBJ1", "Assistência Farmacêutica"),
    (range(11, 12), "vigilancia-saude", "VIGILÂNCIA EM SAÚDE", "OBJ1", "Vigilância Epidemiológica e Situação de Saúde"),
    (range(12, 13), "vigilancia-saude", "VIGILÂNCIA EM SAÚDE", "OBJ2", "Vigilância Ambiental"),
    (range(13, 14), "vigilancia-saude", "VIGILÂNCIA EM SAÚDE", "OBJ3", "Saúde do Trabalhador"),
    (range(14, 15), "vigilancia-saude", "VIGILÂNCIA EM SAÚDE", "OBJ4", "Zoonoses"),
    (range(15, 16), "vigilancia-sanitaria", "VIGILÂNCIA SANITÁRIA", "OBJ1", "Vigilância Sanitária"),
]


def clean(value: str) -> str:
    return " ".join(value.replace("\xa0", " ").split())


def cell_text(cell: ET.Element) -> str:
    return clean("".join(cell.itertext()))


def empty_row() -> dict[str, str]:
    return {
        "code": "",
        "description": "",
        "actions": "",
        "indicator": "",
        "sector": "",
        "baselineValue": "",
        "baselineYear": "",
        "baselineUnit": "",
        "planTarget": "",
        "targetUnit": "",
        "target2026": "",
        "target2027": "",
    }


def parse_row(values: list[str]) -> dict[str, str]:
    row = empty_row()
    row["code"] = values[0] if values else ""
    if len(values) == 9:
        fields = (
            "description", "indicator", "baselineValue", "baselineYear",
            "baselineUnit", "planTarget", "targetUnit", "target2026",
        )
    else:
        fields = (
            "description", "actions", "indicator", "baselineValue",
            "baselineYear", "baselineUnit", "planTarget", "targetUnit",
            "target2026",
        )
    for field, value in zip(fields, values[1:]):
        row[field] = value
    return row


def merge(previous: dict[str, str], row: dict[str, str]) -> None:
    for key, value in row.items():
        if key == "code" or not value:
            continue
        previous[key] = f"{previous[key]} {value}".strip()


def section_for_table(table_index: int) -> tuple[str, str, str, str] | None:
    for indexes, slug, directive, objective_code, objective in SECTIONS:
        if table_index in indexes:
            return slug, directive, objective_code, objective
    return None


def main() -> None:
    with ZipFile(SOURCE) as archive:
        root = ET.fromstring(archive.read("word/document.xml"))

    output: list[dict[str, object]] = []
    for table_index, table in enumerate(root.findall(".//w:tbl", NAMESPACE)):
        section = section_for_table(table_index)
        if section is None:
            continue
        slug, directive, objective_code, objective = section
        key = f"{slug}:{objective_code}"
        current: dict[str, str] | None = None

        existing = next((item for item in output if item["key"] == key), None)
        if existing is None:
            existing = {
                "key": key,
                "directive": directive,
                "directiveSlug": slug,
                "objectiveCode": objective_code,
                "objective": objective,
                "year": 2026,
                "rows": [],
            }
            output.append(existing)

        rows = existing["rows"]
        assert isinstance(rows, list)
        for tr in table.findall("./w:tr", NAMESPACE):
            values = [cell_text(cell) for cell in tr.findall("./w:tc", NAMESPACE)]
            if not values:
                continue
            row = parse_row(values)
            if row["code"] in {"1.1.91.1.10", "1.1.9 1.1.10"}:
                rows.append(row)
                current = row
            elif CODE.fullmatch(row["code"]):
                rows.append(row)
                current = row
            elif current is not None and any(values[1:]):
                has_measurement = bool(
                    row["indicator"]
                    and row["baselineYear"]
                    and row["target2026"]
                )
                if has_measurement:
                    row["code"] = current["code"]
                    row["description"] = row["description"] or current["description"]
                    rows.append(row)
                    current = row
                else:
                    merge(current, row)

    for section in output:
        section.pop("key", None)
        section["rows"] = [
            row for row in section["rows"]
            if row["description"] or row["indicator"]
        ]

    apply_official_action_review(output, 2026)
    OUTPUT.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    total = sum(len(section["rows"]) for section in output)
    print(f"Wrote {total} PAS 2026 rows across {len(output)} objectives.")


if __name__ == "__main__":
    main()