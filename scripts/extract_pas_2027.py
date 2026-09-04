"""Create the application seed data from the PAS 2027 source document.

The source tables have two layouts (10 and 11 columns). This script keeps both
layouts in the same normalized shape so the application can display the PAS
matrix consistently.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import fitz

try:
    from .pas_official_actions import apply_official_action_review
except ImportError:
    from pas_official_actions import apply_official_action_review


PROJECT_ROOT = Path(__file__).resolve().parent.parent
SOURCE = PROJECT_ROOT / "attached_assets/PAS_2027-4-58_1787272350863.pdf"
OUTPUT = PROJECT_ROOT / "data/pas_2027.json"
CODE = re.compile(r"^\d+(?:\.\d+)+$")

SECTIONS = [
    (range(2, 9), "administracao-geral", "ADMINISTRAÇÃO GERAL", "OBJ1", "Qualificação do planejamento e da gestão"),
    (range(9, 16), "atencao-basica", "ATENÇÃO BÁSICA", "OBJ1", "Atenção Primária à Saúde"),
    (range(16, 20), "atencao-basica", "ATENÇÃO BÁSICA", "OBJ2", "Saúde Bucal"),
    (range(20, 22), "media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ1", "Saúde Mental"),
    (range(22, 24), "media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ2", "Atenção Especializada Ambulatorial"),
    (range(24, 26), "media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ3", "Regulação do Acesso"),
    (range(26, 27), "media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ4", "Fisioterapia"),
    (range(27, 32), "media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ5", "Unidade de Pronto Atendimento (UPA)"),
    (range(32, 35), "media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ6", "Hospital Bom Pastor"),
    (range(35, 37), "assistencia-farmaceutica", "ASSISTÊNCIA FARMACÊUTICA", "OBJ1", "Assistência Farmacêutica"),
    (range(37, 44), "vigilancia-saude", "VIGILÂNCIA EM SAÚDE", "OBJ1", "Vigilância Epidemiológica e Situação de Saúde"),
    (range(44, 47), "vigilancia-saude", "VIGILÂNCIA EM SAÚDE", "OBJ2", "Vigilância Ambiental"),
    (range(47, 49), "vigilancia-saude", "VIGILÂNCIA EM SAÚDE", "OBJ3", "Saúde do Trabalhador"),
    (range(49, 51), "vigilancia-saude", "VIGILÂNCIA EM SAÚDE", "OBJ4", "Zoonoses"),
    (range(51, 56), "vigilancia-sanitaria", "VIGILÂNCIA SANITÁRIA", "OBJ1", "Vigilância Sanitária"),
]


def clean(value: str | None) -> str:
    return " ".join((value or "").replace("\xa0", " ").split())


def append(current: str, extra: str) -> str:
    extra = clean(extra)
    if not extra:
        return current
    return f"{current} {extra}".strip()


def section_for_page(page_number: int) -> tuple[str, str, str, str] | None:
    for pages, slug, directive, objective_code, objective in SECTIONS:
        if page_number in pages:
            return slug, directive, objective_code, objective
    return None


def blank_row(columns: int) -> dict[str, str]:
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
        "_columns": str(columns),
    }


def parse_row(values: list[str | None], columns: int) -> dict[str, str]:
    values = [clean(value) for value in values]
    row = blank_row(columns)
    row["code"] = values[0] if values else ""

    if columns == 10:
        fields = (
            "description",
            "indicator",
            "sector",
            "baselineYear",
            "baselineUnit",
            "planTarget",
            "targetUnit",
            "target2026",
            "target2027",
        )
        for field, value in zip(fields, values[1:]):
            row[field] = value
    elif columns == 11 and values[10]:
        fields = (
            "description",
            "actions",
            "indicator",
            "baselineValue",
            "baselineYear",
            "baselineUnit",
            "planTarget",
            "targetUnit",
            "target2026",
            "target2027",
        )
        for field, value in zip(fields, values[1:]):
            row[field] = value
    elif columns in (10, 11):
        fields = (
            "description",
            "indicator",
            "baselineValue",
            "baselineYear",
            "baselineUnit",
            "planTarget",
            "targetUnit",
            "target2026",
            "target2027",
        )
        for field, value in zip(fields, values[1:10]):
            row[field] = value
    else:
        # The UPA pages use wide, merged table cells. Their stable columns are
        # the code/description/action at the start and the plan/annual targets
        # at the end; the cells between them vary by page.
        row["description"] = values[1] if len(values) > 1 else ""
        row["actions"] = " ".join(value for value in values[2:5] if value)
        row["indicator"] = values[2] if len(values) > 2 else ""
        row["target2026"] = values[-2] if len(values) >= 2 else ""
        row["target2027"] = values[-1] if values else ""
        row["targetUnit"] = values[-3] if len(values) >= 3 else ""
        row["planTarget"] = values[-4] if len(values) >= 4 else ""

        middle = values[3:-4]
        year_index = next(
            (index for index, value in enumerate(middle) if re.fullmatch(r"20\d{2}", value)),
            None,
        )
        if year_index is not None:
            row["baselineYear"] = middle[year_index]
            row["baselineValue"] = next(
                (value for value in reversed(middle[:year_index]) if value),
                "",
            )
            row["baselineUnit"] = next(
                (value for value in middle[year_index + 1 :] if value),
                "",
            )
    return row


def merge_continuation(previous: dict[str, str], row: dict[str, str]) -> None:
    for key, value in row.items():
        if key in {"code", "_columns"} or not value:
            continue
        previous[key] = append(previous[key], value)


def main() -> None:
    doc = fitz.open(SOURCE)
    grouped: dict[tuple[str, str], dict[str, object]] = {}
    current: dict[tuple[str, str], dict[str, str] | None] = {}

    for page_number, page in enumerate(doc, start=1):
        section = section_for_page(page_number)
        if section is None:
            continue
        slug, directive, objective_code, objective = section
        key = (slug, objective_code)
        if key not in grouped:
            grouped[key] = {
                "directive": directive,
                "directiveSlug": slug,
                "objectiveCode": objective_code,
                "objective": objective,
                "year": 2027,
                "rows": [],
            }
            current[key] = None

        tables = page.find_tables().tables
        for table in tables:
            extracted = table.extract()
            if not extracted:
                continue
            columns = len(extracted[0])
            if columns < 10:
                continue

            for values in extracted:
                normalized_values = [clean(value) for value in values]
                if any(
                    marker in value.lower()
                    for value in normalized_values
                    for marker in ("descrição da meta", "meta 2026", "meta prevista")
                ):
                    current[key] = None
                    continue
                row = parse_row(values, columns)
                if row["code"] in {"1.1.91.1.10", "1.1.9 1.1.10"}:
                    row.pop("_columns", None)
                    grouped[key]["rows"].append(row)
                    current[key] = row
                elif CODE.fullmatch(row["code"]):
                    row.pop("_columns", None)
                    grouped[key]["rows"].append(row)
                    current[key] = row
                elif current[key] is not None and any(row.values()):
                    has_measurement = bool(
                        row["indicator"]
                        and row["baselineYear"]
                        and row["target2026"]
                    )
                    if has_measurement:
                        row.pop("_columns", None)
                        row["code"] = current[key]["code"]
                        row["description"] = (
                            row["description"] or current[key]["description"]
                        )
                        grouped[key]["rows"].append(row)
                        current[key] = row
                    else:
                        merge_continuation(current[key], row)

    output = list(grouped.values())
    for section in output:
        section["rows"] = [
            row for row in section["rows"] if row["description"] or row["indicator"]
        ]

    # Page boundaries in this PDF can place a code in the neighboring section.
    # Reassign by the official numbering before applying reviewed decompositions.
    section_by_prefix = {
        "1.1": ("administracao-geral", "OBJ1"),
        "2.1": ("atencao-basica", "OBJ1"),
        "2.2": ("atencao-basica", "OBJ2"),
        "3.1": ("media-alta-complexidade", "OBJ1"),
        "3.2": ("media-alta-complexidade", "OBJ2"),
        "3.3": ("media-alta-complexidade", "OBJ3"),
        "3.4": ("media-alta-complexidade", "OBJ4"),
        "3.5": ("media-alta-complexidade", "OBJ5"),
        "3.6": ("media-alta-complexidade", "OBJ6"),
        "4.1": ("assistencia-farmaceutica", "OBJ1"),
        "5.1": ("vigilancia-saude", "OBJ1"),
        "5.2": ("vigilancia-saude", "OBJ2"),
        "5.3": ("vigilancia-saude", "OBJ3"),
        "5.4": ("vigilancia-saude", "OBJ4"),
        "6.1": ("vigilancia-sanitaria", "OBJ1"),
    }
    destinations = {
        (section["directiveSlug"], section["objectiveCode"]): section
        for section in output
    }
    regrouped = {key: [] for key in destinations}
    for section in output:
        for row in section["rows"]:
            destination = section_by_prefix.get(".".join(row["code"].split(".")[:2]))
            if destination in regrouped:
                regrouped[destination].append(row)
    for key, section in destinations.items():
        section["rows"] = regrouped[key]

    apply_official_action_review(output, 2027)
    OUTPUT.write_text(
        json.dumps(output, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(f"Wrote {sum(len(section['rows']) for section in output)} PAS rows across {len(output)} objectives.")


if __name__ == "__main__":
    main()