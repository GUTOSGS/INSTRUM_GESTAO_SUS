"""Regression tests for annual PAS action decomposition."""

from __future__ import annotations

import json
import re
import tempfile
import unittest
from pathlib import Path

from scripts import extract_pas_2026, extract_pas_2027


PROJECT_ROOT = Path(__file__).resolve().parent.parent


class PASOfficialActionsTests(unittest.TestCase):
    def test_annual_extractors_reproduce_versioned_datasets(self) -> None:
        extractors = {
            2026: extract_pas_2026,
            2027: extract_pas_2027,
        }

        with tempfile.TemporaryDirectory() as temporary_directory:
            temporary_path = Path(temporary_directory)
            for year, extractor in extractors.items():
                with self.subTest(year=year):
                    generated_path = temporary_path / f"pas_{year}.json"
                    versioned_path = PROJECT_ROOT / f"data/pas_{year}.json"
                    original_output = extractor.OUTPUT
                    try:
                        extractor.OUTPUT = generated_path
                        extractor.main()
                    finally:
                        extractor.OUTPUT = original_output

                    generated = json.loads(generated_path.read_text(encoding="utf-8"))
                    versioned = json.loads(versioned_path.read_text(encoding="utf-8"))
                    self.assertEqual(
                        generated,
                        versioned,
                        f"PAS {year} regenerated data differs from {versioned_path}",
                    )

    def test_required_official_rows_are_fillable(self) -> None:
        for year in (2026, 2027):
            dataset = json.loads(
                (PROJECT_ROOT / f"data/pas_{year}.json").read_text()
            )
            rows = [row for section in dataset for row in section["rows"]]
            codes = [row["code"] for row in rows]

            self.assertTrue(all(re.fullmatch(r"\d+\.\d+\.\d+", code) for code in codes))
            self.assertTrue(
                all(
                    not row["baselineYear"]
                    or re.fullmatch(r"20\d{2}", row["baselineYear"])
                    for row in rows
                )
            )
            self.assertIn("1.1.9", codes)
            self.assertIn("1.1.10", codes)
            self.assertTrue(all(f"1.1.{number}" in codes for number in range(36, 55)))
            self.assertEqual(codes.count("2.1.3"), 2)
            self.assertEqual(codes.count("2.2.4"), 2)
            self.assertIn("2.2.5", codes)
            self.assertNotIn("2.2.6", codes)
            self.assertNotIn("3.5.5", codes)
            for code in ("3.1.1", "3.1.2", "3.1.3", "3.1.12", "3.1.13", "3.2.8"):
                self.assertIn(code, codes)
            for number in range(1, 9):
                self.assertIn(f"4.1.{number}", codes)
            self.assertEqual(codes.count("4.1.7"), 8)
            self.assertEqual(codes.count("4.1.8"), 4)

    def test_annual_sources_are_not_copies(self) -> None:
        pas_2026 = json.loads((PROJECT_ROOT / "data/pas_2026.json").read_text())
        pas_2027 = json.loads((PROJECT_ROOT / "data/pas_2027.json").read_text())
        self.assertNotEqual(pas_2026, pas_2027)


if __name__ == "__main__":
    unittest.main()