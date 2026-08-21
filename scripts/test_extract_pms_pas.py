"""Regression tests for PMS table extraction safeguards."""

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


def continuation(action: str, indicator: str, target_2026: str = "2") -> list[str]:
    return [
        "",
        "",
        action,
        indicator,
        "0",
        "2025",
        "Número",
        "4",
        "Número",
        target_2026,
        "3",
        "4",
        "5",
    ]


def prior_row() -> dict[str, str]:
    row = extractor.empty_row()
    row.update(
        code="9.9.1",
        description="Meta compartilhada",
        actions="Primeira ação",
        indicator="Primeiro indicador",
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
    def test_numbered_action_starts_a_new_monitoring_row(self) -> None:
        previous = prior_row()

        expanded = extractor.merge_continuation(
            previous,
            continuation("2 - Segunda ação", "Segundo indicador"),
            False,
        )

        self.assertIsNotNone(expanded)
        assert expanded is not None
        self.assertEqual(previous["actions"], "Primeira ação")
        self.assertEqual(expanded["actions"], "2 - Segunda ação")
        self.assertEqual(expanded["indicator"], "Segundo indicador")
        self.assertEqual(expanded["target2026"], "2")

    def test_visual_action_line_starts_a_new_monitoring_row(self) -> None:
        previous = prior_row()
        previous["actions"] = "Primeira ação completa."

        expanded = extractor.merge_continuation(
            previous,
            continuation("Outra ação em linha visual própria", "Outro indicador"),
            False,
        )

        self.assertIsNotNone(expanded)
        assert expanded is not None
        self.assertEqual(previous["indicator"], "Primeiro indicador")
        self.assertEqual(expanded["actions"], "Outra ação em linha visual própria")
        self.assertEqual(expanded["indicator"], "Outro indicador")

    def test_visual_text_continuation_is_merged_into_the_same_row(self) -> None:
        previous = prior_row()
        previous["actions"] = "Registrar as doses no"
        previous["indicator"] = "% de doses registradas no"

        expanded = extractor.merge_continuation(
            previous,
            continuation("sistema em tempo real.", "PEC/SI-PNI", "100%"),
            False,
        )

        self.assertIsNone(expanded)
        self.assertEqual(previous["actions"], "Registrar as doses no sistema em tempo real.")
        self.assertEqual(previous["indicator"], "% de doses registradas no PEC/SI-PNI")
        self.assertEqual(previous["target2026"], "100%")

    def test_visual_indicator_line_in_a_twelve_column_table_starts_a_new_row(self) -> None:
        previous = prior_row()
        previous["actions"] = ""
        previous["indicator"] = "Primeiro indicador"
        values = [
            "",
            "",
            "Segundo indicador visual",
            "",
            "",
            "",
            "",
            "",
            "",
            "",
            "",
            "",
        ]

        expanded = extractor.merge_continuation(previous, values, False)

        self.assertIsNotNone(expanded)
        assert expanded is not None
        self.assertEqual(previous["indicator"], "Primeiro indicador")
        self.assertEqual(expanded["indicator"], "Segundo indicador visual")
        self.assertEqual(expanded["target2026"], "1")

    def test_year_range_is_not_treated_as_an_action_number(self) -> None:
        action = "Atualizar o PMS 2026–2029 com relatórios anuais."

        self.assertIsNone(extractor.ACTION_ITEM.match(action))
        self.assertEqual(extractor.strip_action_identifier(action), action)
        self.assertIn("2026–2029", extractor.clean(action))

    def test_validator_rejects_concatenated_annual_values(self) -> None:
        row = prior_row()
        row["target2026"] = "50% 80%"
        grouped = OrderedDict({(1, 1): [row]})

        with self.assertRaisesRegex(
            ValueError,
            "valores anuais concatenados",
        ):
            extractor.validate_grouped_rows(grouped)

    def test_validator_rejects_truncated_row_when_a_sibling_has_targets(self) -> None:
        truncated = prior_row()
        truncated["target2026"] = ""
        truncated["target2027"] = ""
        complete = prior_row()
        grouped = OrderedDict({(1, 1): [truncated, complete]})

        with self.assertRaisesRegex(
            ValueError,
            "linha de monitoramento truncada sem metas anuais",
        ):
            extractor.validate_grouped_rows(grouped)

    def test_official_sections_remain_separated_and_seed_files_match(self) -> None:
        grouped = extractor.extract()
        rows_by_code: dict[str, list[dict[str, str]]] = {}
        for rows in grouped.values():
            for row in rows:
                rows_by_code.setdefault(row["code"], []).append(row)

        for code, minimum in extractor.MINIMUM_MONITORING_ROWS.items():
            self.assertGreaterEqual(len(rows_by_code.get(code, [])), minimum, code)

        expected_counts = {
            "2.1.25": 5,
            "2.1.26": 7,
            "2.1.27": 6,
            "2.1.28": 4,
            "2.1.29": 4,
            "2.1.30": 4,
            "5.1.17": 1,
            "5.1.20": 1,
            "5.1.23": 1,
            "5.3.5": 2,
            "5.3.6": 2,
        }
        for code, count in expected_counts.items():
            self.assertEqual(len(rows_by_code.get(code, [])), count, code)
            for row in rows_by_code[code]:
                self.assertTrue(row["description"], code)
                self.assertTrue(row["indicator"], code)
                self.assertTrue(row["target2026"], code)
                self.assertTrue(row["target2027"], code)

        for year, output in extractor.OUTPUTS.items():
            self.assertEqual(
                json.loads(output.read_text(encoding="utf-8")),
                extractor.build_dataset(year, grouped),
                output.name,
            )


if __name__ == "__main__":
    unittest.main()