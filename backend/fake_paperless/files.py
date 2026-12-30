"""Draws the files behind the demo documents: real PDFs, photos and page thumbnails."""

from __future__ import annotations

import datetime as dt
import io
import random
import re
import textwrap
from functools import lru_cache

from fpdf import FPDF
from PIL import Image, ImageDraw, ImageFont

from fake_paperless.seed import Document

_INK = (45, 50, 58)
_ACCENTS = [(31, 120, 180), (178, 73, 60), (51, 130, 80), (106, 61, 154), (190, 120, 20)]


def _accent(document: Document) -> tuple[int, int, int]:
    return _ACCENTS[(document.correspondent or 0) % len(_ACCENTS)]


def original_file(document: Document) -> bytes:
    data = _as_uploaded(document)
    return turn_pdf(data, document.turned) if document.turned else data


def _as_uploaded(document: Document) -> bytes:
    if document.upload is not None:
        return document.upload
    if document.mime_type == "image/jpeg":
        return _photo(document.id, document.content)
    return _pdf(
        document.id, document.title, document.content, document.page_count or 1, _accent(document)
    )


def archived_file(document: Document) -> bytes:
    """The archived PDF. A demo PDF has one version only and is its own archive."""
    if document.archived_scan:
        return _photo_pdf(document.id, document.title, document.content)
    return original_file(document)


def thumbnail(document: Document) -> bytes:
    if document.mime_type.startswith("image/"):
        try:
            image = Image.open(io.BytesIO(original_file(document))).convert("RGB")
        except OSError:
            image = Image.new("RGB", (400, 560), "white")
        image.thumbnail((400, 566))
        return _webp(image)
    page = _page_thumbnail(document.id, document.title, document.content, _accent(document))
    if not document.turned:
        return page
    # Pillow counts the other way round.
    return _webp(Image.open(io.BytesIO(page)).rotate(-document.turned, expand=True))


_OBJECT = re.compile(rb"\n(\d+) 0 obj\s*(<<(?:(?!endobj).)*>>)\s*endobj", re.DOTALL)


def turn_pdf(data: bytes, degrees: int) -> bytes:
    """Every page turned clockwise, by new page objects appended to the file: an "incremental
    update" with an index of its own, so that readers need not repair anything.

    For the plain files that are drawn here and in the tests. One whose pages it cannot find is a
    ``ValueError``, as a damaged or protected file is an error on the real server.
    """
    pages = {
        int(number): body
        for number, body in _OBJECT.findall(data)
        if re.search(rb"/Type\s*/Page\b(?!s)", body)
    }
    root = re.search(rb"/Root \d+ 0 R", data)
    size = re.search(rb"/Size \d+", data)
    index = re.findall(rb"startxref\s+(\d+)", data)
    if not (pages and root and size and index):
        raise ValueError("not a PDF that can be turned")
    out = bytearray(data.rstrip(b"\n") + b"\n")
    entries = b""
    for number, body in pages.items():
        before = re.search(rb"/Rotate (\d+)", body)
        angle = ((int(before[1]) if before else 0) + degrees) % 360
        body = re.sub(rb"/Rotate \d+", b"", body).replace(b"<<", b"<< /Rotate %d" % angle, 1)
        entries += b"%d 1\n%010d 00000 n \n" % (number, len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (number, body)
    trailer = b"trailer\n<< %s %s /Prev %s >>" % (size[0], root[0], index[-1])
    return bytes(out + b"xref\n%s%s\nstartxref\n%d\n%%%%EOF\n" % (entries, trailer, len(out)))


@lru_cache(maxsize=64)
def _pdf(seed: int, title: str, content: str, pages: int, accent: tuple[int, int, int]) -> bytes:
    def latin(text: str) -> str:
        return text.encode("latin-1", "replace").decode("latin-1")

    rng = random.Random(seed)
    pdf = FPDF(format="A4")
    pdf.set_creation_date(dt.datetime(2026, 1, 1, tzinfo=dt.UTC))
    pdf.set_title(latin(title))
    pdf.set_auto_page_break(False)
    pdf.set_margin(22)
    for page in range(1, pages + 1):
        pdf.add_page()
        pdf.set_fill_color(*accent)
        pdf.rect(0, 0, 210, 6, style="F")
        pdf.set_y(24)
        pdf.set_text_color(*_INK)
        pdf.set_font("Helvetica", "B", 17 if page == 1 else 12)
        pdf.multi_cell(0, 9, latin(title), new_x="LMARGIN", new_y="NEXT")
        pdf.ln(4)
        pdf.set_font("Helvetica", "", 11)
        body = content.splitlines() if page == 1 else _filler(rng, 26)
        for line in body:
            pdf.multi_cell(0, 7, latin(line) or " ", new_x="LMARGIN", new_y="NEXT")
        pdf.set_y(-18)
        pdf.set_font("Helvetica", "", 9)
        pdf.cell(0, 6, f"Page {page} of {pages}", align="C")
    return bytes(pdf.output())


def _filler(rng: random.Random, lines: int) -> list[str]:
    phrases = [
        "The terms set out on the first page apply to all following items.",
        "Changes to this agreement must be made in writing.",
        "All amounts are stated in euros and include statutory value added tax.",
        "Position checked and entered.",
        "Further information is available on request.",
        "The reading was taken on the last working day of the period.",
        "",
    ]
    return [rng.choice(phrases) for _ in range(lines)]


@lru_cache(maxsize=512)
def _page_thumbnail(seed: int, title: str, content: str, accent: tuple[int, int, int]) -> bytes:
    """A first page as it looks from a distance: letterhead, title, lines of text."""
    rng = random.Random(seed)
    image = Image.new("RGB", (400, 566), "white")
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 0, 400, 12), fill=accent)
    draw.rectangle((300, 36, 362, 60), fill=accent)
    y = 44
    for line in textwrap.wrap(title, 24)[:3]:
        draw.text((38, y), line, fill=_INK, font=ImageFont.load_default(18))
        y += 24
    y += 14
    for line in content.splitlines()[2:]:
        draw.text((38, y), line[:58], fill=(90, 95, 104), font=ImageFont.load_default(10))
        y += 17
    y += 16
    while y < 500:
        if rng.random() > 0.15:
            draw.rectangle((38, y, 38 + rng.randint(180, 324), y + 4), fill=(214, 217, 222))
        y += 13
    draw.rectangle((38, 526, 362, 527), fill=(200, 204, 210))
    return _webp(image)


@lru_cache(maxsize=16)
def _photo(seed: int, content: str) -> bytes:
    """A slip of paper on a table."""
    rng = random.Random(seed)
    table = tuple(rng.randint(90, 150) for _ in range(3))
    image = Image.new("RGB", (900, 1200), table)
    paper = Image.new("RGB", (600, 960), (250, 248, 240))
    draw = ImageDraw.Draw(paper)
    y = 60
    for line in content.splitlines():
        for part in textwrap.wrap(line, 34) or [""]:
            draw.text((50, y), part, fill=_INK, font=ImageFont.load_default(28))
            y += 44
    rotated = paper.rotate(rng.uniform(-4, 4), expand=True, fillcolor=table)
    image.paste(rotated, ((900 - rotated.width) // 2, (1200 - rotated.height) // 2))
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", quality=85)
    return buffer.getvalue()


@lru_cache(maxsize=16)
def _photo_pdf(seed: int, title: str, content: str) -> bytes:
    """The photo on a page of its own size."""
    pdf = FPDF(unit="pt", format=(450, 600))
    pdf.set_creation_date(dt.datetime(2026, 1, 1, tzinfo=dt.UTC))
    pdf.set_title(title)
    pdf.add_page()
    pdf.image(io.BytesIO(_photo(seed, content)), 0, 0, 450, 600)
    return bytes(pdf.output())


def _webp(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, "WEBP", quality=80)
    return buffer.getvalue()
