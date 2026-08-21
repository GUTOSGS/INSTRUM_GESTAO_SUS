from pathlib import Path
import fitz

source = Path("attached_assets/plano_saude_2026_20260821091602_1787314754005.pdf")
out = Path(".agents/outputs/plano_saude_pages")
out.mkdir(parents=True, exist_ok=True)

doc = fitz.open(source)
for page_number in [1, 4, 5, 14, 15, 16, 17, 18]:
    page = doc[page_number - 1]
    pix = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
    pix.save(out / f"page-{page_number:02d}.png")
    print(f"rendered page {page_number}: {page.rect}")