#!/usr/bin/env python3
"""Check the built site. Prints every problem and exits with 1 if there is one.

Usage: python3 website/tools/check_site.py website/_site

- Every local address leads to a file, and every #… to an element with that id
- Nothing is loaded from another host, by a page or by a style sheet
- Every page has a title, a description, one <h1> and its own canonical address;
  "noindex" is on the pages for unknown addresses and nowhere else
- The two pages for unknown addresses have a title of their own and no relative address
- Every <img> of the marketing page has alt, width and height, in the ratio of the file
- sitemap.xml has every page once; robots.txt names it; the links in llms.txt exist
- The structured data parses, and the icons of site.webmanifest exist
- The credit of the author is there, with every link of the About section
- The documentation does not ask GitHub about the repository
- Every address of the site in README.md, which is read from the repository this
  file is in, leads to a page and to a place on it

Python's standard library only.
"""

import json
import re
import struct
import sys
import xml.etree.ElementTree as ElementTree
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pages import (  # noqa: E402
    NOT_FOUND,
    SITE_URL,
    Page,
    html_pages,
    is_not_found_page,
    local_target,
    page_url,
    srcset,
)

# <link> with one of these is fetched by the browser itself.
LOADED_LINKS = {"stylesheet", "preload", "modulepreload", "prefetch", "preconnect", "dns-prefetch", "icon", "apple-touch-icon", "manifest"}
LOADING_TAGS = {"script", "img", "source", "iframe", "video", "audio", "embed", "track", "input"}
CSS_ADDRESS = re.compile(r"""url\(\s*['"]?([^'")]+)['"]?\s*\)|@import\s+['"]([^'"]+)['"]""")

README = Path(__file__).resolve().parents[2] / "README.md"
README_ADDRESS = re.compile(re.escape(SITE_URL) + r"""[^\s<>()\[\]"'`]*""")

CREDIT = {
    "index.html": ["AUTHOR CREDIT", "Made by Vincent Verdet", "assets/about/vincent-verdet.jpeg"],
    "404.html": ["AUTHOR CREDIT", "Made by Vincent Verdet"],
}
# Compared as whole addresses: the one on GitHub is also the beginning of the repository's.
ABOUT_LINKS = [
    "https://cv.verdet.me",
    "https://github.com/vincentmakes",
    "https://www.linkedin.com/in/vincent-verdet/",
    "https://ko-fi.com/vincentmakes",
]
ABOUT = re.compile(r'<section\b[^>]*\bid="about".*?</section>', re.DOTALL)


def loads(tag) -> list[str]:
    """The addresses that the browser fetches for a tag without being asked."""
    if tag.name == "link":
        return [tag.attrs.get("href", "")] if LOADED_LINKS & set(tag.attrs.get("rel", "").split()) else []
    if tag.name in LOADING_TAGS:
        return [tag.attrs.get("src", ""), tag.attrs.get("poster", ""), *srcset(tag.attrs.get("srcset", ""))]
    return []


def addresses(tag) -> list[str]:
    """Every address a tag has, whether it is loaded or followed."""
    refs = [tag.attrs.get("href", ""), tag.attrs.get("src", ""), *srcset(tag.attrs.get("srcset", ""))]
    return [ref for ref in refs if ref]


def page_title(parsed: Page) -> str:
    # <title> is also an element of SVG, which comes later in the page.
    return next((text for tag in parsed.named("title") if (text := tag.text.strip())), "")


def png_size(file: Path) -> tuple[int, int] | None:
    head = file.read_bytes()[:24]
    return struct.unpack(">II", head[16:24]) if head[:8] == b"\x89PNG\r\n\x1a\n" else None


class Checker:
    def __init__(self, site: Path, readme: Path):
        self.site = site
        self.readme = readme
        self.problems: list[str] = []
        self.pages = {page: Page(page.read_text(encoding="utf-8")) for page in html_pages(site)}
        self.ids = {
            page.resolve(): {tag.attrs["id"] for tag in parsed.tags if "id" in tag.attrs}
            | {tag.attrs["name"] for tag in parsed.named("a") if "name" in tag.attrs}
            for page, parsed in self.pages.items()
        }

    def problem(self, where: Path | str, text: str) -> None:
        name = where.relative_to(self.site).as_posix() if isinstance(where, Path) else where
        self.problems.append(f"{name}: {text}")

    def run(self) -> list[str]:
        for page, parsed in self.pages.items():
            self.check_addresses(page, parsed)
            self.check_head(page, parsed)
            self.check_structured_data(page, parsed)
            self.check_repo_facts(page, parsed)
        if self.site / "docs" / NOT_FOUND not in self.pages:
            self.problem(f"docs/{NOT_FOUND}", "missing")
        for name in ("index.html", NOT_FOUND):
            page = self.site / name
            if page in self.pages:
                self.check_images(page, self.pages[page])
            else:
                self.problem(name, "missing")
        self.check_css()
        self.check_sitemap()
        self.check_llms()
        self.check_manifest()
        self.check_credit()
        self.check_readme()
        return self.problems

    def check_addresses(self, page: Path, parsed: Page) -> None:
        for tag in parsed.tags:
            where = f"line {tag.line}: "
            for ref in filter(None, loads(tag)):
                if not ref.startswith("data:") and local_target(self.site, page, ref) is None:
                    self.problem(page, f"{where}loads {ref} from another host")
            for ref in addresses(tag):
                if fault := self.address_fault(page, ref):
                    self.problem(page, f"{where}{ref}{fault}")

    def address_fault(self, page: Path, ref: str) -> str | None:
        """What is wrong with an address in a page, to be read after the address."""
        if re.match(r"(?!https?:)[a-z][a-z0-9+.-]*:", ref):  # mailto:, data:
            return None
        target = page if ref.startswith("#") else local_target(self.site, page, ref)
        if target is None:
            return None
        if target.is_dir():
            # It works, but through a redirect.
            return " should end with a slash"
        if not target.is_file():
            return " leads to nothing"
        fragment = ref.partition("#")[2]
        ids = self.ids.get(target.resolve())
        if fragment and ids is not None and fragment not in ids:
            return ": no element has this id"
        return None

    def check_head(self, page: Path, parsed: Page) -> None:
        noindex = any("noindex" in value for value in parsed.meta("robots"))
        if not page_title(parsed):
            self.problem(page, "has no title")
        if (count := len(parsed.named("h1"))) != 1:
            self.problem(page, f"has {count} <h1>")
        if is_not_found_page(page):
            if not noindex:
                self.problem(page, "is not marked noindex")
            home = self.pages.get(page.with_name("index.html"))
            if home and page_title(parsed) == page_title(home):
                self.problem(page, "has the title of the home page")
            self.check_absolute(page, parsed)
            return
        if noindex:
            self.problem(page, "is marked noindex")
        if [bool(text.strip()) for text in parsed.meta("description")] != [True]:
            self.problem(page, "does not have one description")
        if parsed.links("canonical") != [page_url(self.site, page)]:
            self.problem(page, f"canonical is {parsed.links('canonical')}, not its own address")

    def check_absolute(self, page: Path, parsed: Page) -> None:
        """The host answers with this page at any depth, where a relative address leads elsewhere."""
        for tag in parsed.tags:
            for ref in addresses(tag):
                if not re.match(r"/|#|[a-z][a-z0-9+.-]*:", ref):
                    self.problem(page, f"line {tag.line}: {ref} is relative: it has to start with a slash")

    def check_structured_data(self, page: Path, parsed: Page) -> None:
        kinds = []
        for tag in parsed.named("script"):
            if tag.attrs.get("type") != "application/ld+json":
                continue
            try:
                kinds.append(json.loads(tag.text).get("@type"))
            except ValueError as error:
                self.problem(page, f"line {tag.line}: structured data does not parse ({error})")
        if page == self.site / "index.html":
            for kind in ("WebSite", "SoftwareApplication", "FAQPage"):
                if kinds.count(kind) != 1:
                    self.problem(page, f"has {kinds.count(kind)} blocks of structured data for {kind}")

    def check_repo_facts(self, page: Path, parsed: Page) -> None:
        """The theme's script finds the link for which it asks api.github.com by an attribute."""
        if page.relative_to(self.site).parts[0] != "docs":
            return
        for tag in parsed.tags:
            # Any data attribute on that link: a theme update may give the one that counts another name.
            link = "md-source" in tag.attrs.get("class", "").split()
            marks = [name for name in tag.attrs if link and name.startswith("data-")]
            if marks or tag.attrs.get("data-md-component") == "source":
                self.problem(
                    page,
                    f"line {tag.line}: {tag.raw} can make the page ask api.github.com about the repository. "
                    "scripts/docs/no_repo_facts.py should have removed its data attribute: see that mkdocs.yml "
                    "names the hook, and fit its pattern to what the theme writes now",
                )

    def check_images(self, page: Path, parsed: Page) -> None:
        for tag in parsed.named("img"):
            where = f"line {tag.line}: "
            if "src" not in tag.attrs:  # The empty one of the lightbox.
                continue
            if not tag.attrs.get("alt"):
                self.problem(page, f"{where}picture without alt")
            size = (tag.attrs.get("width", ""), tag.attrs.get("height", ""))
            if not all(value.isdigit() for value in size):
                self.problem(page, f"{where}picture without width and height")
                continue
            target = local_target(self.site, page, tag.attrs["src"])
            real = png_size(target) if target and target.is_file() else None
            if real and real != (int(size[0]), int(size[1])):
                self.problem(page, f"{where}{target.name} is {real[0]}×{real[1]}, not {size[0]}×{size[1]}")

    def check_css(self) -> None:
        for file in sorted(self.site.rglob("*.css")):
            for match in CSS_ADDRESS.finditer(file.read_text(encoding="utf-8")):
                ref = match[1] or match[2]
                if ref.startswith(("data:", "#")):
                    continue
                target = local_target(self.site, file, ref)
                if target is None:
                    self.problem(file, f"loads {ref} from another host")
                elif not target.is_file():
                    self.problem(file, f"{ref} leads to nothing")

    def check_sitemap(self) -> None:
        file = self.site / "sitemap.xml"
        if not file.is_file():
            self.problem("sitemap.xml", "missing")
            return
        found = [node.text for node in ElementTree.parse(file).iter() if node.tag.endswith("}loc")]
        expected = {page_url(self.site, page) for page in self.pages if not is_not_found_page(page)}
        for url in sorted(expected - set(found)):
            self.problem(file, f"{url} is missing")
        for url in sorted(set(found) - expected):
            self.problem(file, f"{url} is not a page")
        if len(found) != len(set(found)):
            self.problem(file, "has an address twice")
        others = [other for other in self.site.rglob("sitemap*") if other != file]
        for other in others:
            self.problem(other, "a second sitemap")
        robots = self.site / "robots.txt"
        if not robots.is_file() or f"Sitemap: {SITE_URL}sitemap.xml" not in robots.read_text():
            self.problem("robots.txt", "does not name the sitemap")

    def check_llms(self) -> None:
        file = self.site / "llms.txt"
        if not file.is_file():
            self.problem("llms.txt", "missing")
            return
        for url in re.findall(r"\]\(([^)]+)\)", file.read_text(encoding="utf-8")):
            target = local_target(self.site, self.site / "index.html", url)
            if target is not None and not target.is_file():
                self.problem(file, f"{url} leads to nothing")

    def check_manifest(self) -> None:
        file = self.site / "site.webmanifest"
        if not file.is_file():
            self.problem("site.webmanifest", "missing")
            return
        for icon in json.loads(file.read_text(encoding="utf-8"))["icons"]:
            target = self.site / icon["src"]
            if not target.is_file():
                self.problem(file, f"{icon['src']} does not exist")
            elif "{}x{}".format(*png_size(target) or (0, 0)) != icon["sizes"]:
                self.problem(file, f"{icon['src']} is not {icon['sizes']}")

    def check_credit(self) -> None:
        for name, texts in CREDIT.items():
            page = self.site / name
            html = page.read_text(encoding="utf-8") if page.is_file() else ""
            for text in texts:
                if text not in html:
                    self.problem(name, f"the credit of the author is incomplete: {text}")
        page = self.site / "index.html"
        about = ABOUT.search(page.read_text(encoding="utf-8")) if page.is_file() else None
        links = {tag.attrs.get("href") for tag in Page(about[0] if about else "").named("a")}
        for url in ABOUT_LINKS:
            if url not in links:
                self.problem("index.html", f"the credit of the author is incomplete: no link to {url} in #about")

    def check_readme(self) -> None:
        if not self.readme.is_file():
            self.problem("README.md", "missing")
            return
        home = self.site / "index.html"
        for number, line in enumerate(self.readme.read_text(encoding="utf-8").splitlines(), 1):
            for found in README_ADDRESS.findall(line):
                url = found.rstrip(".,;:!?*")  # What follows an address in a sentence.
                fault = self.address_fault(home, url)
                if not fault and local_target(self.site, home, url) not in self.pages:
                    fault = " is not a page"
                if fault:
                    self.problem("README.md", f"line {number}: {url}{fault}")


def main(argv: list[str]) -> int:
    if len(argv) != 2 or not Path(argv[1]).is_dir():
        print("usage: check_site.py <built site>", file=sys.stderr)
        return 2
    checker = Checker(Path(argv[1]), README)
    problems = checker.run()
    for text in problems:
        print(text, file=sys.stderr)
    if problems:
        print(f"check_site: {len(problems)} problems", file=sys.stderr)
        return 1
    print(f"check_site: {len(checker.pages)} pages, no problems")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
