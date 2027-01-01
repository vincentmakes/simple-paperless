"""What the tools beside this file know about the pages of a built site."""

from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit

SITE_URL = "https://simple-paperless.verdet.me/"

# The page for unknown addresses. MkDocs writes one for /docs/ as well.
NOT_FOUND = "404.html"

VOID = frozenset("area base br col embed hr img input link meta source track wbr".split())


def html_pages(site: Path) -> list[Path]:
    return sorted(site.rglob("*.html"))


def home_pages(site: Path) -> list[Path]:
    """The marketing page in English, and in every other language: a folder with an index.html."""
    others = sorted(page for page in site.glob("*/index.html") if page.parent.name != "docs")
    return [site / "index.html", *others]


def is_not_found_page(page: Path) -> bool:
    return page.name == NOT_FOUND


def page_url(site: Path, page: Path) -> str:
    """The address a page is served at: a folder instead of its index.html."""
    path = page.relative_to(site).as_posix()
    return urljoin(SITE_URL, path.removesuffix("index.html"))


def local_target(site: Path, page: Path, ref: str) -> Path | None:
    """The file that an address in a page leads to; None if it is on another host.

    An address on the site's own host counts as local, however it is written. The
    file does not have to exist.
    """
    url = urlsplit(urljoin(page_url(site, page), ref.strip()))
    own = urlsplit(SITE_URL)
    if (url.scheme, url.netloc) != (own.scheme, own.netloc):
        return None
    target = site / unquote(url.path).lstrip("/")
    return target / "index.html" if url.path.endswith("/") else target


class Tag:
    def __init__(self, name: str, attrs: dict[str, str], line: int, raw: str, start: int):
        self.name = name
        self.attrs = attrs
        self.line = line
        self.raw = raw
        self.start = start
        self.text = ""


class Page(HTMLParser):
    """All start tags of a page in their order, each with the text inside it."""

    def __init__(self, html: str):
        super().__init__(convert_charrefs=True)
        self.tags: list[Tag] = []
        self.comments: list[str] = []
        self._open: list[Tag] = []
        self._lines = [0]
        for line in html.splitlines(keepends=True):
            self._lines.append(self._lines[-1] + len(line))
        self.feed(html)
        self.close()

    def handle_starttag(self, tag, attrs):
        line, column = self.getpos()
        found = Tag(
            tag,
            {name: value or "" for name, value in attrs},
            line,
            self.get_starttag_text(),
            self._lines[line - 1] + column,
        )
        self.tags.append(found)
        if tag not in VOID:
            self._open.append(found)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID:
            self._open.pop()

    def handle_endtag(self, tag):
        # Optional end tags (</li>, </p>) may be left out: close up to the match.
        for i in range(len(self._open) - 1, -1, -1):
            if self._open[i].name == tag:
                del self._open[i:]
                return

    def handle_data(self, data):
        for tag in self._open:
            tag.text += data

    def handle_comment(self, data):
        self.comments.append(data)

    def named(self, *names: str) -> list[Tag]:
        return [tag for tag in self.tags if tag.name in names]

    def meta(self, name: str) -> list[str]:
        return [
            tag.attrs.get("content", "")
            for tag in self.named("meta")
            if name in (tag.attrs.get("name"), tag.attrs.get("property"))
        ]

    def links(self, rel: str) -> list[str]:
        return [
            tag.attrs.get("href", "")
            for tag in self.named("link")
            if rel in tag.attrs.get("rel", "").split()
        ]


def srcset(value: str) -> list[str]:
    """The addresses in a srcset attribute."""
    return [item.split()[0] for item in value.split(",") if item.strip()]
