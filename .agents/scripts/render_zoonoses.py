import fitz
from pathlib import Path

source = Path("attached_assets/PMS_VARGINHA_2026_2029_20_JANEIRO_2026_final_corrigido_(1)-94-_1787276166198.pdf")
output = Path(".agents/outputs")
output.mkdir(parents=True, exist_ok=True)
document = fitz.open(source)

for number, page in enumerate(document):
    if number + 1 not in {50, 51}:
        continue
    for segment, clip in enumerate(
        (
            fitz.Rect(0, 0, page.rect.width, page.rect.height / 2),
            fitz.Rect(0, page.rect.height / 2, page.rect.width, page.rect.height),
        ),
        start=1,
    ):
        pixmap = page.get_pixmap(matrix=fitz.Matrix(3.5, 3.5), clip=clip)
        pixmap.save(output / f"zoonoses-page-{number + 1}-part-{segment}.png")
    print(f"Rendered page {number + 1}")