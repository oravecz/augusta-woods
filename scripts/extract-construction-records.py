"""Prepare searchable text and review images from already-downloaded original PDFs.
Run: uv run --no-project --with pymupdf python scripts/extract-construction-records.py
"""
import json
from pathlib import Path
import pymupdf

root = Path("output/research/construction-records")
manifest = json.loads((root / "manifest.json").read_text())
images = Path("/tmp/augusta-woods-construction-pages")
images.mkdir(exist_ok=True)
for home in manifest["properties"]:
    for record in home["files"]:
        pdf = pymupdf.open(record["absolutePath"])
        record["pageCount"] = len(pdf)
        pages = []
        for number, page in enumerate(pdf, 1):
            image_path = images / f"{Path(record['filename']).stem}-p{number}.png"
            if not image_path.exists():
                page.get_pixmap(matrix=pymupdf.Matrix(1.25, 1.25)).save(image_path)
            pages.append({"page": number, "text": " ".join(page.get_text().split()), "image": str(image_path)})
        text_file = root / (Path(record["filename"]).stem + ".pages.json")
        text_file.write_text(json.dumps(pages, indent=2))
        record["pageTextFile"] = str(text_file.resolve())
(root / "manifest.json").write_text(json.dumps(manifest, indent=2))
for batch in range(3):
    (root / f"batch-{batch + 1}.json").write_text(json.dumps({**manifest, "properties": manifest["properties"][batch * 15:(batch + 1) * 15]}, indent=2))
print(f"Prepared {sum(len(p['files']) for p in manifest['properties'])} PDFs for review.")
