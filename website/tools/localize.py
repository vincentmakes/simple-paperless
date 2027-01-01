#!/usr/bin/env python3
"""Write the marketing page and its page for unknown addresses in every language.

Usage: python3 website/tools/localize.py website/_site

website/index.html and website/404.html are templates. Their texts are the website.json files
of the app's languages, frontend/src/i18n/locales/<code>/website.json. English goes to the root
of the site, every other language that has such a file to /<code in lower case>/. What a
language lacks is shown in English.

In a template:

  {{hero.title}}             a text, between tags: escaped, with the tags it has
  {{hero.alt | text}}        a text without tags, in "an attribute" or in <title>
  {{meta.title | json}}      a text without tags, in a "string" of a JSON-LD block
  {{lang}}                   the language's code, for lang="…" and "inLanguage"
  {{languageName}}           its name in itself
  {{home}}                   the address of its page without the host: / or /de/
  {{address}}                the same with the host, for the canonical link
  {{if languages}} … {{end}} each on a line of its own: only if there is more than one language

and, each on a line of its own:

  {{alternates}}             <link rel="alternate" hreflang="…"> for every language
  {{ogLocale}}               the tag og:locale, if the code tells the country
  {{languageLinks}}          <li><a>…</a></li> for every language
  {{redirect}}               the script that leads to the visitor's language: in English only

A text is written with real characters, not with entities. It may contain {{author}}, and inline
tags. "Paperless-ngx" between tags never breaks at its hyphen; a text needs no markup for it.

Translations come from people outside the project, and their pull requests run few checks. So
what keeps a script, an event handler or a foreign address off the site is here: a translation
has exactly the tags of its English text, and everything else in it is escaped.

Python's standard library only.
"""

import html
import json
import re
import sys
import unicodedata
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pages import NOT_FOUND, SITE_URL  # noqa: E402

WEBSITE = Path(__file__).resolve().parents[1]
LOCALES = WEBSITE.parent / "frontend" / "src" / "i18n" / "locales"
TEMPLATES = ("index.html", NOT_FOUND)
ENGLISH = "en"
AUTHOR = "Vincent Verdet"
LANGUAGE_KEY = "simplepaperless.site.language"  # js/main.js stores the choice under it.

# de, pt-PT, zh-Hans-CN. The name of a folder comes from a pull request, and becomes part of a
# path, of the pages and of a script.
CODE = re.compile(r"(?P<language>[a-z]{2,3})(-[A-Z][a-z]{3})?(-(?P<region>[A-Z]{2}|[0-9]{3}))?")
TAG = re.compile(r"<[^>]*>")
TAG_NAME = re.compile(r"<(/?)([a-z][a-z0-9]*)(?=[\s>])")
ENTITY = re.compile(r"&(#|[A-Za-z][A-Za-z0-9]*;)")
# What nobody sees in a review, as in frontend/src/i18n/tools.ts. A line break is among the
# control characters: after the comment in a block to copy, it would start a command.
HIDDEN = re.compile("[\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff\ufffd]")

CONDITION = re.compile(r"^[ \t]*\{\{if languages\}\}\n(.*?)^[ \t]*\{\{end\}\}\n", re.DOTALL | re.MULTILINE)
MARKUP = re.compile(r"<!--.*?-->|<script\b.*?</script>|<title>.*?</title>|<[^>]*>", re.DOTALL)
PLACEHOLDER = re.compile(
    r"^(?P<indent>[ \t]*)\{\{(?P<block>alternates|ogLocale|languageLinks|redirect)\}\}\n|\{\{(?P<inner>.*?)\}\}",
    re.DOTALL | re.MULTILINE,
)
NAME = re.compile(r"(?P<name>[A-Za-z]\w*(?:\.\w+)*)(?:\s*\|\s*(?P<filter>text|json))?")
# The filter that a text needs in each place of a template. None can stand anywhere else.
FILTERS = {"html": None, "attribute": "text", "title": "text", "json": "json"}

# The rule by which the app chooses, matchLanguage() in frontend/src/i18n/languages.ts. Whoever
# comes from a page of this site has chosen, even if the browser does not let us store it.
REDIRECT = """\
<!-- To the page in the language chosen in the menu, or else, for whoever comes from outside this site, in the browser's. -->
<script>(function (pages) {
  var codes = Object.keys(pages), stored, wanted;
  function match(tag) {
    var full = tag.toLowerCase(), base = full.split("-")[0];
    function first(fits) { return codes.filter(function (code) { return fits(code.toLowerCase()) })[0] }
    return first(function (code) { return code === full }) || first(function (code) { return code === base }) ||
      first(function (code) { return code.split("-")[0] === base });
  }
  try { stored = localStorage.getItem(%(key)s) } catch (error) {}
  if (codes.indexOf(stored) >= 0) wanted = stored;
  else if (document.referrer.indexOf(location.origin + "/") !== 0) wanted = (navigator.languages || []).map(match).filter(Boolean)[0];
  if (wanted && wanted !== "en") location.replace(pages[wanted] + location.search + location.hash);
})(%(pages)s)</script>"""


class LocalizeError(Exception):
    pass


@dataclass(frozen=True)
class Language:
    code: str
    name: str
    texts: dict[str, str]

    @property
    def folder(self) -> str:
        return "" if self.code == ENGLISH else self.code.lower()

    @property
    def home(self) -> str:
        return f"/{self.folder}/" if self.folder else "/"

    @property
    def address(self) -> str:
        return SITE_URL + self.home.lstrip("/")


# ── Texts ────────────────────────────────────────────────────────────────


def read_json(file: Path) -> dict:
    # A link would take a file from elsewhere into the site.
    if file.is_symlink() or file.parent.is_symlink() or not file.is_file():
        raise LocalizeError(f"{file.parent.name}/{file.name}: is not a file")
    try:
        content = json.loads(file.read_text(encoding="utf-8"))
    except (ValueError, RecursionError) as error:
        raise LocalizeError(f"{file.parent.name}/{file.name}: does not parse ({error})") from None
    if not isinstance(content, dict):
        raise LocalizeError(f"{file.parent.name}/{file.name}: is not a JSON object")
    return content


def flatten(content: dict) -> dict[str, object]:
    """Every value with its path, hero.title. Without recursion, however deep a file is."""
    found: dict[str, object] = {}
    waiting = [("", content)]
    while waiting:
        prefix, node = waiting.pop()
        for key, value in node.items():
            if isinstance(value, dict):
                waiting.append((f"{prefix}{key}.", value))
            else:
                found[prefix + key] = value
    return found


def character_fault(text: str) -> str | None:
    for character in text:
        if unicodedata.category(character) in ("Cc", "Cs") or HIDDEN.match(character):
            return f"contains U+{ord(character):04X}, which is broken or cannot be seen"
    return None


def nested(tags: list[str]) -> bool:
    """Whether every tag ends, in the right order: one that stays open reaches into the page."""
    waiting = []
    for tag in tags:
        found = TAG_NAME.match(tag)
        if not found:
            return False
        if not found[1]:
            waiting.append(found[2])
        elif not waiting or waiting.pop() != found[2]:
            return False
    return not waiting


def text_fault(text: object, english: object) -> str | None:
    """What is wrong with a text, to be read after its key. English is compared with itself."""
    if not isinstance(text, str) or not isinstance(english, str):
        return "is not a text"
    if not text.strip():
        return "is empty; leave the key out to show the English text"
    if fault := character_fault(text):
        return fault
    if found := ENTITY.search(text):
        return f"contains {found[0]}: write the character itself"
    rest = text.replace("{{author}}", "")
    if "{{" in rest or "}}" in rest:
        return "only {{author}} can be filled into a text"
    if ("{{author}}" in text) != ("{{author}}" in english):
        return "{{author}} has to be in it exactly if it is in the English text"
    own, needed = Counter(TAG.findall(text)), Counter(TAG.findall(english))
    if extra := own - needed:
        return f"{', '.join(extra)} is not in the English text"
    if lost := needed - own:
        return f"{', '.join(lost)} is missing"
    if not nested(TAG.findall(text)):
        return "its tags are not inside each other"
    return None


def read_language(folder: Path, english: dict[str, str] | None) -> Language:
    code = folder.name
    if not CODE.fullmatch(code):
        raise LocalizeError(f"{code!r}: the folder name is not a language code such as de or pt-BR")
    name = read_json(folder / "language.json").get("name")
    if not isinstance(name, str) or not name.strip() or character_fault(name):
        raise LocalizeError(f'{code}/language.json: "name" has to be the language\'s name')
    texts = flatten(read_json(folder / "website.json"))
    known = texts if english is None else english
    for key, text in texts.items():
        fault = text_fault(text, known[key]) if key in known else "English has no such key"
        if fault:
            raise LocalizeError(f"{code}/website.json: {key}: {fault}")
    return Language(code, name, {**known, **texts})


def read_languages(locales: Path) -> list[Language]:
    """English first, then by name."""
    english = read_language(locales / ENGLISH, None)
    others = [
        read_language(folder, english.texts)
        for folder in locales.iterdir()
        if folder.name != ENGLISH and (folder / "website.json").exists()
    ]
    # Decomposed, É is sorted beside E.
    return [english, *sorted(others, key=lambda one: (unicodedata.normalize("NFD", one.name.casefold()), one.code))]


# ── Templates ────────────────────────────────────────────────────────────


def pieces(template: str) -> list[tuple[str, str]]:
    """The template in its parts, each with the place that it is for a placeholder."""
    found, end = [], 0
    for match in MARKUP.finditer(template):
        found.append(("html", template[end : match.start()]))
        markup = match[0]
        if markup.startswith("<!--"):
            place = "comment"
        elif markup.startswith("<script"):
            place = "json" if markup.startswith('<script type="application/ld+json">') else "script"
        else:
            place = "title" if markup.startswith("<title>") else "attribute"
        found.append((place, markup))
        end = match.end()
    return [*found, ("html", template[end:])]


def check_template(name: str, template: str, texts: dict[str, str]) -> set[str]:
    """The keys of a template, which have to be where their filter says."""
    used = set()
    for place, piece in pieces(CONDITION.sub(r"\1", template)):
        for match in PLACEHOLDER.finditer(piece):
            shown = f"{name}: {match[0].strip()}"
            if place not in FILTERS:
                raise LocalizeError(f"{shown} cannot stand in a {place}")
            if match["block"]:
                if place != "html":
                    raise LocalizeError(f"{shown} can only stand between tags")
                continue
            asked = NAME.fullmatch(match["inner"].strip())
            if not asked:
                raise LocalizeError(f"{shown} is not a placeholder")
            # An odd number of quotes before it: inside of one.
            if place in ("attribute", "json") and piece.count('"', 0, match.start()) % 2 == 0:
                raise LocalizeError(f'{shown} has to stand in "quotes"')
            if "." not in asked["name"]:
                if asked["name"] not in ("lang", "languageName", "home", "address") or asked["filter"]:
                    raise LocalizeError(f"{shown} is not known, or not on a line of its own")
                continue
            if asked["name"] not in texts:
                raise LocalizeError(f"{shown} has no English text")
            if asked["filter"] != FILTERS[place]:
                needed = f"| {FILTERS[place]}" if FILTERS[place] else "no filter"
                raise LocalizeError(f"{shown} needs {needed} here")
            if asked["filter"] and TAG.search(texts[asked["name"]]):
                raise LocalizeError(f"{shown}: the English text has a tag, which cannot be shown here")
            used.add(asked["name"])
    return used


def in_html(text: str) -> str:
    """A text with its tags, and everything else in it escaped."""
    result, end = [], 0
    for tag in [*TAG.finditer(text), None]:
        words = html.escape(text[end : tag.start() if tag else None], quote=False)
        result.append(words.replace("Paperless-ngx", '<span class="nb">Paperless-ngx</span>'))
        if tag:
            result.append(tag[0])
            end = tag.end()
    return "".join(result)


def plain(place: str, text: str) -> str:
    """A text of which nothing is markup."""
    if place == "json":
        # "<" would end the script element, or start a comment in it.
        return json.dumps(text, ensure_ascii=False)[1:-1].replace("<", "\\u003c")
    return html.escape(text)


def block(name: str, language: Language, languages: list[Language]) -> str:
    """What stands for a placeholder that has a line of its own. Empty: no line."""
    if name == "alternates":
        links = [(one.code, one.address) for one in languages] + [("x-default", SITE_URL)]
        return "\n".join(f'<link rel="alternate" hreflang="{code}" href="{url}">' for code, url in links)
    if name == "ogLocale":
        # A language without a country is no locale there, and which one it is would be a guess.
        code = "en-US" if language.code == ENGLISH else language.code
        found = CODE.fullmatch(code)
        locale = f"{found['language']}_{found['region']}"
        return f'<meta property="og:locale" content="{locale}">' if found["region"] else ""
    if name == "languageLinks":
        current = {language.code: ' aria-current="page"'}
        return "\n".join(
            f'<li><a href="{one.home}" lang="{one.code}" hreflang="{one.code}"{current.get(one.code, "")}>'
            f"{html.escape(one.name)}</a></li>"
            for one in languages
        )
    if language.code != ENGLISH or len(languages) == 1:
        return ""
    return REDIRECT % {
        "key": json.dumps(LANGUAGE_KEY),
        "pages": json.dumps({one.code: one.home for one in languages}),
    }


def render(template: str, language: Language, languages: list[Language]) -> str:
    """A page. What is filled in is never searched for placeholders again."""
    template = CONDITION.sub(r"\1" if len(languages) > 1 else "", template)
    known = {"lang": language.code, "languageName": language.name, "home": language.home, "address": language.address}

    def fill(place: str, match: re.Match) -> str:
        if match["block"]:
            lines = block(match["block"], language, languages).splitlines()
            return "".join(f"{match['indent']}{line}\n" for line in lines)
        name = NAME.fullmatch(match["inner"].strip())["name"]
        if name in known:
            return plain(place, known[name])
        text = language.texts[name].replace("{{author}}", AUTHOR)
        # No tag can be here elsewhere: check_template() looked at English, and the others have its tags.
        return in_html(text) if place == "html" else plain(place, text)

    return "".join(
        PLACEHOLDER.sub(lambda match, place=place: fill(place, match), piece) for place, piece in pieces(template)
    )


def build(website: Path, locales: Path, site: Path) -> str:
    languages = read_languages(locales)
    english = languages[0].texts
    templates = {name: (website / name).read_text(encoding="utf-8") for name in TEMPLATES}
    used = set().union(*(check_template(name, text, english) for name, text in templates.items()))
    if unused := sorted(english.keys() - used):
        raise LocalizeError(f"{ENGLISH}/website.json: no page uses {', '.join(unused)}")
    # All of them before the first is written: an error leaves no half of a site.
    pages = {
        site / one.folder / name: render(text, one, languages)
        for one in languages
        for name, text in templates.items()
    }
    for one in languages[1:]:
        # css and js could be codes of languages.
        if (site / one.folder).exists():
            raise LocalizeError(f"{one.code}: the site has a folder {one.folder} already")
    for file, text in pages.items():
        file.parent.mkdir(exist_ok=True)
        file.write_text(text, encoding="utf-8")
    return f"{len(english)} texts, in {', '.join(one.code for one in languages)}"


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("usage: localize.py <site>", file=sys.stderr)
        return 2
    try:
        print(f"localize: {build(WEBSITE, LOCALES, Path(argv[1]))}")
    except LocalizeError as error:
        print(f"localize: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
