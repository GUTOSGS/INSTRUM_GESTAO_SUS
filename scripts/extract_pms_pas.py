"""Build PAS datasets from the approved Municipal Health Plan matrix.

The PDF has no dedicated action column. A numbered list inside its monitoring
cell therefore cannot be safely turned into separate action/indicator records:
those cases are written to the review file instead of being inferred.
"""

from __future__ import annotations

import json
import re
from collections import OrderedDict
from pathlib import Path

import fitz


SOURCE = Path(
    "attached_assets/plano_saude_2026_20260821091602_1787314754005.pdf"
)
OUTPUTS = {
    2026: Path("data/pas_2026.json"),
    2027: Path("data/pas_2027.json"),
}
REVIEW_OUTPUT = Path("data/pas_extraction_review.json")

CODE = re.compile(r"^\d+(?:\.\d+)+$")
ACTION_MARKER = re.compile(r"(?:^|\s)(?:[1-9]|[1-9]\d)\s*[.\-–]\s*\S")
ANNUAL_VALUE_SEQUENCE = re.compile(
    r"(?:^|\s)[><≥≤=]*\d+(?:[.,]\d+)?%?\s+[><≥≤=]*\d+(?:[.,]\d+)?%?(?:$|\s)"
)
HEADER_WORDS = (
    "descrição da meta",
    "indicador para monitoramento",
    "indicador (linha-base)",
    "meta prevista",
    "unidade de medida",
)
BOUNDARY_WORDS = (
    "diretriz nº",
    "diretriz n°",
    "objetivo nº",
    "objetivo n°",
    "objetivo no",
)

# The plan uses official Directive/Objective numbering while the application
# keeps its established access-control taxonomy.
SECTIONS = {
    (1, 1): ("administracao-geral", "ADMINISTRAÇÃO GERAL", "OBJ1", "Qualificação do planejamento e da gestão"),
    (2, 1): ("atencao-basica", "ATENÇÃO BÁSICA", "OBJ1", "Atenção Primária à Saúde"),
    (2, 2): ("atencao-basica", "ATENÇÃO BÁSICA", "OBJ2", "Saúde Bucal"),
    (3, 1): ("media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ1", "Saúde Mental"),
    (3, 2): ("media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ2", "Atenção Especializada Ambulatorial"),
    (3, 3): ("media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ3", "Regulação do Acesso"),
    (3, 4): ("media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ4", "Fisioterapia"),
    (3, 5): ("media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ5", "Unidade de Pronto Atendimento (UPA)"),
    (3, 6): ("media-alta-complexidade", "MÉDIA E ALTA COMPLEXIDADE", "OBJ6", "Hospital Bom Pastor"),
    (4, 1): ("assistencia-farmaceutica", "ASSISTÊNCIA FARMACÊUTICA", "OBJ1", "Assistência Farmacêutica"),
    (5, 1): ("vigilancia-saude", "VIGILÂNCIA EM SAÚDE", "OBJ1", "Vigilância Epidemiológica e Situação de Saúde"),
    (5, 2): ("vigilancia-saude", "VIGILÂNCIA EM SAÚDE", "OBJ2", "Vigilância Ambiental"),
    (5, 3): ("vigilancia-saude", "VIGILÂNCIA EM SAÚDE", "OBJ3", "Saúde do Trabalhador"),
    (5, 4): ("vigilancia-saude", "VIGILÂNCIA EM SAÚDE", "OBJ4", "Zoonoses"),
    (6, 1): ("vigilancia-sanitaria", "VIGILÂNCIA SANITÁRIA", "OBJ1", "Vigilância Sanitária"),
}

# This row is intentionally present in the source only to preserve its
# original numbering; it is not a municipal-health monitoring commitment.
NON_MONITORING_CODES = {"3.5.5"}


def clean(value: str | None) -> str:
    """Normalize PDF whitespace without changing the source wording."""
    return " ".join((value or "").replace("\xa0", " ").split())


def append(current: str, extra: str) -> str:
    return f"{current} {extra}".strip() if extra else current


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


def section_from_code(code: str) -> tuple[int, int] | None:
    parts = code.split(".")
    if len(parts) < 3:
        return None
    key = (int(parts[0]), int(parts[1]))
    return key if key in SECTIONS else None


def is_header(cells: list[str]) -> bool:
    content = " ".join(cells).lower()
    return any(word in content for word in HEADER_WORDS)


def is_boundary(cells: list[str]) -> bool:
    content = " ".join(cells).lower()
    return is_header(cells) or any(word in content for word in BOUNDARY_WORDS)


def find_code(cells: list[str]) -> tuple[int, str] | None:
    for index, value in enumerate(cells):
        if CODE.fullmatch(value) and section_from_code(value):
            return index, value
    return None


def parse_goal(cells: list[str], code_index: int, code: str) -> dict[str, str]:
    """Read a table row after its goal-number cell.

    The source uses 12, 14, and 16-column variants. In each variant, the
    fields immediately after the code follow the same matrix order.
    """
    values = cells[code_index + 1 :]
    while values and not values[-1]:
        values.pop()
    row = empty_row()
    row["code"] = code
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
    for field, value in zip(fields, values):
        row[field] = value
    return row


def merge_continuation(
    previous: dict[str, str],
    cells: list[str],
    code_index: int,
) -> None:
    """Join only same-column text that the PDF wrapped onto a visual row."""
    values = cells[code_index + 1 :]
    if values:
        previous["description"] = append(previous["description"], values[0])
    if len(values) > 1:
        previous["indicator"] = append(previous["indicator"], values[1])


def has_explicit_action_list(row: dict[str, str]) -> bool:
    """A marker in the only monitoring cell needs human review, not guessing."""
    return bool(ACTION_MARKER.search(row["indicator"]))


def review_entry(row: dict[str, str], reason: str | None = None) -> dict[str, str]:
    return {
        "code": row["code"],
        "description": row["description"],
        "sourceMonitoringText": row["indicator"],
        "reason": reason or (
            "A meta contém etapas numeradas no único campo de monitoramento; "
            "o PDF não separa ação e indicador em células ou colunas distintas."
        ),
    }


def validate_grouped_rows(
    grouped: OrderedDict[tuple[int, int], list[dict[str, str]]],
) -> None:
    """Reject incomplete, concatenated, or ambiguous active monitoring rows."""
    problems: list[str] = []
    all_rows = [row for rows in grouped.values() for row in rows]
    seen_identities: set[tuple[str, str, str]] = set()
    for row in all_rows:
        label = row["code"]
        for field, label_text in (
            ("description", "descrição da meta"),
            ("indicator", "indicador"),
            ("baselineValue", "valor da linha-base"),
            ("baselineYear", "ano da linha-base"),
            ("baselineUnit", "unidade da linha-base"),
            ("planTarget", "meta do plano"),
            ("targetUnit", "unidade da meta"),
            ("target2026", "meta anual de 2026"),
            ("target2027", "meta anual de 2027"),
        ):
            if not row[field]:
                problems.append(f"{label}: {label_text} ausente")
        if has_explicit_action_list(row):
            problems.append(
                f"{label}: etapas numeradas sem separação confiável de ação e indicador"
            )
        if ACTION_MARKER.search(row["actions"]):
            problems.append(f"{label}: ações numeradas foram concatenadas")
        for field in ("target2026", "target2027", "baselineYear"):
            if ANNUAL_VALUE_SEQUENCE.search(row[field]):
                problems.append(f"{label}: {field} contém valores concatenados")
        identity = (row["description"], row["actions"], row["indicator"])
        if identity in seen_identities:
            problems.append(f"{label}: identidade de monitoramento duplicada")
        seen_identities.add(identity)

    if problems:
        raise ValueError("PMS extraction validation failed:\n- " + "\n- ".join(problems))


def extract_with_review() -> tuple[
    OrderedDict[tuple[int, int], list[dict[str, str]]], list[dict[str, str]]
]:
    if not SOURCE.exists():
        raise FileNotFoundError(f"Official PMS source not found: {SOURCE}")

    grouped: OrderedDict[tuple[int, int], list[dict[str, str]]] = OrderedDict(
        (section, []) for section in SECTIONS
    )
    current: tuple[dict[str, str], int, tuple[int, int]] | None = None

    document = fitz.open(SOURCE)
    for page in document:
        for table in page.find_tables().tables:
            # Each extracted table has its own header and section context.
            # Never let a footer/header from one table become a continuation
            # of the last goal in a different table.
            current = None
            for raw_cells in table.extract():
                cells = [clean(value) for value in raw_cells]
                found = find_code(cells)
                if found:
                    code_index, code = found
                    section = section_from_code(code)
                    assert section is not None
                    row = parse_goal(cells, code_index, code)
                    grouped[section].append(row)
                    current = (row, code_index, section)
                elif is_boundary(cells):
                    current = None
                elif current is not None:
                    previous, code_index, _section = current
                    if any(cells[code_index + 1 :]):
                        merge_continuation(previous, cells, code_index)

    review: list[dict[str, str]] = []
    for section, rows in grouped.items():
        identity_counts: dict[tuple[str, str, str], int] = {}
        for row in rows:
            identity = (row["description"], row["actions"], row["indicator"])
            identity_counts[identity] = identity_counts.get(identity, 0) + 1
        active_rows: list[dict[str, str]] = []
        for row in rows:
            if row["code"] in NON_MONITORING_CODES:
                continue
            if has_explicit_action_list(row):
                review.append(review_entry(row))
                continue
            identity = (row["description"], row["actions"], row["indicator"])
            if identity_counts[identity] > 1:
                review.append(
                    review_entry(
                        row,
                        "A identidade descrição da meta + ação + indicador se repete "
                        "no PDF; a associação de resultados não é inequívoca.",
                    )
                )
                continue
            active_rows.append(row)
        grouped[section] = active_rows

    validate_grouped_rows(grouped)
    return grouped, review


def extract() -> OrderedDict[tuple[int, int], list[dict[str, str]]]:
    """Compatibility wrapper used by regression tests and data validation."""
    grouped, _review = extract_with_review()
    return grouped


def build_dataset(
    year: int, grouped: OrderedDict[tuple[int, int], list[dict[str, str]]]
) -> list[dict[str, object]]:
    dataset: list[dict[str, object]] = []
    for key, (slug, directive, objective_code, objective) in SECTIONS.items():
        dataset.append(
            {
                "directive": directive,
                "directiveSlug": slug,
                "objectiveCode": objective_code,
                "objective": objective,
                "year": year,
                "rows": grouped[key],
            }
        )
    return dataset


def main() -> None:
    grouped, review = extract_with_review()
    for year, output in OUTPUTS.items():
        dataset = build_dataset(year, grouped)
        output.write_text(json.dumps(dataset, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"Wrote {sum(len(section['rows']) for section in dataset)} PAS rows to {output}.")
    REVIEW_OUTPUT.write_text(
        json.dumps(
            {
                "source": str(SOURCE),
                "pendingReview": review,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"Wrote {len(review)} pending review item(s) to {REVIEW_OUTPUT}.")


if __name__ == "__main__":
    main()