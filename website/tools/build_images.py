#!/usr/bin/env python3
"""Write the pictures of the marketing page from those in docs/.

Usage: python3 website/tools/build_images.py docs website/_site/assets/screens

docs/screenshots/*.png and docs/workflow.png are the one source of all pictures.
Each gives three files:

  <name>-<width>.webp   in two widths, for the page (<picture> with srcset)
  <name>.png            as it is, for the large view and for old browsers

Needs Pillow.
"""

import shutil
import sys
from pathlib import Path

from PIL import Image

# Twice the size at which the page shows a picture, for screens with small pixels,
# and half of that. The name says the kind; index.html names the same widths.
WIDTHS = {"phone": (390, 780), "workflow": (920, 1840)}
DESKTOP_WIDTHS = (900, 1800)

QUALITY = 86


def widths(name: str) -> tuple[int, int]:
    return next((w for kind, w in WIDTHS.items() if kind in name), DESKTOP_WIDTHS)


def sources(docs: Path) -> list[Path]:
    return sorted([*docs.glob("screenshots/*.png"), *docs.glob("workflow.png")])


def convert(source: Path, out: Path) -> None:
    shutil.copyfile(source, out / source.name)
    with Image.open(source) as picture:
        # The rounded corners of the workflow picture are transparent; the others have no alpha.
        picture = picture.convert("RGBA" if "A" in picture.getbands() else "RGB")
        for width in widths(source.stem):
            if width > picture.width:
                raise SystemExit(f"build_images: {source} is narrower than {width} px")
            height = round(picture.height * width / picture.width)
            small = picture.resize((width, height), Image.Resampling.LANCZOS)
            small.save(out / f"{source.stem}-{width}.webp", quality=QUALITY, method=6)


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print("usage: build_images.py <docs folder> <output folder>", file=sys.stderr)
        return 2
    docs, out = Path(argv[1]), Path(argv[2])
    found = sources(docs)
    if not found:
        print(f"build_images: no pictures in {docs}", file=sys.stderr)
        return 1
    out.mkdir(parents=True, exist_ok=True)
    for source in found:
        convert(source, out)
    print(f"build_images: {len(found)} pictures, each as PNG and as WebP in two widths")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
