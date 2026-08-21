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


SOURCE = Path("attached_assets/plano_saude_2026_20260821091602_1787314754005.pdf")
OUTPUTS = {
    2026: Path("data/pas_2026.json"),
    2027: Path("data/pas_2027.json"),
}

CODE = re.compile(r"^\d+(?:\.\d+)+$")
# The PMS numbers actions with short list markers (for example, "1 -").
# Restrict this to one or two digits so date ranges such as "2026–2029"
# are always kept as part of the action text.
ACTION_ITEM = re.compile(r"^\s*(?:[1-9]|[1-9]\d)\s*[.\-–]\s*")
ACTION_MARKER = re.compile(r"(?:^|\s)(?:[1-9]|[1-9]\d)\s*[.\-–]\s+\S")
NUMBERED_ACTION = re.compile(r"(?:^|(?<=\s))(?:[1-9]|[1-9]\d)\s*[.\-–]\s*")
ANNUAL_VALUE_SEQUENCE = re.compile(
    r"(?:^|\s)[><≥≤=]*\d+(?:[.,]\d+)?%?\s+[><≥≤=]*\d+(?:[.,]\d+)?%?(?:$|\s)"
)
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
    text = re.sub(r"(\d)\s+%", r"\1%", text)
    text = re.sub(r"baseline\+(\d)\s+(\d+%)", r"baseline+\1\2", text)
    text = re.sub(r"baseline\+(\d)\s+(\d+ p\.p\.)", r"baseline+\1\2", text)
    text = re.sub(r"baseline\+(\d+)\s*,\s*(\d+)", r"baseline+\1,\2", text)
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
    # Wide matrices can leave empty columns before the number column. Align
    # the record on its verified goal code and discard trailing layout cells.
    if code and code in cells:
        cells = cells[cells.index(code) :]
    while cells and not cells[-1]:
        cells.pop()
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
) -> dict[str, str] | None:
    continuation = parse_goal(values, previous["code"], has_sector)
    # In the PMS, one goal can span several visual rows. When the continuation
    # has its own action or monitoring indicator, it is an independent
    # monitoring record and must not be appended to the prior action. Keep the
    # shared goal context, but use the continuation's specific values.
    measurement_fields = (
        "baselineValue",
        "planTarget",
        "target2026",
        "target2027",
    )
    has_own_measurement = any(continuation[field] for field in measurement_fields)
    is_distinct_indicator = (
        len(values) == 12
        and bool(continuation["indicator"])
        and bool(re.match(r"^[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ%]", continuation["indicator"]))
    )
    is_distinct_action = (
        bool(continuation["actions"])
        and bool(continuation["indicator"])
        and has_own_measurement
        and bool(re.match(r"^[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ]", continuation["actions"]))
        and previous["actions"].endswith((".", "!", "?"))
    )
    if ACTION_ITEM.match(continuation["actions"]) or is_distinct_action or is_distinct_indicator:
        # Start from the preceding row so a second indicator shown on its own
        # visual line inherits the shared target values. Any values explicitly
        # present in the continuation replace that inherited context.
        expanded = previous.copy()
        for field, value in continuation.items():
            if field == "code":
                continue
            if value:
                expanded[field] = value
        return expanded

    text_fields = {
        "description",
        "actions",
        "indicator",
        "sector",
        "baselineUnit",
        "targetUnit",
    }
    for field, value in continuation.items():
        if field == "code" or not value:
            continue
        if field in text_fields:
            previous[field] = f"{previous[field]} {value}".strip()
        else:
            # Numeric/year/annual-target cells can appear only in the final
            # visual line of a wrapped record. Replacing them avoids turning
            # a fragmented table row into values such as "1 100%".
            previous[field] = value
    return None


def strip_action_identifier(value: str) -> str:
    """Action numbering is a PDF aid, not part of the monitoring text."""
    return ACTION_ITEM.sub("", value).strip()


def split_numbered_actions(value: str) -> list[str]:
    """Split only explicit numbered actions; never use line wrapping as a boundary."""
    matches = list(NUMBERED_ACTION.finditer(value))
    if not matches:
        return []
    return [
        clean(value[match.end() : matches[index + 1].start() if index + 1 < len(matches) else None])
        for index, match in enumerate(matches)
    ]


def action_and_indicator(value: str) -> tuple[str, str]:
    """Keep the first complete sentence as the action when the source also states an indicator."""
    boundary = re.search(r"(?<=[.!?])\s+(?=[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ%])", value)
    if not boundary:
        return value, value
    action = value[: boundary.start() + 1].strip()
    indicator = value[boundary.end() :].strip()
    return action, indicator or action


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
        (1, 1): [
            row("1.1.9", "Estruturar o Setor de Educação Permanente em Saúde para ofertar capacitações regulares aos profissionais da SEMUS.",
                "", "Número médio anual de ações de educação permanente realizadas pela SEMUS.",
                "", "2025", "nº de ações/ano", "Dobrar o número anual de ações de educação permanente até 2029.",
                "nº/ano", "baseline", "baseline+25%"),
            row("1.1.35", "Estruturar um setor de planejamento em saúde, responsável por organizar, estruturar, elaborar, avaliar e fiscalizar os instrumentos de gestão do SUS (PMS, PAS, RAG e RDQA).",
                "", "Situação de implantação do Setor (0 = inexistente; 1 = implantado e em funcionamento).",
                "GESTÃO", "2025", "situação (0–1)", "Criar o Serviço", "situação (0–1)", "1", "0"),
            row("1.1.28", "Trabalhar com indicadores pactuados entre gestão e serviços, vinculados ao Plano Municipal de Saúde, com apresentação periódica ao Conselho Municipal de Saúde.",
                "", "Percentual de indicadores do Plano Municipal de Saúde monitorados e apresentados ao Conselho pelo menos uma vez ao ano.",
                "GESTÃO", "2025", "% de indicadores", "Alcançar 100% dos indicadores monitorados e apresentados anualmente ao Conselho até 2029.", "%", "50", "70"),
        ],
        (3, 2): [
            row("3.2.12", "Matriciar a APS de forma constante", "",
                "Número de ações de matriciamento realizadas (relatório quadrimestral)",
                "0", "2025", "Número", "12", "Número", "3", "3"),
            row("3.2.13", "Criação de Centro de Referência em Cuidados Transespecíficos", "",
                "Constituição de equipe multidisciplinar composta por psicólogo, assistente social, médico, educador físico, enfermeiro e nutricionista. Subsidiariamente, constituição de fluxo de atendimento em Cuidados Transespecíficos.",
                "1 = sim; 0 = não implantado", "2025", "Número", "1", "Número", "1", "0"),
        ],
        (3, 5): [
            row("3.5.4", "Automatizar os atendimentos com a implantação do prontuário eletrônico",
                "Diagnóstico e definição dos requisitos do sistema (funcionais e técnicos).",
                "Percentual de execução das etapas de implantação", "5%", "2026", "Porcentagem", "100%", "Porcentagem", "20%", "40%"),
            row("3.5.4", "Automatizar os atendimentos com a implantação do prontuário eletrônico",
                "Contratação do sistema por meio de processo licitatório ou parametrização do sistema da unidade.",
                "Percentual de execução das etapas de implantação", "30%", "2026", "Porcentagem", "100%", "Porcentagem", "20%", "40%"),
            row("3.5.4", "Automatizar os atendimentos com a implantação do prontuário eletrônico",
                "Infraestrutura e equipamentos.",
                "Percentual de execução das etapas de implantação", "30%", "2026", "Porcentagem", "100%", "Porcentagem", "20%", "40%"),
            row("3.5.4", "Automatizar os atendimentos com a implantação do prontuário eletrônico",
                "Configuração do sistema e integrações.",
                "Percentual de execução das etapas de implantação", "15%", "2026", "Porcentagem", "100%", "Porcentagem", "20%", "40%"),
            row("3.5.4", "Automatizar os atendimentos com a implantação do prontuário eletrônico",
                "Treinamento das equipes.",
                "Percentual de execução das etapas de implantação", "10%", "2026", "Porcentagem", "100%", "Porcentagem", "20%", "40%"),
            row("3.5.4", "Automatizar os atendimentos com a implantação do prontuário eletrônico",
                "Implantação.",
                "Percentual de execução das etapas de implantação", "10%", "2026", "Porcentagem", "100%", "Porcentagem", "20%", "40%"),
        ],
        (4, 1): [
            row("4.1.3", "Fortalecer a gestão de estoques de medicamentos no CAF e nas unidades de saúde, por meio de processos padronizados e uso de ferramentas informatizadas.",
                "Implantar a gestão de estoque nas farmácias por meio de código de barras, evitando perdas de medicamentos por vencimento e permitindo o controle de lotes específicos.",
                "% de farmácias com gestão de estoque implantada", "0.00", "2025", "%",
                "100%", "%", "60", "80"),
            row("4.1.3", "Implementar programas regulares de capacitação para farmacêuticos e ajudantes, assegurando o desenvolvimento de competências em gestão e uso racional de medicamentos.",
                "Instituir momentos de capacitação para os profissionais da Assistência Farmacêutica (AF).",
                "% de profissionais capacitados", "0.00", "2025", "%",
                "100%", "%", "100.00", "100.00"),
            row("4.1.5", "Fortalecer as ações de regulação e vigilância sanitária de medicamentos, garantindo sua qualidade, segurança e eficácia no município.",
                "Organização das atividades de vigilância sanitária de medicamentos.",
                "% das farmácias municipais com alvará da VISA", "0.00", "2025", "%",
                "100.00", "%", "100.00", "100.00"),
            row("4.1.6", "Retomar a atuação da Comissão de Farmácia e Terapêutica",
                "1 - Realizar as reuniões periódicas conforme cronograma anual",
                "Cronograma anual das reuniões e respectivas atas", "0.00", "2025", "Número",
                "1.00", "Número", "1.00", "1.00"),
            row("4.1.7", "Implantar e estruturar novas unidades de farmácia pública, garantindo maior cobertura e equidade no acesso aos medicamentos.",
                "Realizar diagnóstico territorial para identificar regiões com maior demanda e carência de cobertura farmacêutica.",
                "% das farmácias municipais implantadas no município (1 = sim; 0 = não)",
                "0.00", "2025", "Número", "1.00", "Número", "1.00", "1.00"),
            row("4.1.7", "Implantar e estruturar novas unidades de farmácia pública, garantindo maior cobertura e equidade no acesso aos medicamentos.",
                "Elaborar projeto de expansão da rede de farmácias públicas, incluindo estudo de viabilidade e plano de investimento.",
                "% das farmácias municipais implantadas no município (1 = sim; 0 = não)",
                "0.00", "2025", "Número", "1.00", "Número", "1.00", "1.00"),
            row("4.1.7", "Implantar e estruturar novas unidades de farmácia pública, garantindo maior cobertura e equidade no acesso aos medicamentos.",
                "Buscar recursos financeiros junto às esferas estadual e federal.",
                "% das farmácias municipais implantadas no município (1 = sim; 0 = não)",
                "0.00", "2025", "Número", "1.00", "Número", "1.00", "1.00"),
            row("4.1.7", "Implantar e estruturar novas unidades de farmácia pública, garantindo maior cobertura e equidade no acesso aos medicamentos.",
                "Reformar e adequar espaços físicos existentes para instalação de novas unidades.",
                "% das farmácias municipais implantadas no município (1 = sim; 0 = não)",
                "0.00", "2025", "Número", "1.00", "Número", "1.00", "1.00"),
        ],
        (5, 2): [
            row("5.2.2", "Manter o Sistema de Reconhecimento Geográfico (SISLOC) atualizado.",
                "Base de dados do SISLOC atualizada anualmente.", "Número de atualizações",
                "1", "2025", "Número", "4", "Número", "1", "1"),
            row("5.2.2", "Manter o Sistema de Reconhecimento Geográfico (SISLOC) atualizado.",
                "Registrar no SISLOC o quantitativo de imóveis por tipo.", "Número de atualizações",
                "1", "2025", "Número", "4", "Número", "1", "1"),
            row("5.2.2", "Manter o Sistema de Reconhecimento Geográfico (SISLOC) atualizado.",
                "Registrar no SISLOC o quantitativo de pessoas por domicílio.", "Número de atualizações",
                "1", "2025", "Número", "4", "Número", "1", "1"),
            row("5.2.2", "Manter o Sistema de Reconhecimento Geográfico (SISLOC) atualizado.",
                "Registrar no SISLOC o quantitativo de cães e gatos.", "Número de atualizações",
                "1", "2025", "Número", "4", "Número", "1", "1"),
            row("5.2.5", "Ampliação do quadro de funcionários do setor",
                "Nomear 1 (um) agente fiscal para compor o quadro de funcionários da Vigilância Ambiental.",
                "Agentes contratados", "0.00", "2025", "Número", "1", "Número", "1", "0"),
            row("5.2.5", "Ampliação do quadro de funcionários do setor",
                "Repor os profissionais que se aposentaram e foram transferidos.",
                "% de reposição", "0.00", "2025", "Porcentagem", "100%", "Porcentagem", "100%", "100%"),
            row("5.2.5", "Ampliação do quadro de funcionários do setor",
                "Contratação de 01 oficial de administração.",
                "Número", "0.00", "2025", "Número", "01", "Número", "01", "00"),
            row("5.2.5", "Ampliação do quadro de funcionários do setor",
                "Contratação ou compartilhamento de 1 (um) assistente social para o Setor de Vigilância Ambiental (apoio na abordagem de acumuladores).",
                "Número", "0.00", "2025", "Número", "1", "Número", "1", "0"),
            row("5.2.7", "Elaboração do Plano de Mobilização Social",
                "Elaborar o Plano de Mobilização Social.", "Plano elaborado",
                "01", "2025", "Número", "1", "Número", "1", "0"),
            row("5.2.7", "Elaboração do Plano de Mobilização Social",
                "Realizar ações de mobilização social em bairros com altos índices de infestação e mutirões de prevenção, com tratamento mecânico em todos os imóveis pelos ACE.",
                "% ações realizadas", "80%", "2025", "Porcentagem", "95%", "Porcentagem", "80%", "80%"),
            row("5.2.7", "Elaboração do Plano de Mobilização Social",
                "Realizar bimestralmente ações de mobilização social.", "Número",
                "02", "2025", "Número", "08", "Número", "02", "02"),
            row("5.2.7", "Elaboração do Plano de Mobilização Social",
                "Realizar 2 (dois) Dias D de combate à dengue.", "Número",
                "02", "2025", "Número", "08", "Número", "02", "02"),
            row("5.2.7", "Elaboração do Plano de Mobilização Social",
                "Confeccionar material gráfico para ações educativas.", "Material gráfico em quantidade suficiente",
                "00", "2025", "Número", "20.000 exemplares", "Número", "5000", "5000"),
            row("5.2.7", "Elaboração do Plano de Mobilização Social",
                "Adquirir microscópio digital para apoiar as ações de mobilização e as atividades do laboratório de entomologia.", "Número",
                "00", "2025", "Número", "01", "Número", "01", "00"),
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
            row("5.2.6", "Manter parcerias intersetoriais para o combate ao Aedes",
                "Manter a continuidade das parcerias com os setores de Posturas, Obras, Meio Ambiente, Agricultura e Educação para a execução de ações de combate ao vetor.",
                "% de parcerias mantidas", "100%", "2025", "Porcentagem", "100", "Porcentagem", "100%", "100%"),
            row("5.2.6", "Manter parcerias intersetoriais para o combate ao Aedes",
                "Buscar parcerias com setores privados, tornando-os participantes das ações de controle das arboviroses.",
                "Parcerias estabelecidas (relatórios quadrimestrais)", "12", "2025", "Número", "12", "Número", "3", "3"),
        ],
        (5, 1): [
            row("5.1.1", "Investigar e encerrar oportunamente os casos notificados no SINAN",
                "Encerrar os casos notificados de doenças transmissíveis e agravos não transmissíveis em até 60 dias.",
                "% de casos encerrados", "80%", "2025", "Porcentagem", "80%", "Porcentagem", "70%", "75%"),
            row("5.1.1", "Investigar e encerrar oportunamente os casos notificados no SINAN",
                "Investigar e encerrar surtos de DDA e DTA em até 60 dias.",
                "% de casos encerrados", "80%", "2025", "Porcentagem", "80%", "Porcentagem", "70%", "75%"),
            row("5.1.1", "Investigar e encerrar oportunamente os casos notificados no SINAN",
                "Investigar e encerrar surtos de doenças transmissíveis e agravos inusitados em até 60 dias.",
                "% de casos encerrados", "80%", "2025", "Porcentagem", "80%", "Porcentagem", "70%", "75%"),
            row("5.1.2", "Viabilizar a educação permanente para os serviços de saúde",
                "Capacitar os enfermeiros da Atenção Primária, dos núcleos hospitalares (NHE), da UPA, do Pronto Atendimento e do NAMI em ações de vigilância epidemiológica e na atualização das portarias que estabelecem as doenças e os agravos de notificação compulsória.",
                "Número de capacitações realizadas (anual)", "0", "2025", "Número", "4", "Número", "1", "1"),
            row("5.1.2", "Viabilizar a educação permanente para os serviços de saúde",
                "Capacitar as coordenações das UBS, do NHE, da UPA e do Pronto-Socorro sobre arboviroses.",
                "Número de capacitações realizadas (anual)", "0", "2025", "Número", "4", "Número", "1", "1"),
            row("5.1.2", "Viabilizar a educação permanente para os serviços de saúde",
                "Capacitar as coordenações das UBS, do NHE, da UPA, do Pronto-Socorro e do NAMI sobre sífilis adquirida, sífilis em gestantes e sífilis congênita.",
                "Número de capacitações realizadas (anual)", "0", "2025", "Número", "4", "Número", "1", "1"),
            row("5.1.3", "Viabilizar a educação permanente para os serviços de saúde",
                "Capacitar as coordenações das UBS, do NHE, da UPA, do Pronto-Socorro e do NAMI sobre sintomáticos respiratórios e tuberculose.",
                "Número de capacitações realizadas (anual)", "0", "2025", "Número", "4", "Número", "1", "1"),
            row("5.1.3", "Viabilizar a educação permanente para os serviços de saúde",
                "Capacitar médicos da atenção primária sobre manejo clínico e acompanhamento de casos de hanseníase.",
                "Número de capacitações realizadas (anual)", "0", "2025", "Número", "4", "Número", "1", "1"),
            row("5.1.3", "Viabilizar a educação permanente para os serviços de saúde",
                "Capacitar as coordenações das UBS, do NHE, da UPA, do Pronto-Socorro e do NAMI sobre violências.",
                "Número de capacitações realizadas (anual)", "0", "2025", "Número", "4", "Número", "1", "1"),
            row("5.1.4", "Manter ativa a Vigilância Laboratorial das Doenças de Notificação Compulsória",
                "Coletar amostras biológicas para diagnóstico de doenças exantemáticas para encerramento por critério laboratorial.",
                "% de amostras coletadas", "70%", "2025", "Porcentagem", "90%", "Porcentagem", "80%", "85%"),
            row("5.1.4", "Manter ativa a Vigilância Laboratorial das Doenças de Notificação Compulsória",
                "Coletar amostras em casos de surto de DDA.",
                "% de coletas realizadas", "60%", "2025", "Porcentagem", "90%", "Porcentagem", "70%", "80%"),
            row("5.1.4", "Manter ativa a Vigilância Laboratorial das Doenças de Notificação Compulsória",
                "Coletar amostras em casos de surto suspeito de DTA (bromatológica).",
                "% de coletas realizadas", "50%", "2025", "Porcentagem", "80%", "Porcentagem", "50%", "60%"),
            row("5.1.4", "Manter ativa a Vigilância Laboratorial das Doenças de Notificação Compulsória",
                "Monitorar diariamente o gerenciador de amostras laboratoriais quanto à liberação de laudos para o encerramento de casos.",
                "% laudos monitorados quanto à liberação", "100%", "2025", "Porcentagem", "100%", "Porcentagem", "100%", "100%"),
            row("5.1.4", "Manter ativa a Vigilância Laboratorial das Doenças de Notificação Compulsória",
                "Coletar amostras para pesquisa de vírus respiratórios em surtos em ILPIs e pré-escolas.",
                "% de coletas realizadas", "70%", "2024", "Porcentagem", "90%", "Porcentagem", "80%", "85%"),
            row("5.1.5", "Realizar a vigilância e o encerramento dos óbitos nos sistemas de informação",
                "Realizar encerramento de óbitos no SIM em até 60 dias após a ocorrência.",
                "% de casos encerrados no SIM", "70%", "2025", "Porcentagem", "90%", "Porcentagem", "70%", "80%"),
            row("5.1.5", "Realizar a vigilância e o encerramento dos óbitos nos sistemas de informação",
                "Investigar e discutir no Comitê de Mortalidade os óbitos materno, fetal e infantil e encerrá-los em até 120 dias.",
                "% de óbitos investigados e encerrados no SIM", "100%", "2025", "Porcentagem", "100%", "Porcentagem", "100%", "100%"),
            row("5.1.5", "Realizar a vigilância e o encerramento dos óbitos nos sistemas de informação",
                "Investigar os casos de óbito com menção de tuberculose na declaração de óbito.",
                "% de óbitos investigados e encerrados", "50%", "2025", "Porcentagem", "90%", "Porcentagem", "60%", "70%"),
            row("5.1.5", "Realizar a vigilância e o encerramento dos óbitos nos sistemas de informação",
                "Investigar e encerrar, no SINAN, os casos de óbitos suspeitos de arboviroses em até 60 dias após a ocorrência.",
                "% de óbitos investigados e encerrados no SINAN Online", "40%", "2024", "Porcentagem", "90%", "Porcentagem", "50%", "60%"),
            row("5.1.5", "Realizar a vigilância e o encerramento dos óbitos nos sistemas de informação",
                "Manter em funcionamento o Comitê Municipal de Investigação de Óbitos Maternos, Fetais e Infantis.",
                "Número", "01", "2025", "Número", "01", "Número", "01", "01"),
            row("5.1.6", "Implementar ações de controle e monitoramento dos casos de tuberculose.",
                "Realizar avaliação dos contatos identificados dos casos de TB pulmonar.",
                "% de contatos analisados", "50%", "2024", "Porcentagem", "70%", "Porcentagem", "50%", "55%"),
            row("5.1.6", "Implementar ações de controle e monitoramento dos casos de tuberculose.",
                "Reduzir o percentual de casos de abandono.",
                "% de abandono de casos", "30%", "2024", "Porcentagem", "7%", "Porcentagem", "30%", "20%"),
            row("5.1.6", "Implementar ações de controle e monitoramento dos casos de tuberculose.",
                "Aumentar o percentual de testagem para HIV nos casos de tuberculose.",
                "Percentual de testagem para HIV nos casos de tuberculose",
                "40", "2024", "Porcentagem", "90%", "Porcentagem", "70%", "80%"),
            row("5.1.7", "Implementar ações de controle e monitoramento dos casos de tuberculose.",
                "Instituir o Tratamento Diretamente Observado (TDO) para os casos de tuberculose.",
                "Percentual de casos de tuberculose em TDO",
                "00%", "2024", "Porcentagem", "60%", "Porcentagem", "30%", "40%"),
            row("5.1.7", "Implementar ações de controle e monitoramento dos casos de tuberculose.",
                "Confeccionar e divulgar boletim municipal sobre o panorama da tuberculose.",
                "Número", "01", "2025", "Número", "01", "Número", "01", "01"),
            row("5.1.8", "Desenvolver ações voltadas ao controle da transmissão do HIV/AIDS, das hepatites B e C e da sífilis.",
                "Manter testagem rápida HIV, Hepatites Virais e Sífilis nas unidades básicas de saúde.",
                "% de unidades básicas de saúde com oferta de testagem rápida",
                "100%", "2021", "Porcentagem", "100", "Porcentagem", "100%", "100%"),
            row("5.1.8", "Desenvolver ações voltadas ao controle da transmissão do HIV/AIDS, das hepatites B e C e da sífilis.",
                "Elaborar Boletins Informativos HIV, Sífilis e Hepatites Virais.",
                "Número", "00", "2025", "Número", "04", "Número", "01", "01"),
            row("5.1.8", "Desenvolver ações voltadas ao controle da transmissão do HIV/AIDS, das hepatites B e C e da sífilis.",
                "Capacitar os profissionais que atuam na Atenção Primária para a realização de testes rápidos para HIV, hepatites virais, sífilis e outras ISTs.",
                "Número", "02", "2025", "Número", "04", "Número", "01", "01"),
            row("5.1.21", "Adquirir equipamentos para as salas de vacina",
                "Comprar equipamentos e insumos para manter as câmaras de vacina em funcionamento.",
                "% das salas de vacina com câmaras de conservação de vacinas e freezer",
                "100%", "2025", "Número", "100%", "Porcentagem", "100%", "100%"),
            row("5.1.24", "Manter e ampliar as ações de vacinação extramuros com a utilização do Vacimóvel",
                "Manter equipe de imunização para o Vacimóvel (no mínimo, 1 enfermeiro e 3 técnicos de enfermagem).",
                "Manter equipe contratada", "01", "2025", "Número", "04", "Número", "01", "01"),
            row("5.1.24", "Manter e ampliar as ações de vacinação extramuros com a utilização do Vacimóvel",
                "Ampliar o número de ações realizadas mensalmente.",
                "Número de ações realizadas mensalmente", "20", "2025", "Número", "80", "Número", "20", "20"),
            row("5.1.10", "Implementar ações de combate às arboviroses urbanas transmitidas pelo Aedes",
                "Elaborar Plano Municipal de Contingência.", "Número", "01", "2025", "Número", "1", "Número", "1", "1"),
            row("5.1.10", "Implementar ações de combate às arboviroses urbanas transmitidas pelo Aedes",
                "Aumentar o diagnóstico das arboviroses pela metodologia de PCR em período não epidêmico.",
                "% de coletas realizadas", "10%", "2025", "Porcentagem", "50%", "Porcentagem", "20%", "30%"),
            row("5.1.10", "Implementar ações de combate às arboviroses urbanas transmitidas pelo Aedes",
                "Digitar e encerrar casos no SINAN em até 60 dias.",
                "% de fichas digitadas e encerradas", "80%", "2024", "Porcentagem", "90%", "Porcentagem", "80%", "85%"),
            row("5.1.10", "Implementar ações de combate às arboviroses urbanas transmitidas pelo Aedes",
                "Elaborar e divulgar boletim de arboviroses.", "Número", "6", "2025", "Número", "8", "Número", "8", "8"),
            row("5.1.11", "Implementar ações de controle e monitoramento dos casos de hanseníase",
                "Avaliar contatos de casos de hanseníase.", "% de contatos de casos de hanseníase",
                "70%", "2025", "Percentual", "85%", "Percentual", "70%", "75%"),
            row("5.1.11", "Implementar ações de controle e monitoramento dos casos de hanseníase",
                "Divulgar informações acerca dos sinais e sintomas da hanseníase nas comunidades.",
                "Ações de divulgação (anual)", "0", "2025", "Número", "4", "Número", "1", "1"),
            row("5.1.11", "Implementar ações de controle e monitoramento dos casos de hanseníase",
                "Realizar dose supervisionada de casos de hanseníase.",
                "% de casos com realização de dose supervisionada", "90", "2021", "Porcentagem", "100", "Porcentagem", "90", "100"),
            row("5.1.11", "Implementar ações de controle e monitoramento dos casos de hanseníase",
                "Realizar Boletim de casos de hanseníase.", "Número", "00", "2025", "Número", "04", "Número", "01", "01"),
            row("5.1.12", "Realizar ações referentes ao Programa Vigiagua",
                "Realizar coleta e análise da água mediante ocorrência de surto de DDA ou DTA.",
                "Percentual de coletas realizadas", "70%", "2024", "Porcentagem", "95%", "Porcentagem", "70%", "80%"),
            row("5.1.12", "Realizar ações referentes ao Programa Vigiagua",
                "Realizar análise do residual de agente desinfetante na água para consumo humano (cloro, turbidez e coliformes).",
                "% de conformidade com o SISAGUA", "75%", "2025", "Porcentagem", "80%", "Porcentagem", "75%", "78%"),
            row("5.1.12", "Realizar ações referentes ao Programa Vigiagua",
                "Realizar atividade educativa sobre a potabilidade da água para consumo da população rural.",
                "Número", "00", "2025", "Número", "04", "Número", "01", "01"),
            row("5.1.12", "Realizar ações referentes ao Programa Vigiagua",
                "Realizar atividade educativa com os ACS sobre doenças de veiculação hídrica.",
                "Número", "00", "2025", "Número", "04", "Número", "01", "01"),
            row("5.1.14", "Realizar campanhas de vacinação humana.",
                "Realizar as campanhas de vacinação e as ações de rotina, com garantia de logística e insumos.",
                "% de campanhas realizadas", "100", "2025", "Porcentagem", "100", "Porcentagem", "100", "100"),
            row("5.1.14", "Realizar campanhas de vacinação humana.",
                "Gerar os relatórios de doses aplicadas.", "Relatórios gerados (quadrimestrais)",
                "0", "2025", "Número", "12", "Número", "3", "3"),
            row("5.1.15", "Alcançar as metas das campanhas de vacinação e das ações de rotina realizadas conforme o Programa Nacional de Imunizações (PNI).",
                "Monitorar a cobertura vacinal, com ênfase na prevenção e no controle das doenças imunopreveníveis, considerando todas as vacinas do calendário básico e visando atingir a cobertura determinada pelo Ministério da Saúde.",
                "Relatórios de monitoramento gerados (quadrimestrais)", "0", "2025", "Número", "12", "Número", "3", "3"),
            row("5.1.15", "Alcançar as metas das campanhas de vacinação e das ações de rotina realizadas conforme o Programa Nacional de Imunizações (PNI).",
                "Busca ativa de faltosos.", "Relatório de busca de faltosos (quadrimestrais)",
                "0", "2025", "Número", "12", "Número", "3", "3"),
        ],
        (5, 3): [
            row("5.3.5", "Investigar e monitorar a incidência de acidentes de trabalho",
                "Mapear e analisar o perfil de morbimortalidade relacionada aos acidentes de trabalho, a partir dos registros no SINAN.",
                "Emissão de relatório semestral", "2", "2025", "Número", "8", "Número", "2", "2"),
            row("5.3.5", "Investigar e monitorar a incidência de acidentes de trabalho",
                "Instituir e manter cadastro atualizado das empresas que tiveram acidentes de trabalho graves notificados no SINAN, classificadas segundo as diversas atividades econômicas, com indicação dos fatores de risco que possam ser gerados para os trabalhadores e para o contingente populacional direta ou indiretamente exposto.",
                "Emissão de relatório semestral", "2", "2025", "Número", "8", "Número", "2", "2"),
            row("5.3.6", "Ampliar a cobertura das notificações relacionadas aos acidentes de trabalho",
                "Realizar, no mínimo, 1 (uma) capacitação por ano nas Unidades de Pronto Atendimento, nos hospitais e nos serviços de emergência (SAMU e Corpo de Bombeiros).",
                "Registro das capacitações", "1", "2025", "Número", "4", "Número", "1", "1"),
            row("5.3.6", "Ampliar a cobertura das notificações relacionadas aos acidentes de trabalho",
                "Monitorar semestralmente as notificações no SINAN.",
                "Emissão de relatório semestral", "2", "2025", "Número", "8", "Número", "2", "2"),
            row("5.3.3", "Manter as ações de vigilância em saúde do trabalhador integradas às ações de Vigilância Sanitária",
                "Elaborar cronograma anual de inspeções em conjunto com a VISA, considerando os indicadores de acidentes de trabalho registrados no SINAN.",
                "Cronograma elaborado", "1", "2025", "Número", "4", "Número", "1", "1"),
            row("5.3.3", "Manter as ações de vigilância em saúde do trabalhador integradas às ações de Vigilância Sanitária",
                "Realizar, no mínimo, 12 inspeções sanitárias por ano para avaliar as medidas de prevenção e promoção da saúde do trabalhador.",
                "Registro em Relatório Técnico", "12", "2025", "Número", "48", "Número", "12", "12"),
            row("5.3.4", "Investigar denúncias e surtos de doenças ou agravos relacionados ao ambiente e aos processos de trabalho",
                "Investigar 100% das denúncias e dos surtos relacionados ao ambiente e aos processos de trabalho.",
                "Registros dos Relatórios Técnicos", "100%", "2025", "Percentual", "100%", "Percentual", "100%", "100%"),
            row("5.3.4", "Investigar denúncias e surtos de doenças ou agravos relacionados ao ambiente e aos processos de trabalho",
                "Desenvolver ações conjuntas com o MPT para apuração das responsabilidades e recomendação das medidas necessárias à promoção da saúde dos trabalhadores.",
                "Registro das ações", "1", "2025", "Número", "4", "Número", "1", "1"),
            row("5.3.2", "Manter participação ativa na Comissão Intersetorial de Saúde do Trabalhador e da Trabalhadora (CISTT)",
                "Ofertar, no mínimo, 1 (uma) ação integrada e interinstitucional de capacitação por semestre.",
                "Registro em ata da capacitação", "2", "2025", "Número", "8", "Número", "2", "2"),
            row("5.3.2", "Manter participação ativa na Comissão Intersetorial de Saúde do Trabalhador e da Trabalhadora (CISTT)",
                "Participar e atuar nas reuniões mensais.",
                "Registro em ata das reuniões", "12", "2025", "Número", "48", "Número", "12", "12"),
            row("5.3.2", "Manter participação ativa na Comissão Intersetorial de Saúde do Trabalhador e da Trabalhadora (CISTT)",
                "Realizar, no mínimo, 1 (uma) reunião semestral com o MPT para alinhamento das ações.",
                "Registro em ata", "2", "2025", "Número", "8", "Número", "2", "2"),
            row("5.3.1", "Estruturar equipe mínima para o desenvolvimento das ações de vigilância em saúde do trabalhador",
                "Criar vaga e nomear, no mínimo, 1 (um) engenheiro de segurança do trabalho e 1 (um) técnico de segurança do trabalho.",
                "Profissionais nomeados", "1", "2025", "Número", "2", "Número", "1", "1"),
            row("5.3.1", "Estruturar equipe mínima para o desenvolvimento das ações de vigilância em saúde do trabalhador",
                "Instituir o Setor de Vigilância em Saúde do Trabalhador no organograma da Secretaria Municipal de Saúde, com previsão de função gratificada.",
                "Organograma atualizado e função gratificada instituída", "1", "2025", "Número", "1", "Número", "1", "0"),
            row("5.3.7", "Realizar estudo de viabilidade para implantar o CEREST no município de Varginha",
                "Levantar, junto à Superintendência Regional de Saúde, a disponibilidade microrregional e macrorregional para a implantação do CEREST no município de Varginha.",
                "Emissão de relatório conclusivo referente aos levantamentos realizados",
                "1", "2025", "Número", "1", "Número", "1", "-"),
            row("5.3.7", "Realizar estudo de viabilidade para implantar o CEREST no município de Varginha",
                "Realizar análise de custo e viabilidade.",
                "Emissão de relatório conclusivo referente aos levantamentos realizados",
                "1", "2025", "Número", "1", "Número", "1", "-"),
        ],
        (5, 4): [
            row(
                "5.4.1",
                "Realizar treinamento para os profissionais lotados no setor, visando à execução das rotinas de trabalho",
                "Capacitar os ACE em ações de vigilância e controle das zoonoses.",
                "Realizar pelo menos 1 capacitação por semestre",
                "0", "2025", "Número", "1", "Número", "2", "2",
            ),
            row(
                "5.4.1",
                "Realizar treinamento para os profissionais lotados no setor, visando à execução das rotinas de trabalho",
                "Capacitar os técnicos de enfermagem, ACS e ACE para bloqueios e campanhas antirrábicas.",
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
                "Investigar e monitorar os casos de eventos adversos pós-vacinação.",
                "100% das fichas de notificação de eventos adversos pós-vacinação com preenchimento completo.",
                "0", "2025", "Porcentagem", "100", "Porcentagem", "100", "100",
            ),
            row(
                "5.4.5", "Avaliar a ocorrência de eventos adversos pós-vacinação",
                "Informar, por telefone, todo óbito ou evento grave ocorrido.",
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

MINIMUM_MONITORING_ROWS = {
    "3.6.1": 3,  # Hospital Bom Pastor
    "4.1.7": 4,  # Assistência Farmacêutica
    "5.1.1": 3,  # Vigilância Epidemiológica
    "5.2.2": 4,  # Vigilância Ambiental
    "5.3.2": 3,  # Saúde do Trabalhador
    "6.1.3": 3,  # Vigilância Sanitária
    # The primary-care quality matrix uses visual continuation rows rather
    # than repeated goal codes. These counts make a future grouped indicator
    # a validation error, independently of its wording.
    "2.1.25": 5,
    "2.1.26": 7,
    "2.1.27": 6,
    "2.1.28": 4,
    "2.1.29": 4,
    "2.1.30": 4,
}

UPA_ACTION_STAGES = {
    "3.5.1": ["Cadastro no NOTIVISA atualizado", "Notificações constantes no sistema", "Ações realizadas (relatórios quadrimestrais)"],
    "3.5.2": ["Gestão de riscos implantada", "Pulseira adquirida e implantada", "Ações realizadas (relatórios quadrimestrais)", "% de eventos adversos investigados", "Manter visitas frequentes à beira do leito"],
    "3.5.3": ["Programa implementado", "Diretrizes implementadas", "% de surtos investigados", "% dos controles das infecções nas áreas da Unidade", "% de diminuição de IRAS", "Relatório de controle de Mom (semestral)", "Ações realizadas (relatórios quadrimestrais)"],
    "3.5.6": ["Levantamento técnico inicial e levantamento de documentos", "Elaboração de projeto técnico (PCI)", "Protocolo do Corpo de Bombeiros", "Adequações físicas na UPA, se houver necessidade", "Solicitação de vistoria", "Vistoria do Corpo de Bombeiros", "Emissão do AVCB"],
    "3.5.7": ["Profissionais alocados na UPA (SUSFÁCIL)", "Profissionais alocados na UPA (Setor Administrativo)", "Profissionais alocados na UPA (Fisioterapeutas)", "Profissionais alocados na UPA (Assistentes Sociais)", "Profissionais alocados na UPA (Enfermagem)", "Profissionais alocados na UPA (médicos plantonistas pediatras)", "Profissionais alocados na UPA (Médicos Plantonistas Clínicos Gerais)", "Profissionais alocados na UPA (Médicos Plantonistas Cirurgiões Gerais)"],
    "3.5.8": ["Diagnóstico da situação atual", "Projeto de dimensionamento elétrico", "Orçamento e processo de aquisição para a ampliação", "Adequações estruturais e instalações", "Orçamento e processo de aquisição do equipamento", "Instalação do novo gerador/ampliação do sistema", "Teste final e entrega operacional"],
    "3.5.9": ["Instituição da comissão e publicação da portaria", "Capacitação dos integrantes em gestão documental e Tabela de Temporalidade", "Disponibilização dos instrumentos arquivísticos: adoção da Tabela de Temporalidade Documental (TTD) e do Plano de Classificação", "Diagnóstico do acervo documental de todos os setores da UPA", "Comissão atuante"],
    "3.5.10": ["Diagnóstico - Grau de desgaste dos móveis atuais", "Projeto / Especificações", "Licitação / Contratação", "Fabricação, entregas e instalação"],
    "3.5.11": ["Formalização do diagnóstico e das necessidades assistenciais", "Projeto arquitetônico e layout", "Custos, orçamento e processo administrativo", "Execução da obra", "Instalação de equipamentos, mobília e infraestrutura", "Adequação assistencial e fluxo de atendimento", "Entrega final e funcionamento"],
    "3.5.12": ["Formalização do diagnóstico e das necessidades assistenciais", "Projeto arquitetônico e layout", "Custos, orçamento e processo administrativo", "Execução da obra", "Instalação de equipamentos, mobília e infraestrutura", "Adequação assistencial e fluxo de atendimento", "Entrega final e funcionamento"],
    "3.5.13": ["Formalização do diagnóstico e das necessidades assistenciais", "Projeto arquitetônico e layout", "Custos, orçamento e processo administrativo", "Execução da obra", "Instalação de equipamentos, mobília e infraestrutura", "Adequação assistencial e fluxo de atendimento", "Entrega final e funcionamento"],
    "3.5.14": ["Diagnóstico da necessidade e análise assistencial", "Projeto arquitetônico e adequações estruturais", "Custos, orçamento e processo administrativo", "Execução da obra", "Instalação de equipamentos, mobília e infraestrutura", "Entrega e avaliação inicial"],
}

ATTACHED_UPA_ACTION_STAGES = {
    "3.5.11": [
        "Formalização do diagnóstico e necessidades assistenciais completo",
        "Projeto arquitetônico e layout",
        "Custos, orçamento e processo administrativo",
        "Execução da obra",
        "Instalação de equipamentos, mobília e infraestrutura",
    ],
    "3.5.12": [
        "Formalização do diagnóstico e necessidades assistenciais completo",
        "Projeto arquitetônico e layout",
        "Custos, orçamento e processo administrativo",
        "Execução da obra",
        "Instalação de equipamentos, mobília e infraestrutura",
        "Adequação assistencial e fluxo de atendimento",
        "Entrega final e funcionamento",
    ],
    "3.5.13": [
        "Formalização do diagnóstico e necessidades assistenciais",
        "Projeto arquitetônico e layout",
        "Custos, orçamento e processo administrativo",
        "Execução da obra",
        "Instalação de equipamentos, mobília e infraestrutura",
        "Adequação assistencial e fluxo de atendimento",
        "Entrega final e funcionamento",
    ],
    "3.5.14": [
        "Diagnóstico da necessidade e análise assistencial",
        "Projeto arquitetônico e adequações estruturais",
        "Custos, orçamento e processo administrativo",
        "Execução da obra",
        "Instalação de equipamentos, mobília e infraestrutura",
        "Entrega e avaliação inicial",
    ],
}


def extract() -> OrderedDict[tuple[int, int], list[dict[str, str]]]:
    if not SOURCE.exists():
        raise FileNotFoundError(f"Official PMS source not found: {SOURCE}")

    doc = fitz.open(SOURCE)
    grouped: OrderedDict[tuple[int, int], list[dict[str, str]]] = OrderedDict()
    current_directive: int | None = None
    current_objective: int | None = None
    current_goal: dict[str, str] | None = None
    current_section: tuple[int, int] | None = None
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
                    (
                        cell
                        for cell in cells[1:]
                        if CODE.match(cell) and section_from_code(cell)
                    ),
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
                detected_section = section_from_code(code) if code else (
                    (current_directive, current_objective)
                    if current_directive is not None and current_objective is not None
                    else None
                )

                if code and detected_section in SECTIONS:
                    goal = parse_goal(raw_values, code, has_sector)
                    grouped.setdefault(detected_section, []).append(goal)
                    current_goal = goal
                    current_section = detected_section
                elif current_goal and not is_header(cells) and not directive_match and not objective_match:
                    # Tables may split a long goal/action across two visual rows.
                    # Only append rows that carry substantive content.
                    if any(cells[1:]):
                        expanded = merge_continuation(current_goal, raw_values, has_sector)
                        if expanded and current_section:
                            grouped.setdefault(current_section, []).append(expanded)
                            current_goal = expanded

    # Source-specific manual repairs belong only to the earlier 94-page PMS.
    # The attached DigiSUS matrix is already the authoritative tabular source.
    if SOURCE.name.startswith("PMS_VARGINHA"):
        for section, rows in repaired_rows().items():
            repair_codes = {row["code"] for row in rows}
            grouped[section] = [
                row for row in grouped.get(section, []) if row["code"] not in repair_codes
            ]
            grouped[section].extend(rows)

    for rows in grouped.values():
        rows[:] = [
            row
            for row in rows
            if row["code"] != "3.5.5" and (row["actions"] or row["indicator"])
        ]
        expanded_rows: list[dict[str, str]] = []
        for row in rows:
            # Continuation rows are joined after their cells were individually
            # normalized. Normalize the completed fields once more so a word
            # split across two visual rows is repaired before it is seeded.
            for field, value in row.items():
                row[field] = clean(value)
            if not row["description"]:
                row["description"] = DESCRIPTION_REPAIRS.get(row["code"], "")
            row["actions"] = strip_action_identifier(row["actions"])
            if SOURCE.name.startswith("plano_saude_"):
                stages = ATTACHED_UPA_ACTION_STAGES.get(row["code"])
                numbered = split_numbered_actions(row["actions"] or row["indicator"])
                if stages:
                    for stage in stages:
                        expanded = row.copy()
                        expanded["actions"] = stage
                        expanded["indicator"] = stage
                        expanded_rows.append(expanded)
                elif numbered:
                    for item in numbered:
                        expanded = row.copy()
                        if row["actions"]:
                            expanded["actions"] = item
                        else:
                            expanded["actions"], expanded["indicator"] = action_and_indicator(item)
                        expanded_rows.append(expanded)
                else:
                    # The source has no separate action column for ordinary
                    # one-action goals; the complete goal text is its action.
                    row["actions"] = row["actions"] or row["description"]
                    expanded_rows.append(row)
            else:
                stages = UPA_ACTION_STAGES.get(row["code"])
                if stages:
                    for stage in stages:
                        expanded = row.copy()
                        expanded["actions"] = stage
                        expanded_rows.append(expanded)
                else:
                    expanded_rows.append(row)
        rows[:] = expanded_rows
        # Some source rows are literal duplicates under different reference
        # codes. They cannot represent independent monitoring lines because
        # their complete measurement context is identical.
        unique_rows: list[dict[str, str]] = []
        seen_identities: set[tuple[str, ...]] = set()
        for row in rows:
            identity = tuple(
                row[field]
                for field in (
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
            )
            if identity not in seen_identities:
                seen_identities.add(identity)
                unique_rows.append(row)
        rows[:] = unique_rows
    for rows in grouped.values():
        rows.sort(key=goal_sort_key)
    validate_grouped_rows(grouped)
    return grouped


def validate_grouped_rows(
    grouped: OrderedDict[tuple[int, int], list[dict[str, str]]],
) -> None:
    """Fail fast when source cells would silently collapse monitoring records."""
    all_rows = [row for rows in grouped.values() for row in rows]
    problems: list[str] = []
    rows_by_code: dict[str, list[dict[str, str]]] = {}
    for row in all_rows:
        label = row["code"]
        rows_by_code.setdefault(label, []).append(row)
        if not row["indicator"]:
            problems.append(f"{label}: indicador ausente")
        if ACTION_MARKER.search(row["actions"]):
            problems.append(f"{label}: ações numeradas foram concatenadas")
        for field in ("target2026", "target2027"):
            if ANNUAL_VALUE_SEQUENCE.search(row[field]):
                problems.append(f"{label}: {field} contém valores anuais concatenados")
        if ANNUAL_VALUE_SEQUENCE.search(row["baselineYear"]):
            problems.append(f"{label}: ano-base contém valores concatenados")

    for code, rows in rows_by_code.items():
        has_annual_target = any(
            row["target2026"] or row["target2027"]
            for row in rows
        )
        for row in rows:
            if (
                has_annual_target
                and row["actions"]
                and row["indicator"]
                and not row["target2026"]
                and not row["target2027"]
            ):
                problems.append(f"{code}: linha de monitoramento truncada sem metas anuais")

    minimum_rows = (
        {} if SOURCE.name.startswith("plano_saude_") else MINIMUM_MONITORING_ROWS
    )
    for code, minimum in minimum_rows.items():
        if len(rows_by_code.get(code, [])) < minimum:
            problems.append(
                f"{code}: esperadas ao menos {minimum} linhas de monitoramento, "
                f"encontradas {len(rows_by_code.get(code, []))}"
            )

    if problems:
        raise ValueError("PMS extraction validation failed:\n- " + "\n- ".join(problems))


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