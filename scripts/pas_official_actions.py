"""Corrections verified against the official PAS 2026 and PAS 2027 tables."""

from __future__ import annotations

import re
from copy import deepcopy


EXCLUDED_FILLABLE_CODES = {"2.2.6", "3.5.5"}


def _without_number(value: str) -> str:
    return re.sub(r"^\s*\d+\s*[.\-–]\s*", "", value).strip()


def _clone(row: dict[str, str], **changes: str) -> dict[str, str]:
    result = deepcopy(row)
    result.update(changes)
    return result


def _split_measurement(
    row: dict[str, str],
    measurements: list[tuple[str, str, str, str, str, str]],
) -> list[dict[str, str]]:
    return [
        _clone(
            row,
            indicator=indicator,
            baselineValue=baseline,
            baselineYear=baseline_year,
            baselineUnit=unit,
            planTarget=plan,
            targetUnit=unit,
            target2026=annual_2026,
        )
        for indicator, baseline, baseline_year, unit, plan, annual_2026 in measurements
    ]


def _pharmacy_rows(year: int) -> list[dict[str, str]]:
    is_2026 = year == 2026
    baseline_year = "2026" if is_2026 else "2025"

    def row(
        code: str,
        description: str,
        action: str,
        indicator: str,
        baseline: str,
        unit: str,
        plan: str,
        target_2026: str,
        target_2027: str,
    ) -> dict[str, str]:
        return {
            "code": code,
            "description": description,
            "actions": _without_number(action),
            "indicator": indicator,
            "sector": "",
            "baselineValue": baseline,
            "baselineYear": baseline_year,
            "baselineUnit": unit,
            "planTarget": plan,
            "targetUnit": unit,
            "target2026": target_2026,
            "target2027": "" if is_2026 else target_2027,
        }

    rows = [
        row(
            "4.1.1",
            "Assegurar que toda a população tenha acesso regular a medicamentos essenciais, de forma segura, eficaz e de qualidade.",
            "1 - Solicitar a aquisição de medicamentos básicos e essenciais de acordo com a RENAME e legislações vigentes",
            "% dos medicamentos básicos adquiridos",
            "100",
            "%",
            "100%",
            "100",
            "100",
        ),
        row(
            "4.1.1",
            "Assegurar que toda a população tenha acesso regular a medicamentos essenciais, de forma segura, eficaz e de qualidade.",
            "2 - Abastecer a rede municipal (farmácia) de saúde com medicamentos básicos, essenciais e insumos que cabem à Assistência Farmacêutica",
            "% das farmácias abastecidas com todos os medicamentos e insumos",
            "100",
            "%",
            "100%",
            "100",
            "100",
        ),
        row(
            "4.1.2",
            "Elaborar e implantar a Relação Municipal de Medicamentos Essenciais, garantindo sua atualização anual e compatibilidade com a RENAME (Relação Nacional de Medicamentos Essenciais).",
            "1 - Criação da Relação Municipal de Medicamentos Essenciais, com revisão permanente",
            "REMUME criada (revisões semestrais)",
            "0.00",
            "Número",
            "8.00",
            "2",
            "2",
        ),
        row(
            "4.1.3",
            "Fortalecer a gestão de estoques de medicamentos no CAF e nas unidades de saúde, por meio de processos padronizados e uso de ferramentas informatizadas.",
            "1 - Implantar a gestão de estoque nas farmácias, através de código de barras evitando perdas de medicamentos por prazo de validade e lotes específicos.",
            "% de farmácias com gestão de estoque implantada",
            "0.00",
            "%",
            "100%",
            "60",
            "80",
        ),
        row(
            "4.1.3",
            "Implementar programas regulares de capacitação para farmacêuticos e ajudantes, assegurando o desenvolvimento de competências em gestão e uso racional de medicamentos.",
            "1 - Instituir momentos de capacitação aos profissionais da Assistência Farmacêutica (AF)",
            "% de profissionais capacitados",
            "0.00",
            "%",
            "100%",
            "100.00",
            "100.00",
        ),
    ]

    description_414 = (
        "Implantar e consolidar a atenção farmacêutica nas unidades de saúde, "
        "visando orientar os usuários e promover o uso seguro e racional dos medicamentos."
    )
    rows.extend(
        [
            row("4.1.4", description_414, "1 - Criar e estruturar a Atenção Farmacêutica nas Unidades Convencionais e Saúde da Família", "% de unidades com atenção farmacêutica instituída", "0.00", "%", "100%", "25.00", "50.00"),
            row("4.1.4", description_414, "2 - Nomear e implantar o auxiliar de farmácia no âmbito de apoio para outras atividades. Criar estrutura adequada para as farmácias e consultório farmacêutico", "Número de auxiliares nomeados", "0.00", "Número", "11.00", "5.00", "6.00"),
            row("4.1.4", description_414, "3 - Elaborar protocolos e parâmetros para farmácia clínica no âmbito municipal", "Protocolo confeccionado", "0.00", "Número", "1.00", "1.00", "0.00"),
            row("4.1.5", "Fortalecer as ações de regulação e vigilância sanitária de medicamentos, garantindo sua qualidade, segurança e eficácia no município.", "1 - Organização das atividades de vigilância sanitária de medicamentos", "% das farmácias municipais com alvará da VISA", "0.00", "%", "100.00", "100.00", "100.00"),
            row("4.1.6", "Retomar a atuação da Comissão de Farmácia e Terapêutica.", "1 - Realizar as reuniões periódicas conforme cronograma anual", "Cronograma anual das reuniões e respectivas atas", "0.00", "Número", "1.00", "1.00", "1.00"),
        ]
    )

    description_417 = (
        "Implantar e estruturar novas unidades de farmácia pública, garantindo "
        "maior cobertura e equidade no acesso aos medicamentos."
    )
    actions_417 = [
        "Implantar e estruturar novas unidades de farmácia pública.",
        "Realizar diagnóstico territorial para identificar regiões com maior demanda e carência de cobertura farmacêutica.",
        "Elaborar projeto de expansão da rede de farmácias públicas, incluindo estudo de viabilidade e plano de investimento.",
        "Buscar recursos financeiros junto às esferas estadual e federal (Ministério da Saúde, programas do SUS).",
        "Reformar e adequar espaços físicos existentes para instalação de novas unidades.",
        "Contratar e capacitar profissionais farmacêuticos e auxiliares para atuarem nas novas unidades.",
        "Implementar sistema informatizado integrado de gestão de estoques e dispensação entre todas as farmácias públicas.",
        "Monitorar indicadores de cobertura e acesso, como número de atendimentos, consumo de medicamentos e satisfação dos usuários.",
    ]
    rows.extend(
        row(
            "4.1.7",
            description_417,
            action,
            "% das farmácias municipais implantadas no município (1 = sim; 0 = não)",
            "0.00",
            "Número",
            "1.00",
            "1.00",
            "1.00",
        )
        for action in actions_417
    )

    description_418 = (
        "Implementar a descentralização da assistência farmacêutica no município, "
        "garantindo autonomia, eficiência e regularidade no fornecimento de medicamentos nas unidades de saúde."
    )
    rows.extend(
        row(
            "4.1.8",
            description_418,
            action,
            "Etapa concluída (1 = sim; 0 = não)",
            "0",
            "Número",
            "1.00",
            "1",
            "1",
        )
        for action in (
            "Planejamento e diagnóstico",
            "Estruturação das unidades descentralizadas",
            "Capacitação das equipes",
            "Implementação do sistema de gestão descentralizado",
        )
    )
    return rows


def apply_official_action_review(
    dataset: list[dict[str, object]], year: int
) -> list[dict[str, object]]:
    """Apply only decompositions explicitly verified in each annual PAS."""
    for section in dataset:
        rows = section["rows"]
        assert isinstance(rows, list)
        reviewed: list[dict[str, str]] = []
        decomposed_codes: set[str] = set()
        for row in rows:
            if row["code"] in EXCLUDED_FILLABLE_CODES:
                continue
            if row["description"].strip().lower().startswith("descrição para os indicadores"):
                continue
            years = re.findall(r"20\d{2}", row["baselineYear"])
            if years:
                row["baselineYear"] = years[0]
            elif re.fullmatch(r"20\d{2}", row["baselineValue"]):
                row["baselineValue"], row["baselineYear"] = row["indicator"], row["baselineValue"]
                row["indicator"] = row["actions"]
                row["actions"] = ""
            elif re.fullmatch(r"20\d{2}", row["baselineUnit"]):
                row["baselineYear"], row["baselineUnit"] = row["baselineUnit"], ""
            if row["code"] in {"1.1.91.1.10", "1.1.9 1.1.10"}:
                common = {
                    **row,
                    "description": "Estruturar o Setor de Educação Permanente em Saúde para ofertar capacitações regulares aos profissionais da SEMUS.",
                }
                reviewed.extend(
                    [
                        _clone(
                            common,
                            code="1.1.9",
                            indicator="Número médio anual de ações de educação permanente realizadas pela SEMUS.",
                        ),
                        _clone(
                            common,
                            code="1.1.10",
                            indicator="Manter a capacitação e educação permanente com revisão dos protocolos.",
                        ),
                    ]
                )
                continue
            if row["code"] == "2.1.3":
                if row["code"] in decomposed_codes:
                    continue
                decomposed_codes.add(row["code"])
                baseline_year = (row["baselineYear"] or str(year)).split()[0]
                reviewed.extend(
                    _split_measurement(
                        row,
                        [
                            ("Número de unidades construídas", "0", baseline_year, "Número", "≥1", "≥1"),
                            ("Número de unidades adequadas", "0", baseline_year, "Número", "≥4", "≥1"),
                        ],
                    )
                )
            elif row["code"] == "2.2.4":
                if row["code"] in decomposed_codes:
                    continue
                decomposed_codes.add(row["code"])
                baseline_year = (row["baselineYear"] or str(year)).split()[0]
                reviewed.extend(
                    _split_measurement(
                        row,
                        [
                            ("Relatório do levantamento", "0.00", baseline_year, "Número", "1", "1"),
                            ("% das deficiências adequadas", "0.00", baseline_year, "%", "100%", "50%"),
                        ],
                    )
                )
            else:
                reviewed.append(row)
        section["rows"] = reviewed

    pharmacy = next(
        section
        for section in dataset
        if section["directiveSlug"] == "assistencia-farmaceutica"
    )
    pharmacy["rows"] = _pharmacy_rows(year)
    return dataset