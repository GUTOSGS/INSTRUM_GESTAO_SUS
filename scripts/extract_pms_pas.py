"""Build PAS 2026 and PAS 2027 datasets from the official PMS 2026–2029 PDF.

The PMS contains the complete four-year matrix. This extractor keeps the source
fields intact and writes two application datasets, one for each PAS. Both files
retain the 2026 and 2027 columns so the annual target can be audited in context.
"""

from __future__ import annotations

import json
import re
from collections import OrderedDict
from pathlib import Path

import fitz


SOURCE = Path(
    "attached_assets/PMS_VARGINHA_2026_2029_20_JANEIRO_2026_final_corrigido_(1)-94-_1787276166198.pdf"
)
OUTPUTS = {
    2026: Path("data/pas_2026.json"),
    2027: Path("data/pas_2027.json"),
}

CODE = re.compile(r"^\d+(?:\.\d+)+$")
DIRECTIVE = re.compile(r"DIRETRIZ\s+N[º°]?\s*(\d+)", re.IGNORECASE)
OBJECTIVE = re.compile(r"OBJETIVO\s+N[º°]?\s*(\d+)", re.IGNORECASE)
HEADER_WORDS = (
    "meta prevista",
    "descrição da meta",
    "indicador (linha-base)",
    "indicador para monitoramento",
    "unidade de medida",
)

# The PMS uses official Directive/Objective numbering; the app uses the existing
# permission taxonomy. This map keeps both PAS years attached to the correct
# leadership area without relying on fragile page ranges.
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


def clean(value: str | None) -> str:
    text = " ".join((value or "").replace("\xa0", " ").split())
    repairs = {
        "macroproce ssos": "macroprocessos",
        "ZOONO SES": "ZOONOSES",
        "auditorias/a no": "auditorias/ano",
        "Percent ual": "Percentual",
        "Porcenta gem": "Porcentagem",
        "Porcentag em": "Porcentagem",
        "Percentag em": "Percentagem",
        "mobili ário": "mobiliário",
        "co nvênios": "convênios",
        "bens inventariado s": "bens inventariados",
        "cumpriment o de metas": "cumprimento de metas",
        "telediagnós tico": "telediagnóstico",
        "especialidad es selecionada s": "especialidades selecionadas",
        "teledi agnóstico": "telediagnóstico",
        "implantaçã o": "implantação",
        "atendimento s/ano": "atendimentos/ano",
        "Porcentage m": "Porcentagem",
        "porcentage m": "porcentagem",
        "necessidad es identificadas": "necessidades identificadas",
        "fora m": "foram",
        "n ecessidades identificada s": "necessidades identificadas",
    }
    for malformed, corrected in repairs.items():
        text = text.replace(malformed, corrected)
    text = re.sub(r"\s*–\s*", "–", text)
    text = re.sub(r"baseline\+(\d)\s+(\d+%)", r"baseline+\1\2", text)
    text = re.sub(r"baseline\+(\d)\s+(\d+ p\.p\.)", r"baseline+\1\2", text)
    return text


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


def parse_goal(
    values: list[str | None],
    code: str | None = None,
    has_sector: bool = False,
) -> dict[str, str]:
    cells = [clean(value) for value in values]
    row = empty_row()
    row["code"] = code or cells[0]

    # The final four columns are always the PMS annual targets, including the
    # 16/18-column UPA tables where the middle cells are visually merged.
    if len(cells) >= 12:
        row["target2026"], row["target2027"] = cells[-4], cells[-3]
        row["targetUnit"] = cells[-5]
        row["planTarget"] = cells[-6]

    if len(cells) == 12:
        fields = ["description", "indicator"]
        if has_sector:
            fields.append("sector")
        else:
            fields.append("baselineValue")
        fields.extend(["baselineYear", "baselineUnit"])
        for field, value in zip(fields, cells[1:6]):
            row[field] = value
    elif len(cells) >= 13:
        row["description"] = cells[1]
        row["actions"] = cells[2]
        row["indicator"] = cells[3]

        # Standard 13-column PMS tables have three explicit line-base fields.
        # Wide UPA tables use merged blank columns, so locate the year and
        # collect its adjacent value/unit instead of relying on fixed indexes.
        middle = cells[4:-6]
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


def is_header(cells: list[str]) -> bool:
    content = " ".join(cells).lower()
    return any(word in content for word in HEADER_WORDS)


def merge_continuation(
    previous: dict[str, str],
    values: list[str | None],
    has_sector: bool,
) -> None:
    continuation = parse_goal(values, previous["code"], has_sector)
    for field, value in continuation.items():
        if field == "code" or not value:
            continue
        previous[field] = f"{previous[field]} {value}".strip()


def section_from_code(code: str) -> tuple[int, int] | None:
    parts = code.split(".")
    if len(parts) < 3:
        return None
    directive_no, objective_no = int(parts[0]), int(parts[1])
    key = (directive_no, objective_no)
    return key if key in SECTIONS else None


def repaired_rows() -> dict[tuple[int, int], list[dict[str, str]]]:
    """Rows whose PDF cells are merged or displaced by the source layout."""
    def row(code: str, description: str, actions: str, indicator: str, baseline_value: str,
            baseline_year: str, baseline_unit: str, plan_target: str, target_unit: str,
            target_2026: str, target_2027: str) -> dict[str, str]:
        return {
            "code": code, "description": description, "actions": actions,
            "indicator": indicator, "sector": "", "baselineValue": baseline_value,
            "baselineYear": baseline_year, "baselineUnit": baseline_unit,
            "planTarget": plan_target, "targetUnit": target_unit,
            "target2026": target_2026, "target2027": target_2027,
        }

    return {
        (1, 1): [row(
            "1.1.9",
            "Estruturar o Setor de Educação Permanente em Saúde para ofertar capacitações regulares aos profissionais da SEMUS.",
            "", "Número médio anual de ações de educação permanente realizadas pela SEMUS.",
            "", "2025", "nº de ações/ano", "Dobrar o número anual de ações de educação permanente até 2029.",
            "nº/ano", "baseline", "baseline+25%",
        )],
        (3, 2): [
            row("3.2.12", "Matriciar a APS de forma constante", "",
                "Número de ações de matriciamento realizadas (relatório quadrimestral)",
                "0", "2025", "Número", "12", "Número", "3", "3"),
            row("3.2.13", "Criação de Centro de Referência em Cuidados Transespecíficos", "",
                "Constituição de equipe multidisciplinar composta por psicólogo, assistente social, médico, educador físico, enfermeiro e nutricionista. Subsidiariamente, constituição de fluxo de atendimento em Cuidados Transespecíficos.",
                "1 = sim; 0 = não implantado", "2025", "Número", "1", "Número", "1", "0"),
        ],
        (4, 1): [
            row("4.1.6", "Retomar a atuação da Comissão de Farmácia e Terapêutica",
                "1 - Realizar as reuniões periódicas conforme cronograma anual",
                "Cronograma anual das reuniões e respectivas atas", "0.00", "2025", "Número",
                "1.00", "Número", "1.00", "1.00"),
            row("4.1.7", "Implantar e estruturar novas unidades de farmácia pública, garantindo maior cobertura e equidade no acesso aos medicamentos.",
                "2 - Realizar diagnóstico territorial para identificar regiões com maior demanda e carência de cobertura farmacêutica. 3 - Elaborar projeto de expansão da rede de farmácias públicas, incluindo estudo de viabilidade e plano de investimento. 4 - Buscar recursos financeiros junto às esferas estadual e federal. 5 - Reformar e adequar espaços físicos existentes para instalação de novas unidades.",
                "% das farmácias municipais implantadas no município (1 = sim; 0 = não)",
                "0.00", "2025", "Número", "1.00", "Número", "1.00", "1.00"),
        ],
        (5, 2): [
            row("5.2.8", "Cumprimento das metas do Ministério da Saúde",
                "1 - Capacitar os ACE", "Número de capacitações realizadas (anual)",
                "02", "2025", "Número", "4", "Número", "2", "2"),
            row("5.2.8", "Cumprimento das metas do Ministério da Saúde",
                "2 - Realizar quatro LIRAa por ano", "Número de LIRAa realizados (anual)",
                "4", "2025", "Número", "12", "Número", "4", "4"),
            row("5.2.8", "Cumprimento das metas do Ministério da Saúde",
                "Realizar bloqueio de transmissão no período não sazonal",
                "% de bloqueios realizados conforme planejamento", "80%", "2025", "Porcentagem",
                "100", "Porcentagem", "80%", "90%"),
            row("5.2.8", "Cumprimento das metas do Ministério da Saúde",
                "Realizar bloqueio de transmissão no período sazonal",
                "% de bloqueios realizados conforme planejamento", "50%", "2025", "Porcentagem",
                "80", "Porcentagem", "50%", "60%"),
            row("5.2.9", "Aquisição de caminhão para apoiar as ações realizadas pela VA",
                "Adquirir caminhão", "Número", "0", "2021", "Número", "1", "Número", "1", "0"),
        ],
        (5, 4): [
            row(
                "5.4.1",
                "Realizar treinamento para os profissionais lotados no setor, visando à execução das rotinas de trabalho",
                "Capacitar os ACE em ações de vigilância e controle das zoonoses. Capacitar os técnicos de enfermagem, ACS e ACE para bloqueios e campanhas antirrábicas",
                "Realizar pelo menos 1 capacitação por semestre",
                "0", "2025", "Número", "1", "Número", "2", "2",
            ),
            row(
                "5.4.2", "Realizar vigilância da leishmaniose visceral em animais",
                "Notificar todos os casos suspeitos de epizootias",
                "Notificar em tempo oportuno todo caso suspeito de epizootia",
                "80%", "2025", "Percentual", "100%", "Percentual", "85%", "90%",
            ),
            row(
                "5.4.2", "Realizar vigilância da leishmaniose visceral em animais",
                "Coletar amostras de sangue para pesquisa de LV em animais suspeitos",
                "Coletar amostras",
                "0", "2025", "Percentual", "80%", "Número", "60%", "70%",
            ),
            row(
                "5.4.3", "Realizar vigilância da febre amarela em primatas",
                "Notificar todo caso de primata encontrado morto, preencher o SISGEO e realizar o bloqueio",
                "Notificar em tempo oportuno todo caso suspeito de epizootia",
                "0", "2025", "Percentual", "100%", "Percentual", "80%", "90%",
            ),
            row(
                "5.4.4", "Desenvolver ações de vigilância da raiva",
                "Realizar campanha antirrábica animal, garantindo os insumos necessários à sua realização",
                "Mediante suspeita",
                "0", "2025", "Número", "01", "Porcentagem", "100%", "100%",
            ),
            row(
                "5.4.4", "Desenvolver ações de vigilância da raiva",
                "Realizar coleta de amostras de cães e gatos suspeitos de raiva animal e enviá-las para análise",
                "Mediante suspeita",
                "0", "2025", "Porcentagem", "100%", "Porcentagem", "100%", "100%",
            ),
            row(
                "5.4.5", "Avaliar a ocorrência de eventos adversos pós-vacinação",
                "1. Investigar e monitorar os casos de eventos adversos pós-vacinação. 2. Informar, por telefone, todo óbito ou evento grave ocorrido.",
                "100% das fichas de notificação de eventos adversos pós-vacinação com preenchimento completo.",
                "0", "2025", "Porcentagem", "100", "Porcentagem", "100", "100",
            ),
            row(
                "5.4.6", "Nomear coordenador para o setor de zoonoses",
                "", "Coordenador nomeado",
                "0", "", "Número", "01", "Número", "01", "0",
            ),
            row(
                "5.4.7", "Reestruturar o Setor de Zoonoses",
                "1. Construir sede ou reformar o prédio onde está instalado o setor de zoonoses",
                "Centro de Zoonoses reestruturado e recursos humanos efetivados.",
                "0", "2021", "Número", "01", "Número", "01", "01",
            ),
            row(
                "5.4.8", "Ampliar o quadro de funcionários do setor",
                "2. Criação de cargos de agentes de combate às endemias", "Cargos criados",
                "0", "2025", "Número", "", "Número", "", "",
            ),
            row(
                "5.4.9", "Ampliar a cobertura da vacinação canina no município",
                "1 - Aumentar o percentual de animais vacinados no município",
                "Taxa de cobertura vacinal da campanha nacional de animais",
                "90", "2021", "Porcentagem", "95", "Porcentagem", "80%", "85%",
            ),
        ],
    }


def goal_sort_key(goal: dict[str, str]) -> tuple[int, ...]:
    return tuple(int(part) for part in goal["code"].split("."))


DESCRIPTION_REPAIRS = {
    "2.2.9": "Avaliar a possibilidade de instalar consultório da Unidade de Pronto Atendimento (UPA) para finais de semana ou pronto atendimento.",
    "3.4.4": "Adquirir insumos e equipamentos para o desenvolvimento das ações da fisioterapia.",
    "5.1.2": "Viabilizar a educação permanente para os serviços de saúde.",
    "5.1.4": "Manter ativa a Vigilância Laboratorial das Doenças de Notificação Compulsória.",
    "5.1.6": "Implementar ações de controle e monitoramento dos casos de tuberculose.",
    "5.1.12": "Realizar ações referentes ao programa Vigiágua.",
    "5.4.6": "Nomear coordenador para o setor de zoonoses.",
}


def extract() -> OrderedDict[tuple[int, int], list[dict[str, str]]]:
    if not SOURCE.exists():
        raise FileNotFoundError(f"Official PMS source not found: {SOURCE}")

    doc = fitz.open(SOURCE)
    grouped: OrderedDict[tuple[int, int], list[dict[str, str]]] = OrderedDict()
    current_directive: int | None = None
    current_objective: int | None = None
    current_goal: dict[str, str] | None = None
    # 12-column tables can continue on the next PDF page without repeating
    # their header. Remember the declared layout until a later header changes it.
    last_12_column_has_sector = False

    for page in doc:
        for table in page.find_tables().tables:
            extracted_rows = table.extract()
            # Only the management matrix has a literal SETOR header. Do not
            # inspect body text: several no-sector goals mention “setor” in
            # their description or actions.
            has_sector_header = any(
                clean(cell).upper() == "SETOR"
                for table_row in extracted_rows
                for cell in table_row
            )
            has_table_header = any(
                clean(cell).upper() in {"Nº", "N°", "Nº META"}
                or clean(cell).upper().startswith("DESCRIÇÃO")
                for table_row in extracted_rows
                for cell in table_row
            )
            column_count = max((len(row) for row in extracted_rows), default=0)
            if column_count == 12 and has_sector_header:
                last_12_column_has_sector = True
            elif column_count == 12 and has_table_header:
                last_12_column_has_sector = False
            has_sector = last_12_column_has_sector if column_count == 12 else False
            for raw_values in extracted_rows:
                cells = [clean(value) for value in raw_values]
                content = " ".join(cells)
                directive_match = DIRECTIVE.search(content)
                objective_match = OBJECTIVE.search(content)
                if directive_match:
                    current_directive = int(directive_match.group(1))
                    current_goal = None
                if objective_match:
                    current_objective = int(objective_match.group(1))
                    current_goal = None

                # Decimal target values such as 100.00 must not be mistaken
                # for goal codes. Prefer a complete code in the number column;
                # only search other columns for the two displaced Zoonoses rows.
                code = cells[0] if cells and CODE.match(cells[0]) else next(
                    (cell for cell in cells[1:] if CODE.match(cell)),
                    None,
                )
                number_cell_codes = re.findall(
                    r"\d+(?:\.\d+)+", cells[0] if cells else ""
                )
                if len(number_cell_codes) > 1:
                    # A handful of PDF rows visually place two goal numbers in
                    # one extracted cell. Their source-reviewed replacements
                    # are added in repaired_rows(); never append their cells
                    # to the preceding goal.
                    current_goal = None
                    continue
                current_section = section_from_code(code) if code else (
                    (current_directive, current_objective)
                    if current_directive is not None and current_objective is not None
                    else None
                )

                if code and current_section in SECTIONS:
                    goal = parse_goal(raw_values, code, has_sector)
                    grouped.setdefault(current_section, []).append(goal)
                    current_goal = goal
                elif current_goal and not is_header(cells) and not directive_match and not objective_match:
                    # Tables may split a long goal/action across two visual rows.
                    # Only append rows that carry substantive content.
                    if any(cells[1:]):
                        merge_continuation(current_goal, raw_values, has_sector)

    for section, rows in repaired_rows().items():
        repair_codes = {row["code"] for row in rows}
        grouped[section] = [
            row for row in grouped.get(section, []) if row["code"] not in repair_codes
        ]
        grouped[section].extend(rows)
    # These two extracted "codes" are visual total/header cells, not PMS goals.
    for rows in grouped.values():
        rows[:] = [row for row in rows if row["code"] not in {"3.5.5", "5.1.13"}]
        for row in rows:
            # Continuation rows are joined after their cells were individually
            # normalized. Normalize the completed fields once more so a word
            # split across two visual rows is repaired before it is seeded.
            for field, value in row.items():
                row[field] = clean(value)
            if not row["description"]:
                row["description"] = DESCRIPTION_REPAIRS.get(row["code"], "")
    for rows in grouped.values():
        rows.sort(key=goal_sort_key)
    return grouped


def build_dataset(year: int, grouped: OrderedDict[tuple[int, int], list[dict[str, str]]]) -> list[dict[str, object]]:
    dataset: list[dict[str, object]] = []
    missing_sections = [key for key in SECTIONS if key not in grouped]
    if missing_sections:
        raise ValueError(f"PMS extraction did not find sections: {missing_sections}")

    for key, section in SECTIONS.items():
        slug, directive, objective_code, objective = section
        rows = grouped[key]
        dataset.append(
            {
                "directive": directive,
                "directiveSlug": slug,
                "objectiveCode": objective_code,
                "objective": objective,
                "year": year,
                "rows": rows,
            }
        )
    return dataset


def main() -> None:
    grouped = extract()
    for year, output in OUTPUTS.items():
        dataset = build_dataset(year, grouped)
        output.write_text(json.dumps(dataset, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"Wrote {sum(len(section['rows']) for section in dataset)} PMS goals to {output}.")


if __name__ == "__main__":
    main()