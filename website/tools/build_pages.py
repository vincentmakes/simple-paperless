#!/usr/bin/env python3
"""Write what can be read off the built pages, so that nobody has to keep it in step.

Usage: python3 website/tools/build_pages.py website/_site

- The FAQPage block (JSON-LD) in the index.html of every language, from the questions people
  see there: the <details> inside the element with data-faq.
- sitemap.xml with the canonical address of every page, those of the documentation
  included. MkDocs' own docs/sitemap.xml is removed, so that there is one. It has no
  <lastmod>: a clone without history, as Cloudflare Pages makes it, cannot tell.

Python's standard library only.
"""

import json
import re
import sys
from pathlib import Path
from xml.sax.saxutils import escape

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pages import Page, home_pages, html_pages, is_not_found_page  # noqa: E402

FAQ = re.compile(r'<div class="faq" data-faq>(.*?)</div>', re.DOTALL)
QUESTION = re.compile(r"<details>\s*<summary>(.*?)</summary>\s*<p>(.*?)</p>\s*</details>", re.DOTALL)


class BuildError(Exception):
    pass


def plain(html: str) -> str:
    """The text of a piece of HTML, as a reader sees it."""
    text = Page(f"<div>{html}</div>").tags[0].text
    return re.sub(r"\s+", " ", text).strip()


def questions(html: str) -> list[tuple[str, str]]:
    block = FAQ.search(html)
    if not block:
        raise BuildError('index.html has no <div class="faq" data-faq>')
    found = [(plain(q), plain(a)) for q, a in QUESTION.findall(block[1])]
    if not found or len(found) != block[1].count("<details"):
        raise BuildError("a question is not <details><summary>…</summary><p>…</p></details>")
    return found


def faq_block(found: list[tuple[str, str]]) -> str:
    data = {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
            {
                "@type": "Question",
                "name": question,
                "acceptedAnswer": {"@type": "Answer", "text": answer},
            }
            for question, answer in found
        ],
    }
    # "</" would end the script element, wherever it stands in it.
    body = json.dumps(data, ensure_ascii=False, indent=2).replace("</", "<\\/")
    return f'  <script type="application/ld+json">\n{body}\n  </script>\n'


def add_faq(html: str) -> tuple[str, int]:
    if '"FAQPage"' in html:
        raise BuildError("index.html already has a FAQPage block (built twice?)")
    found = questions(html)
    return html.replace("</head>", faq_block(found) + "</head>", 1), len(found)


def addresses(site: Path) -> list[str]:
    found = []
    for page in html_pages(site):
        if is_not_found_page(page):
            continue
        canonical = Page(page.read_text(encoding="utf-8")).links("canonical")
        if len(canonical) != 1:
            raise BuildError(f"{page.relative_to(site)} has {len(canonical)} canonical links")
        found.append(canonical[0])
    # The main page first, then by address.
    return sorted(found, key=lambda url: (url.count("/"), url) if url.count("/") == 3 else (9, url))


def sitemap(urls: list[str]) -> str:
    entries = "".join(f"  <url><loc>{escape(url)}</loc></url>\n" for url in urls)
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        f"{entries}</urlset>\n"
    )


def build(site: Path) -> str:
    homes = {page: add_faq(page.read_text(encoding="utf-8")) for page in home_pages(site)}
    urls = addresses(site)
    for page, (html, _) in homes.items():
        page.write_text(html, encoding="utf-8")
    (site / "sitemap.xml").write_text(sitemap(urls), encoding="utf-8")
    for name in ("sitemap.xml", "sitemap.xml.gz"):
        (site / "docs" / name).unlink(missing_ok=True)
    count = sum(found for _, found in homes.values())
    return f"{count} questions on {len(homes)} pages, {len(urls)} addresses in sitemap.xml"


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("usage: build_pages.py <built site>", file=sys.stderr)
        return 2
    try:
        print(f"build_pages: {build(Path(argv[1]))}")
    except BuildError as error:
        print(f"build_pages: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
