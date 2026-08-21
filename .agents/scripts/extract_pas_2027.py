"""Extract a visual and positional reference from the PAS 2027 PDF."""

from __future__ import annotations

import json
from pathlib import Path

import fitz


SOURCE = Path("attached_assets/PAS_2027-4-58_1787272350863.pdf")
OUTPUT_DIR = Path(".agents/outputs/pas_2027")
REFERENCE_PAGES = (0, 3, 11, 23, 35, 47, 54)


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    document = fitz.open(SOURCE)
    manifest: dict[str, object] = {
        "source": str(SOURCE),
        "pages": document.page_count,
        "reference_pages": [],
    }

    for page_index in REFERENCE_PAGES:
        page = document[page_index]
        image_path = OUTPUT_DIR / f"page-{page_index + 1:02d}.png"
        page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False).save(image_path)

        blocks = []
        for block in page.get_text("dict")["blocks"]:
            if block["type"] != 0:
                continue
            text = " ".join(
                span["text"].strip()
                for line in block["lines"]
                for span in line["spans"]
                if span["text"].strip()
            )
            if text:
                blocks.append({"bbox": block["bbox"], "text": text})

        manifest["reference_pages"].append(
            {
                "page": page_index + 1,
                "image": str(image_path),
                "text_blocks": blocks,
            }
        )

    (OUTPUT_DIR / "reference.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(f"Extracted {document.page_count} pages to {OUTPUT_DIR}")


if __name__ == "__main__":
    main()