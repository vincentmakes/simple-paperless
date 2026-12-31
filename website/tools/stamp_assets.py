#!/usr/bin/env python3
"""Give the addresses of the pictures a version.

Usage: python3 website/tools/stamp_assets.py website/_site

/assets/* stays in a browser's cache for a month (_headers), and the file names do not
change. So src, srcset and href of <img>, <source> and <a> get ?v=<version> when they
lead to a file under assets/: after a change it is another address, and nobody sees an
old picture. The version is one for all, a checksum over everything in that folder.

Not <link>: the preload of the font must stay the address that the CSS has, or the
browser loads it twice. Not og:image, which others keep in their own way.

Python's standard library only.
"""

import hashlib
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pages import Page, html_pages, local_target, srcset  # noqa: E402

ATTRIBUTES = {"img": ("src", "srcset"), "source": ("srcset",), "a": ("href",)}


class StampError(Exception):
    pass


def version(site: Path) -> str:
    assets = site / "assets"
    checksum = hashlib.sha256()
    for file in sorted(path for path in assets.rglob("*") if path.is_file()):
        content = file.read_bytes()
        # Name and length too, so that no two folders can run into the same text.
        checksum.update(f"{file.relative_to(assets).as_posix()}\0{len(content)}\0".encode())
        checksum.update(content)
    return checksum.hexdigest()[:10]


def stamp(site: Path, page: Path, html: str, stamped_with: str) -> tuple[str, int]:
    assets = site / "assets"
    count = 0
    # From the end, so that the places of the tags before stay right.
    for tag in reversed(Page(html).named(*ATTRIBUTES)):
        raw = tag.raw
        for attribute in ATTRIBUTES[tag.name]:
            value = tag.attrs.get(attribute, "")
            for ref in srcset(value) if attribute == "srcset" else [value]:
                target = local_target(site, page, ref) if ref else None
                if target is None or assets not in target.parents:
                    continue
                if "?" in ref:
                    raise StampError(f"{page.name}:{tag.line}: {ref} already has a query")
                if not target.is_file():
                    raise StampError(f"{page.name}:{tag.line}: {ref} does not exist")
                raw = re.sub(rf'(?<=["\s]){re.escape(ref)}(?=["\s])', f"{ref}?v={stamped_with}", raw)
                count += 1
        html = html[: tag.start] + raw + html[tag.start + len(tag.raw) :]
    return html, count


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("usage: stamp_assets.py <built site>", file=sys.stderr)
        return 2
    site = Path(argv[1])
    current = version(site)
    results = []
    try:
        for page in html_pages(site):
            html = page.read_text(encoding="utf-8")
            results.append((page, *stamp(site, page, html, current)))
    except StampError as error:
        print(f"stamp_assets: {error}", file=sys.stderr)
        return 1
    total = 0
    for page, html, count in results:
        if count:
            page.write_text(html, encoding="utf-8")
            total += count
    print(f"stamp_assets: version {current} on {total} addresses")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
