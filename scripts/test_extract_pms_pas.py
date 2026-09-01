"""Regression tests for approved-plan PAS extraction safeguards."""

from __future__ import annotations

import importlib.util
import json
import unittest
from collections import OrderedDict
from pathlib import Path


MODULE_PATH = Path(__file__).with_name("extract_pms_pas.py")
SPEC = importlib.util.spec_from_file_location("extract_pms_pas", MODULE_PATH)
assert SPEC and SPEC.loader
extractor = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(extractor)


def valid_row() -> dict[str, str]:
    row = extractor.empty_row()
    row.update(
        code="9.9.1",
        description="Meta completa",
        actions="",
        indicator="Indicador completo",
        baselineValue="0",
        baselineYear="2025",
        baselineUnit="Número",
        planTarget="4",
        targetUnit="Número",
        target2026="1",
        target2027="2",
    )
    return row


class PMSExtractionTests(unittest.TestCase):
    def test_pas_confirmed_codes_are_not_left_pending(self) -> None:
        self.assertIn("1.1.36", extractor.PAS_CONFIRMED_CODES)
        self.assertIn("4.1.8", extractor.PAS_CONFIRMED_CODES)
        self.assertNotIn("3.5.5", extractor.PAS_CONFIRMED_CODES)

    def test_numbered_monitoring_cell_is_marked_for_review(self) -> None:
        row = valid_row()
        row["indicator"] = (
            "1-Contratar sistema 2 - Treinar as equipes "
            "3–Implantar o prontuário"
        )

        self.assertTrue(extractor.has_explicit_action_list(row))
        self.assertIn(
            "não separa ação e indicador",
            extractor.review_entry(row)["reason"],
        )

    def test_verified_combined_monitoring_cell_is_split(self) -> None:
        row = valid_row()
        row["code"] = "5.3.1"
        row["indicator"] = (
            "1- Criar vaga e nomear profissionais. Profissionais nomeados."
        )

        extractor.split_approved_monitoring_cell(row)

        self.assertEqual(row["actions"], "Criar vaga e nomear profissionais")
        self.assertEqual(row["indicator"], "Profissionais nomeados.")

    def test_visual_continuation_only_extends_its_source_columns(self) -> None:
        row = valid_row()
        row["description"] = "Ampliar o hospital"
        row["indicator"] = "Construir nova ala"

        extractor.merge_continuation(
            row,
            ["", "", "com novos leitos", "e equipar a unidade", "", ""],
            1,
        )

        self.assertEqual(row["description"], "Ampliar o hospital com novos leitos")
        self.assertEqual(row["indicator"], "Construir nova ala e equipar a unidade")
        self.assertEqual(row["target2026"], "1")

    def test_validator_rejects_concatenated_annual_values(self) -> None:
        row = valid_row()
        row["target2026"] = "50% 80%"

        with self.assertRaisesRegex(ValueError, "valores concatenados"):
            extractor.validate_grouped_rows(OrderedDict({(1, 1): [row]}))

    def test_validator_rejects_incomplete_measurement(self) -> None:
        row = valid_row()
        row["target2027"] = ""

        with self.assertRaisesRegex(ValueError, "meta anual de 2027 ausente"):
            extractor.validate_grouped_rows(OrderedDict({(1, 1): [row]}))

    def test_approved_plan_data_matches_generated_files(self) -> None:
        grouped, pending = extractor.extract_with_review()
        self.assertEqual(len(pending), 44)
        self.assertFalse(any(item["code"].startswith("3.6.") for item in pending))
        self.assertFalse(
            any(
                item["code"].startswith(("5.3.", "6.1."))
                for item in pending
            )
        )

        rows = [row for section in grouped.values() for row in section]
        self.assertEqual(len(rows), 296)
        self.assertTrue(all(row["description"] and row["indicator"] for row in rows))
        self.assertTrue(
            all(
                row["target2026"] and row["target2027"]
                for row in rows
            )
        )

        upa_rows = [row for row in rows if row["code"].startswith("3.5.")]
        self.assertEqual(len(upa_rows), 13)
        self.assertTrue(all(not row["actions"] for row in upa_rows))
        self.assertEqual(
            next(row for row in upa_rows if row["code"] == "3.5.4")["indicator"],
            "Contratação do Sistema através de processo licitatório ou parametrização do sistema da unidade",
        )
        worker_health_rows = [
            row for row in rows if row["code"].startswith("5.3.")
        ]
        sanitation_rows = [
            row for row in rows if row["code"].startswith("6.1.")
        ]
        self.assertEqual(len(worker_health_rows), 15)
        self.assertEqual(len(sanitation_rows), 17)
        self.assertTrue(all(row["actions"] for row in worker_health_rows))
        self.assertTrue(all(row["actions"] for row in sanitation_rows))
        hospital_rows = [
            row for row in rows if row["code"].startswith("3.6.")
        ]
        self.assertEqual(len(hospital_rows), 19)
        self.assertTrue(all(row["actions"] and row["indicator"] for row in hospital_rows))
        self.assertEqual(
            len([row for row in hospital_rows if row["code"] == "3.6.1"]),
            3,
        )
        self.assertEqual(
            len([row for row in hospital_rows if row["code"] == "3.6.2"]),
            8,
        )
        self.assertEqual(
            len([row for row in hospital_rows if row["code"] == "3.6.3"]),
            3,
        )
        self.assertEqual(
            [row["indicator"] for row in hospital_rows if row["code"] == "3.6.1"],
            ["Acelerador adquirido", "Tomógrafo adquirido", "Mamógrafo adquirido"],
        )
        self.assertEqual(
            next(row for row in hospital_rows if row["code"] == "3.6.6")["actions"],
            "Locar um imóvel que comporte os setores administrativos concentrando os serviços administrativos hoje dispersos em prédios alugados, melhorando a eficiência e a operacionalidade",
        )
        self.assertEqual(
            next(
                row for row in worker_health_rows if row["code"] == "5.3.7"
            )["indicator"],
            "Registro em Relatório Técnico.",
        )
        self.assertEqual(
            next(
                row for row in sanitation_rows if row["code"] == "6.1.9"
            )["indicator"],
            "Indicadores elaborados.",
        )
        forbidden_header_text = ("diretriz nº", "objetivo nº", "descrição da meta")
        for row in rows:
            searchable = " ".join(
                (row["description"], row["actions"], row["indicator"])
            ).lower()
            self.assertFalse(
                any(header in searchable for header in forbidden_header_text),
                row["code"],
            )
            if row["code"] not in extractor.APPROVED_MONITORING_INDICATOR_SUFFIXES:
                self.assertFalse(
                    extractor.ACTION_MARKER.search(row["indicator"]),
                    row["code"],
                )

        self.assertEqual(extractor.OUTPUTS, {})


if __name__ == "__main__":
    unittest.main()