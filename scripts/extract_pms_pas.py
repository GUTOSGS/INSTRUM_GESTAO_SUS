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
OUTPUTS: dict[int, Path] = {}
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
PAS_CONFIRMED_CODES = {
    *(f"1.1.{index}" for index in range(36, 55)),
    "2.1.3",
    "2.2.4",
    "2.2.5",
    "3.1.1",
    "3.1.2",
    "3.1.3",
    "3.1.12",
    "3.1.13",
    "3.2.8",
    *(f"4.1.{index}" for index in range(1, 9)),
}

# These objectives use one source column for both the numbered action and
# its monitoring evidence. Each code is already an independent official row,
# so the split below does not infer extra actions or merge visual continuations.
# A null suffix means the PMS provides no separate evidence phrase; in that
# case the official monitoring text is preserved in both fields.
APPROVED_MONITORING_INDICATOR_SUFFIXES: dict[str, str | None] = {
    "5.3.1": "Profissionais nomeados.",
    "5.3.2": "Organograma atualizado e Função Gratificada instituída.",
    "5.3.3": "Registro em ata da capacitação",
    "5.3.4": "Registro em ata das reuniões.",
    "5.3.5": "Registro em ata .",
    "5.3.6": "Cronograma elaborado",
    "5.3.7": "Registro em Relatório Técnico.",
    "5.3.8": "Registros dos Relatórios Técnicos",
    "5.3.9": None,
    "5.3.10": "Emissão de relatório semestral",
    "5.3.11": "Emissão de relatório semestral",
    "5.3.12": "Registro das capacitações.",
    "5.3.13": "Emissão de relatório semestral.",
    "5.3.14": "Emissão de Relatório conclusivo referente aos levantamentos realizados.",
    "5.3.15": None,
    "6.1.1": None,
    "6.1.2": None,
    "6.1.3": (
        "Número de capacitações ofertadas pelo SNVS com participação da VISA "
        "÷ Total de capacitações ofertadas pelo SNVS ao município) × 100"
    ),
    "6.1.4": (
        "Percentual de fiscais que participaram de pelo menos uma capacitação "
        "anual na sua área de atuação"
    ),
    "6.1.5": "Moodle instalado em hospedagem dedicada",
    "6.1.6": "Registro do módulo disponibilizado no moodle",
    "6.1.7": "Registro do treinamento",
    "6.1.8": (
        "Módulo de licenciamento sanitário e outras petições eletrônicas ativas."
    ),
    "6.1.9": "Indicadores elaborados.",
    "6.1.10": "Relatórios apresentados conforme periodicidade estabelecida",
    "6.1.11": "Processos mapeados e documentados",
    "6.1.12": (
        "Número de processos com etapa do SGQ implementada ÷ Total de processos "
        "mapeados x 100."
    ),
    "6.1.13": "Grupo de trabalho formalmente instituído.",
    "6.1.14": (
        "Projeto de lei criado e apreciado pelos atores estrategicamente "
        "relacionados. ."
    ),
    "6.1.15": "Projeto de lei aprovado",
    "6.1.16": "Avaliação realizada.",
    "6.1.17": (
        "(Número de necessidades identificadas que foram atendidas ÷ Total de "
        "necessidades identificadas)×100."
    ),
    "3.6.1": None,
    "3.6.2": None,
    "3.6.3": None,
    "3.6.4": None,
    "3.6.5": None,
    "3.6.6": None,
    "3.6.7": None,
    "3.6.8": None,
}
HOSPITAL_ACTION_CODES = {f"3.6.{index}" for index in range(1, 9)}
HOSPITAL_ACTION_DETAILS: dict[str, list[tuple[str, str]]] = {
    "3.6.1": [
        (
            "Adquirir o 2° Acelerador Linear para radioterapia para ampliar o atendimento, inclusive com radiocirurgias",
            "Acelerador adquirido",
        ),
        (
            "Adquirir o tomógrafo com tecnologia de ponta para atender a demanda atual do serviço de oncologia, pacientes internados e atendidos no Pronto Atendimento e UPA",
            "Tomógrafo adquirido",
        ),
        (
            "Adquirir o Mamógrafo com função de biópsia e biópsia de microcalcificações, essencial para aprimorar o diagnóstico precoce e preciso do câncer de mama",
            "Mamógrafo adquirido",
        ),
    ],
    "3.6.2": [
        (
            "Ampliar mobiliar e equipar o Ambulatório de Oncologia (Recepções, consultórios e fachada do Hospital)",
            "Ambulatório reformado",
        ),
        (
            "Reestruturar o Pronto Atendimento, dotando-o de equipamentos de última geração e equipe de pessoal suficiente para atender, com qualidade, o crescimento da demanda.",
            "Pronto Atendimento reformado, equipamentos adquiridos e servidores nomeados",
        ),
        (
            "Reformar e equipar o Centro Cirúrgico para atendimento da demanda atual",
            "Centro reformado",
        ),
        (
            "Construir nova área para Central de Material Esterilizado – CME – compatível com a demanda atual",
            "Área construída",
        ),
        (
            "Reformar e equipar o Centro de diagnósticos para melhor acolhimento e ampliação dos exames de diagnósticos ofertados à população",
            "Centro reformado",
        ),
        (
            "Reformar o Posto de Internação Caridade e equipar/mobiliar todos os Postos de Internação e Corredores promovendo acolhimento, conforto e melhoria na assistência aos pacientes",
            "Posto Caridade e Corredores reformados",
        ),
        (
            "Reformar e equipar o CTI, conforme projeto já aprovado pela ANVISA.",
            "CTI reformado",
        ),
        (
            "Substituir os equipamentos/mobiliário do Laboratório objetivando a otimização e agilidade dos atendimentos devido a obsolescência dos equipamentos existentes",
            "Equipamentos/mobiliário adquiridos",
        ),
    ],
    "3.6.3": [
        (
            "Construir um galpão para o setor de manutenção do Hospital objetivando comportar os servidores do setor e materiais para as reformas e manutenção predial",
            "Galpão construído",
        ),
        (
            "Ampliar 10 leitos de CTI e 07 leitos de Enfermaria como Plano de Contingência objetivando atender a demanda de leitos de CTI para pacientes de pós operatório que necessitam de leitos de terapia intensiva e o atendimento de pacientes de quimioterapia que também dependem de leitos de Enfermaria para realização do tratamento oncológico",
            "Estruturação física e de RH concluídas",
        ),
        (
            "Ampliar o Hospital Bom Pastor com mais 104 leitos de Enfermaria e 10 leitos de CTI, consequentemente todos os setores de apoio para atendimento da demanda futura",
            "Prédio construído e RH correspondente",
        ),
    ],
    "3.6.4": [
        (
            "Promover reforma administrativa, e operacional com finalidade de adequar o sistema à realidade exigida pela demanda",
            "Reforma realizada",
        ),
    ],
    "3.6.5": [
        (
            "Adquirir 2 (dois) elevadores de pessoas/carga, para atender o aumento do número de andares e de serviços que crescem a cada dia",
            "Elevadores adquiridos",
        ),
    ],
    "3.6.6": [
        (
            "Locar um imóvel que comporte os setores administrativos concentrando os serviços administrativos hoje dispersos em prédios alugados, melhorando a eficiência e a operacionalidade",
            "Imóvel locado",
        ),
    ],
    "3.6.7": [
        (
            "Desenvolver todos os esforços para implementar o tratamento oncológico de crianças, evitando que tenham que buscar tal atendimento fora do Município, aumentando o sofrimento das famílias, especialmente as mais humildes",
            "Estudos concluídos",
        ),
    ],
    "3.6.8": [
        (
            "Buscar a expansão do Programa de Atendimento domiciliar e Internação (PADI) objetivando a ampliação de atendimentos à população",
            "Serviço expandido",
        ),
    ],
}
HOSPITAL_TARGETS_2026 = {
    "3.6.1": ["1", "0", "0"],
    "3.6.2": ["0"] * 8,
    "3.6.3": ["0"] * 3,
    "3.6.4": ["0"],
    "3.6.5": ["0"],
    "3.6.6": ["1"],
    "3.6.7": ["0"],
    "3.6.8": ["0"],
}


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


def split_approved_monitoring_cell(row: dict[str, str]) -> None:
    """Split only source rows whose action/evidence boundary was verified."""
    if row["code"] not in APPROVED_MONITORING_INDICATOR_SUFFIXES:
        return

    monitoring_text = row["indicator"]
    action = re.sub(r"^\s*\d+\s*[.\-–]\s*", "", monitoring_text).strip()
    indicator_suffix = APPROVED_MONITORING_INDICATOR_SUFFIXES[row["code"]]
    if indicator_suffix is None:
        row["actions"] = action
        row["indicator"] = action
        return

    suffix_index = action.rfind(indicator_suffix)
    if suffix_index <= 0:
        raise ValueError(
            f"{row['code']}: approved monitoring indicator suffix not found"
        )
    row["actions"] = action[:suffix_index].rstrip(" .")
    row["indicator"] = indicator_suffix.strip()


def split_numbered_actions(text: str) -> list[str]:
    """Split a verified numbered action list without inferring new metas."""
    markers = list(re.finditer(r"(?:^|\s)(\d+)\s*[.\-–]\s*", text))
    if not markers:
        return [text.strip()] if text.strip() else []

    actions: list[str] = []
    for index, marker in enumerate(markers):
        start = marker.end()
        end = markers[index + 1].start() if index + 1 < len(markers) else len(text)
        action = text[start:end].strip()
        if action:
            actions.append(action)
    return actions


def expand_hospital_actions(row: dict[str, str]) -> list[dict[str, str]]:
    """Create one monitoring row per official Hospital Bom Pastor action."""
    expanded: list[dict[str, str]] = []
    details = HOSPITAL_ACTION_DETAILS[row["code"]]
    targets = HOSPITAL_TARGETS_2026[row["code"]]
    for index, (action, indicator) in enumerate(details):
        item = row.copy()
        item["actions"] = action
        item["indicator"] = indicator
        item["baselineValue"] = "1"
        item["baselineYear"] = "2026"
        item["baselineUnit"] = "Número"
        item["planTarget"] = "1"
        item["targetUnit"] = "Número"
        item["target2026"] = targets[index]
        expanded.append(item)
    return expanded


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
        if (
            has_explicit_action_list(row)
            and row["code"] not in APPROVED_MONITORING_INDICATOR_SUFFIXES
        ):
            problems.append(
                f"{label}: etapas numeradas sem separação confiável de ação e indicador"
            )
        if (
            ACTION_MARKER.search(row["actions"])
            and row["code"] not in APPROVED_MONITORING_INDICATOR_SUFFIXES
        ):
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
    for section, source_rows in grouped.items():
        rows: list[dict[str, str]] = []
        for row in source_rows:
            if row["code"] in HOSPITAL_ACTION_CODES:
                rows.extend(expand_hospital_actions(row))
            else:
                split_approved_monitoring_cell(row)
                rows.append(row)
        identity_counts: dict[tuple[str, str, str], int] = {}
        for row in rows:
            identity = (row["description"], row["actions"], row["indicator"])
            identity_counts[identity] = identity_counts.get(identity, 0) + 1
        active_rows: list[dict[str, str]] = []
        for row in rows:
            if row["code"] in NON_MONITORING_CODES:
                continue
            if (
                has_explicit_action_list(row)
                and row["code"] not in APPROVED_MONITORING_INDICATOR_SUFFIXES
            ):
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
    review = [item for item in review if item["code"] not in PAS_CONFIRMED_CODES]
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
    # Annual targets must come from each PAS, never from this four-year PMS
    # reference matrix.
    from extract_pas_2026 import main as extract_pas_2026
    from extract_pas_2027 import main as extract_pas_2027

    extract_pas_2026()
    extract_pas_2027()


if __name__ == "__main__":
    main()