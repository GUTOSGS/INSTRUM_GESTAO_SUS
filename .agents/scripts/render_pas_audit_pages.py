from pathlib import Path
import fitz

source = Path("attached_assets/0_pas_varginha_2026_final_1788293743243.pdf")
output = Path(".agents/outputs/pas-audit-pages")
output.mkdir(parents=True, exist_ok=True)

document = fitz.open(source)
for page_number in (12, 21, 28, 29, 41, 42, 43, 44, 45):
    page = document[page_number - 1]
    page.get_pixmap(matrix=fitz.Matrix(2.5, 2.5), alpha=False).save(
        output / f"page-{page_number:02d}.png"
    )