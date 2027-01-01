"""Tests of the tools beside this file, on a small site of their own.

python3 -m unittest discover -s website/tools -p 'test_*.py'
"""

import json
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_pages  # noqa: E402
import check_site  # noqa: E402
import localize  # noqa: E402
import stamp_assets  # noqa: E402
from pages import SITE_URL, Page, local_target  # noqa: E402


def png(width: int, height: int) -> bytes:
    """As much of a PNG as the size is read from."""
    head = b"\x89PNG\r\n\x1a\n" + (13).to_bytes(4) + b"IHDR"
    return head + width.to_bytes(4) + height.to_bytes(4) + b"rest"


def page(title: str, address: str | None, body: str, head: str = "", lang: str = "en") -> str:
    canonical = f'<link rel="canonical" href="{SITE_URL}{address}">' if address is not None else ""
    return (
        f'<!DOCTYPE html><html lang="{lang}"><head><title>{title}</title>'
        f'<meta name="description" content="About {title}">{canonical}{head}</head>'
        f"<body><h1>{title}</h1>{body}</body></html>"
    )


def hreflang(**addresses: str) -> str:
    every = {**addresses, "x-default": ""}
    return "".join(f'<link rel="alternate" hreflang="{code}" href="{SITE_URL}{at}">' for code, at in every.items())


# The switch of the documentation's theme.
SCHEMES = "".join(
    f'<input name="__palette" id="__palette_{index}" data-md-color-scheme="{scheme}">'
    for index, scheme in enumerate(("default", "slate"))
)
INDEX_BODY = """
<section id="about"><!-- AUTHOR CREDIT: never remove -->
<a href="https://cv.verdet.me">CV</a> <a href="https://github.com/vincentmakes">GitHub</a>
<a href="https://www.linkedin.com/in/vincent-verdet/">LinkedIn</a> <a href="https://ko-fi.com/vincentmakes">Ko-fi</a>
<a href="https://github.com/vincentmakes/simple-paperless">Source</a>
<a href="https://cv.verdet.me"><img src="assets/about/vincent-verdet.jpeg" alt="Portrait" width="5" height="5"></a>
</section><!-- AUTHOR CREDIT: never remove --> <p><a href="#about">Made by Vincent Verdet</a></p>
<a href="docs/#start">Docs</a> <a href="#about">About</a>
<a href="assets/a.png"><picture><source srcset="assets/a-1.webp 1w, assets/a-2.webp 2w">
<img src="assets/a.png" alt="A" width="20" height="10"></picture></a>
<div class="faq" data-faq>
  <details><summary>Is it <em>free</em>?<svg><use href="#about"/></svg></summary><p>Yes &amp; open.
     <a href="/docs/">More</a>.</p></details>
</div>
"""
STRUCTURED = "".join(
    f'<script type="application/ld+json">{{"@type": "{kind}"}}</script>'
    for kind in ("WebSite", "SoftwareApplication")
)


class SiteTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.site = Path(folder.name) / "site"
        self.readme = Path(folder.name) / "README.md"
        self.readme.write_text(f"**[Site]({SITE_URL})**, [Start]({SITE_URL}docs/#start), <{SITE_URL}docs/>.\n")
        self.write("index.html", page("Main", "", INDEX_BODY, STRUCTURED + hreflang(en="")))
        self.write(
            "404.html",
            page(
                "Not found",
                None,
                '<a href="/">Main</a><!-- AUTHOR CREDIT --><p>Made by Vincent Verdet</p>',
                '<meta name="robots" content="noindex">',
            ),
        )
        self.write("docs/index.html", page("Docs", "docs/", SCHEMES + '<p id="start">Start</p>'))
        self.write(
            "docs/404.html",
            page("Not found", None, SCHEMES + '<a href="/docs/">Docs</a>', '<meta name="robots" content="noindex">'),
        )
        self.write("docs/sitemap.xml", "<urlset/>")
        self.write("docs/sitemap.xml.gz", "")
        self.write("css/site.css", '@font-face{src:url("../assets/font.woff2")}')
        self.write("robots.txt", f"Sitemap: {SITE_URL}sitemap.xml\n")
        self.write("llms.txt", f"- [Docs]({SITE_URL}docs/): all of them\n- [x](https://example.com/)\n")
        self.write("site.webmanifest", json.dumps({"icons": [{"src": "assets/a.png", "sizes": "20x10"}]}))
        for name in ("a-1.webp", "a-2.webp", "font.woff2", "about/vincent-verdet.jpeg"):
            self.write(f"assets/{name}", name)
        (self.site / "assets/a.png").write_bytes(png(20, 10))

    def write(self, name: str, text: str) -> None:
        file = self.site / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text, encoding="utf-8")

    def read(self, name: str) -> str:
        return (self.site / name).read_text(encoding="utf-8")

    def change(self, name: str, old: str, new: str) -> None:
        text = self.read(name)
        self.assertIn(old, text)
        self.write(name, text.replace(old, new, 1))

    def build(self) -> None:
        build_pages.build(self.site)
        self.assertEqual(stamp_assets.main(["", str(self.site)]), 0)

    def add_german(self) -> None:
        """The marketing page in a second language, before the site is built."""
        links = hreflang(en="", de="de/")
        script = '<script>(function (pages) {"simplepaperless.site.language"})({"en": "/", "de": "/de/"})</script>'
        body = INDEX_BODY.replace("assets/", "/assets/").replace("docs/#", "/docs/#").replace("Made by", "Von")
        not_found = self.read("404.html").replace('lang="en"', 'lang="de"').replace("Made by", "Von")
        self.write("index.html", page("Main", "", INDEX_BODY, STRUCTURED + links + script))
        self.write("de/index.html", page("Seite", "de/", body, STRUCTURED + links, "de"))
        self.write("de/404.html", not_found)

    def problems(self) -> list[str]:
        return check_site.Checker(self.site, self.readme).run()


class Themes(unittest.TestCase):
    """What the pages have to write out themselves, because it is read before or without the style sheet."""

    website = Path(__file__).resolve().parents[1]

    def pages(self) -> list[str]:
        return [(self.website / name).read_text(encoding="utf-8") for name in ("index.html", "404.html")]

    def test_the_browser_gets_the_colour_of_the_bar(self):
        tokens = (self.website / "css" / "tokens.css").read_text(encoding="utf-8")
        light, *dark = re.findall(r"--band: (#\w+);", tokens)
        self.assertEqual(len(set(dark)), 1)
        for html in self.pages():
            found = {
                tag.attrs.get("media"): tag.attrs["content"]
                for tag in Page(html).named("meta")
                if tag.attrs.get("name") == "theme-color"
            }
            self.assertEqual(
                found, {"(prefers-color-scheme: light)": light, "(prefers-color-scheme: dark)": dark[0]}
            )
        # The bar of the documentation is the same one.
        docs = (self.website.parent / "docs" / "stylesheets" / "extra.css").read_text(encoding="utf-8")
        self.assertEqual(re.findall(r"--md-primary-fg-color: (#\w+);", docs), [light, dark[0]])

    def test_both_pages_choose_the_theme_in_the_same_way(self):
        # Without attributes: the others are structured data, or a file that both pages share.
        scripts = [[tag.text for tag in Page(html).named("script") if not tag.attrs] for html in self.pages()]
        self.assertEqual(len(scripts[0]), 1)
        self.assertEqual(scripts[0], scripts[1])


class Flow(unittest.TestCase):
    """The scene of "How it works": the sheet, the blocks and the list move together, for as long as the page is open."""

    css = (Path(__file__).resolve().parents[1] / "css" / "site.css").read_text(encoding="utf-8")

    def faults(self, css: str) -> list[str]:
        """What is wrong with the durations. The scene has the only animations of the page, so all of them count."""
        css = re.sub(r"/\*.*?\*/", "", css, flags=re.DOTALL)
        found = [] if len(re.findall(r"--loop\s*:", css)) == 1 else ["--loop is not defined exactly once"]
        for name, value in re.findall(r"(?<![\w-])(animation(?:-duration|-delay)?)\s*:\s*([^;}]+)", css):
            # The first time of the shorthand is the duration. A time written out is none of the loop's.
            if "var(--loop)" not in value or re.search(r"(?<![\w.-])[\d.]+m?s\b", value):
                found.append(f"{name}: {value.strip()}")
        return found

    def test_every_animation_lasts_one_loop(self):
        self.assertIn("animation: flow-travel var(--loop)", self.css)
        self.assertEqual(self.faults(self.css), [])

    def test_a_duration_of_its_own_is_found(self):
        for rule in (
            ".flow-ai { animation: flow-ai 14s infinite }",
            ".flow-ai { animation: flow-ai var(--loop) infinite, flow-turn 900ms infinite; }",
            ".flow-ai { animation-duration: 1.5s; }",
            ".flow-ai { animation-delay: .5s; }",
            ".flow-ai { --loop: 12s; }",
        ):
            with self.subTest(rule):
                self.assertEqual(len(self.faults(self.css + rule)), 1)


class BuildPages(SiteTest):
    def test_structured_data_repeats_the_visible_questions(self):
        build_pages.build(self.site)
        blocks = [
            json.loads(tag.text)
            for tag in Page(self.read("index.html")).named("script")
            if tag.attrs.get("type") == "application/ld+json"
        ]
        [question] = next(b for b in blocks if b["@type"] == "FAQPage")["mainEntity"]
        self.assertEqual(question["name"], "Is it free?")
        self.assertEqual(question["acceptedAnswer"]["text"], "Yes & open. More.")

    def test_one_sitemap_with_every_page_that_can_be_found(self):
        build_pages.build(self.site)
        self.assertEqual(
            re.findall("<loc>(.*?)</loc>", self.read("sitemap.xml")), [SITE_URL, f"{SITE_URL}docs/"]
        )
        self.assertEqual([p.name for p in self.site.rglob("sitemap*")], ["sitemap.xml"])

    def test_every_language_has_its_own_questions_and_address(self):
        self.add_german()
        self.change("de/index.html", "Is it <em>free</em>?", "Ist es <em>frei</em>?")
        build_pages.build(self.site)
        self.assertIn('"name": "Ist es frei?"', self.read("de/index.html"))
        self.assertIn('"name": "Is it free?"', self.read("index.html"))
        self.assertEqual(
            re.findall("<loc>(.*?)</loc>", self.read("sitemap.xml")),
            [SITE_URL, f"{SITE_URL}de/", f"{SITE_URL}docs/"],
        )

    def test_refuses_a_second_run_and_a_question_it_cannot_read(self):
        build_pages.build(self.site)
        with self.assertRaisesRegex(build_pages.BuildError, "twice"):
            build_pages.build(self.site)
        with self.assertRaisesRegex(build_pages.BuildError, "a question"):
            build_pages.questions('<div class="faq" data-faq><details><p>No summary</p></details></div>')

    def test_the_end_of_a_script_in_an_answer_does_not_end_the_block(self):
        self.assertNotIn("</b", build_pages.faq_block([("Q", "</script><b>")]).split("\n  </script>")[0])


class StampAssets(SiteTest):
    def test_stamps_what_lies_under_assets_and_nothing_else(self):
        version = stamp_assets.version(self.site)
        self.assertEqual(stamp_assets.main(["", str(self.site)]), 0)
        html = self.read("index.html")
        self.assertIn(f'srcset="assets/a-1.webp?v={version} 1w, assets/a-2.webp?v={version} 2w"', html)
        self.assertIn(f'<img src="assets/a.png?v={version}"', html)
        self.assertIn(f'<a href="assets/a.png?v={version}"', html)
        self.assertIn('<a href="docs/#start">', html)

    def test_stamps_a_page_in_a_folder(self):
        self.add_german()
        self.assertEqual(stamp_assets.main(["", str(self.site)]), 0)
        self.assertIn(f'src="/assets/a.png?v={stamp_assets.version(self.site)}"', self.read("de/index.html"))

    def test_the_version_follows_content_and_name(self):
        before = stamp_assets.version(self.site)
        self.write("assets/a-1.webp", "other")
        changed = stamp_assets.version(self.site)
        (self.site / "assets/a-1.webp").rename(self.site / "assets/b-1.webp")
        self.assertEqual(len({before, changed, stamp_assets.version(self.site)}), 3)

    def test_a_missing_file_or_a_second_run_changes_nothing(self):
        (self.site / "assets/a-1.webp").unlink()
        before = self.read("index.html")
        self.assertEqual(stamp_assets.main(["", str(self.site)]), 1)
        self.assertEqual(self.read("index.html"), before)
        self.write("assets/a-1.webp", "")
        self.assertEqual(stamp_assets.main(["", str(self.site)]), 0)
        self.assertEqual(stamp_assets.main(["", str(self.site)]), 1)


class Addresses(SiteTest):
    def test_own_host_is_local_and_a_folder_is_its_index(self):
        page_file = self.site / "docs/index.html"
        for ref in ("../docs/", "/docs/", f"{SITE_URL}docs/", "?q=1", "/docs/?q=1#x"):
            self.assertEqual(local_target(self.site, page_file, ref), page_file, ref)
        self.assertIsNone(local_target(self.site, page_file, "//example.com/a.js"))


class CheckSite(SiteTest):
    def setUp(self):
        super().setUp()
        self.build()

    def test_accepts_the_built_site(self):
        self.assertEqual(self.problems(), [])

    def expect(self, *parts: str) -> None:
        found = self.problems()
        self.assertTrue(
            any(all(part in problem for part in parts) for problem in found), f"{parts} not in {found}"
        )

    def test_finds_an_address_that_leads_to_nothing(self):
        self.change("index.html", 'href="docs/#start"', 'href="docs/none/"')
        self.expect("index.html", "docs/none/ leads to nothing")

    def test_finds_a_place_that_does_not_exist(self):
        self.change("index.html", 'href="docs/#start"', 'href="docs/#other"')
        self.expect("docs/#other: no element has this id")

    def test_finds_an_icon_without_its_symbol(self):
        self.change("index.html", '<use href="#about"/>', '<use href="#i-missing"/>')
        self.expect("#i-missing: no element has this id")

    def test_finds_what_is_loaded_from_another_host(self):
        self.change("docs/index.html", "</head>", '<script src="https://example.com/a.js"></script></head>')
        self.write("css/site.css", '@import "https://example.com/a.css";')
        self.expect("docs/index.html", "loads https://example.com/a.js from another host")
        self.expect("css/site.css", "loads https://example.com/a.css from another host")

    def test_finds_what_a_search_engine_would_miss(self):
        for old, new, problem in [
            ("<title>Docs</title>", "", "has no title"),
            ('content="About Docs"', 'content=""', "one description"),
            ("</h1>", "</h1><h1>Two</h1>", "has 2 <h1>"),
            (f"{SITE_URL}docs/", SITE_URL, "canonical"),
            ("</head>", '<meta name="robots" content="noindex"></head>', "noindex"),
        ]:
            with self.subTest(problem):
                before = self.read("docs/index.html")
                self.change("docs/index.html", old, new)
                self.expect("docs/index.html", problem)
                self.write("docs/index.html", before)

    def test_finds_a_page_for_unknown_addresses_that_may_be_indexed(self):
        for name in ("404.html", "docs/404.html"):
            self.change(name, '<meta name="robots" content="noindex">', "")
            self.expect(f"{name}: is not marked noindex")

    def test_finds_a_page_for_unknown_addresses_that_is_not_one(self):
        for old, new, problem in [
            ("<title>Not found</title>", "<title>Docs</title>", "has the title of the home page"),
            ("<title>Not found</title>", "", "has no title"),
            ("<h1>Not found</h1>", "", "has 0 <h1>"),
        ]:
            with self.subTest(problem):
                before = self.read("docs/404.html")
                self.change("docs/404.html", old, new)
                self.expect("docs/404.html", problem)
                self.write("docs/404.html", before)
        (self.site / "docs/404.html").unlink()
        self.expect("docs/404.html: missing")

    def test_finds_a_relative_address_in_a_page_for_unknown_addresses(self):
        # All of them lead somewhere from the page's own address, and nowhere from a deeper one.
        self.change("404.html", 'href="/"', 'href="docs/"')
        self.change("docs/404.html", "</body>", '<img src="../assets/a.png"><a href="?q=1">Search</a></body>')
        self.expect("404.html", "docs/ is relative")
        self.expect("docs/404.html", "../assets/a.png is relative")
        self.expect("docs/404.html", "?q=1 is relative")

    def test_finds_a_page_for_unknown_addresses_in_the_sitemap(self):
        self.change("sitemap.xml", "</urlset>", f"<url><loc>{SITE_URL}docs/404.html</loc></url></urlset>")
        self.expect("sitemap.xml", "docs/404.html is not a page")

    def test_finds_a_picture_without_alt_or_with_another_size(self):
        self.change("index.html", 'alt="A" width="20"', 'width="30"')
        self.expect("picture without alt")
        self.expect("a.png is 20×10, not 30×10")

    def test_finds_a_sitemap_that_does_not_fit(self):
        self.change("sitemap.xml", "docs/", "gone/")
        self.write("docs/sitemap.xml", "")
        self.expect("sitemap.xml", "docs/ is missing")
        self.expect("sitemap.xml", "gone/ is not a page")
        self.expect("a second sitemap")

    def test_finds_broken_links_in_llms_txt_and_missing_icons(self):
        self.write("llms.txt", f"[Gone]({SITE_URL}gone/)")
        self.write("site.webmanifest", json.dumps({"icons": [{"src": "none.png", "sizes": "1x1"}]}))
        self.expect("llms.txt", "gone/ leads to nothing")
        self.expect("none.png does not exist")

    def test_finds_structured_data_that_is_broken_or_missing(self):
        self.change("index.html", '{"@type": "WebSite"}', "{")
        self.expect("does not parse")
        self.expect("0 blocks of structured data for WebSite")

    def test_finds_a_missing_credit(self):
        for name, old in [
            ("index.html", "Made by Vincent Verdet"),
            ("404.html", "<!-- AUTHOR CREDIT -->"),
            ("index.html", "/vincent-verdet.jpeg"),
        ]:
            with self.subTest(old):
                before = self.read(name)
                self.change(name, old, "")
                self.expect(f"{name}: the credit of the author")
                self.write(name, before)

    def test_finds_a_missing_link_of_the_about_section(self):
        whole = self.read("index.html")
        for url in check_site.ABOUT_LINKS:
            with self.subTest(url):
                # The same link elsewhere on the page does not stand in for it.
                self.write("index.html", whole.replace(f'href="{url}"', 'href="#about"') + f'<a href="{url}">x</a>')
                self.expect("index.html", f"no link to {url} in #about")

    def test_finds_documentation_that_would_ask_github_about_the_repository(self):
        for attribute in (
            'data-md-component="source"',
            "data-md-component=source",
            'class="md-source" data-md-renamed="x"',
        ):
            with self.subTest(attribute):
                before = self.read("docs/index.html")
                self.change("docs/index.html", "</body>", f'<a href="/" {attribute}>Code</a></body>')
                self.expect("docs/index.html", "api.github.com", "scripts/docs/no_repo_facts.py")
                self.write("docs/index.html", before)

    def test_finds_documentation_whose_theme_names_its_switch_otherwise(self):
        for old, new in [("__palette_1", "__scheme_1"), ('scheme="slate"', 'scheme="night"'), (SCHEMES, "")]:
            with self.subTest(new):
                before = self.read("docs/index.html")
                self.change("docs/index.html", old, new)
                self.expect("docs/index.html", "inputs of the theme switch", "scripts/docs/overrides/main.html")
                self.write("docs/index.html", before)

    def test_finds_a_page_that_the_browser_may_not_translate(self):
        for old, new in [
            ('<html lang="en">', '<html lang="en" translate="no">'),
            ("<body>", '<body class="a notranslate">'),
            ("</head>", '<meta name="google" content="notranslate"></head>'),
        ]:
            with self.subTest(new):
                before = self.read("docs/index.html")
                self.change("docs/index.html", old, new)
                self.expect("docs/index.html", "switches the browser's translator off")
                self.write("docs/index.html", before)

    def test_finds_documentation_in_another_language(self):
        self.change("docs/index.html", 'lang="en"', 'lang="de"')
        self.expect("docs/index.html", 'lang="de"')

    def test_finds_a_script_that_leads_to_no_language(self):
        self.change("index.html", "</head>", "<script>'simplepaperless.site.language'</script></head>")
        self.expect("index.html", "has 1 scripts that lead to another language, not 0")

    def test_finds_a_link_of_the_readme_that_leads_to_nothing(self):
        for address, problem in [
            ("docs/gone/", "leads to nothing"),
            ("docs/#gone", "no element has this id"),
            ("docs", "should end with a slash"),
            ("llms.txt", "is not a page"),
        ]:
            with self.subTest(address):
                self.readme.write_text(f"Fine: {SITE_URL}docs/.\nSee [this]({SITE_URL}{address}).\n")
                self.assertEqual(len(self.problems()), 1)
                self.expect("README.md: line 2", f"{SITE_URL}{address}", problem)

    def test_finds_a_missing_readme(self):
        self.readme.unlink()
        self.expect("README.md: missing")


class CheckLanguages(CheckSite):
    """The same once more on a site in two languages, and what can only be wrong there."""

    def build(self) -> None:
        self.add_german()
        super().build()

    def test_finds_a_script_that_leads_to_no_language(self):
        scripts = Page(self.read("index.html")).named("script")
        [text] = [tag.text for tag in scripts if check_site.REDIRECT_KEY in tag.text]
        script = f"<script>{text}</script>"
        self.change("de/index.html", "</head>", f"{script}</head>")
        self.expect("de/index.html: has 1 scripts that lead to another language, not 0")
        self.change("index.html", '"de": "/de/"', '"fr": "/fr/"')
        self.expect("index.html: its script does not lead to")
        self.change("index.html", script.replace('"de": "/de/"', '"fr": "/fr/"'), "")
        self.expect("index.html: has 0 scripts")

    def test_finds_a_page_that_says_another_language(self):
        self.change("de/404.html", 'lang="de"', 'lang="en"')
        self.expect("de/404.html", 'says lang="en" in the folder de')

    def test_finds_links_between_the_languages_that_do_not_fit(self):
        german = f'<link rel="alternate" hreflang="de" href="{SITE_URL}de/">'
        for name, old, new in [
            ("index.html", german, ""),
            ("de/index.html", german, german + german),
            ("de/index.html", f'hreflang="x-default" href="{SITE_URL}"', f'hreflang="x-default" href="{SITE_URL}de/"'),
            ("de/404.html", "</head>", f"{german}</head>"),
        ]:
            with self.subTest(name=name, new=new):
                before = self.read(name)
                self.change(name, old, new)
                self.expect(f"{name}: its hreflang links are")
                self.write(name, before)

    def test_looks_at_the_pages_of_every_language(self):
        for name, old, new, problem in [
            ("de/index.html", "Von Vincent Verdet", "Von uns", "no line in the footer"),
            ("de/404.html", "Von Vincent Verdet", "Von uns", "no line in the footer"),
            ("de/index.html", 'href="https://ko-fi.com/vincentmakes"', 'href="/de/"', "no link to https://ko-fi.com"),
            ("de/index.html", 'alt="Portrait"', "", "picture without alt"),
            ("de/index.html", '{"@type": "WebSite"}', "{}", "0 blocks of structured data for WebSite"),
        ]:
            with self.subTest(name=name, problem=problem):
                before = self.read(name)
                self.change(name, old, new)
                self.expect(f"{name}: ", problem)
                self.write(name, before)
        (self.site / "de/404.html").unlink()
        self.expect("de/404.html: missing")


class Localize(unittest.TestCase):
    ENGLISH = {
        "hero": {"title": "Your Paperless-ngx <em>archive</em>", "alt": "A & <B"},
        "about": {"by": 'Made by {{author}} <a href="/docs/">there</a>'},
    }
    INDEX = """<!DOCTYPE html>
<html lang="{{lang}}">
<head>
  <title>{{hero.alt | text}}</title>
  <link rel="canonical" href="{{address}}">
  {{alternates}}
  {{ogLocale}}
  {{redirect}}
  <script type="application/ld+json">{"name": "{{hero.alt | json}}", "inLanguage": "{{lang}}"}</script>
</head>
<body>
  {{if languages}}
  <ul title="{{languageName}}">
    {{languageLinks}}
  </ul>
  {{end}}
  <h1>{{hero.title}}</h1><img alt="{{hero.alt | text}}"><p>{{hero.alt}}</p>
  <p>{{about.by}}</p>
</body>
</html>
"""
    OTHER = '<html lang="{{lang}}"><a href="{{home}}#about">{{about.by}}</a></html>'

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.site = self.root / "site"
        self.site.mkdir()
        self.template("index.html", self.INDEX)
        self.template("404.html", self.OTHER)
        self.language("en", "English", self.ENGLISH)

    def template(self, name: str, text: str) -> None:
        file = self.root / "website" / name
        file.parent.mkdir(exist_ok=True)
        file.write_text(text, encoding="utf-8")

    def language(self, code: str, name: object, texts: object) -> None:
        """The files of a language. A str is written as it is, None not at all."""
        for file, content in {"language.json": {"name": name}, "website.json": texts}.items():
            if content is None:
                continue
            path = self.root / "locales" / code / file
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content if isinstance(content, str) else json.dumps(content), encoding="utf-8")

    def build(self) -> str:
        return localize.build(self.root / "website", self.root / "locales", self.site)

    def read(self, name: str) -> str:
        return (self.site / name).read_text(encoding="utf-8")

    def refuses(self, *parts: str) -> None:
        with self.assertRaises(localize.LocalizeError) as caught:
            self.build()
        for part in parts:
            self.assertIn(part, str(caught.exception))
        self.assertEqual(list(self.site.iterdir()), [])

    def refuses_german(self, key: str, text: object, problem: str) -> None:
        section, name = key.split(".")
        with self.subTest(text=text):
            self.language("de", "Deutsch", {section: {name: text}})
            self.refuses("de/website.json", f"{key}: ", problem)

    def test_english_alone_has_no_menu_and_no_script(self):
        self.assertEqual(self.build(), "3 texts, in en")
        html = self.read("index.html")
        self.assertNotIn("{{", html)
        self.assertNotIn("<ul", html)
        self.assertEqual(html.count("<script"), 1)
        self.assertEqual(sorted(path.name for path in self.site.iterdir()), ["404.html", "index.html"])

    def test_escapes_a_text_for_its_place(self):
        alt = "\"&' <B </script"
        self.language("en", "English", {**self.ENGLISH, "hero": {**self.ENGLISH["hero"], "alt": alt}})
        self.build()
        parsed = Page(self.read("index.html"))
        self.assertEqual(parsed.named("title")[0].text, alt)
        self.assertEqual(parsed.named("img")[0].attrs["alt"], alt)
        self.assertEqual(parsed.named("p")[0].text, alt)
        [data] = parsed.named("script")
        self.assertEqual(json.loads(data.text)["name"], alt)
        self.assertNotIn("<", data.text)

    def test_keeps_the_tags_of_a_text_and_the_name_in_one_line(self):
        self.build()
        html = self.read("index.html")
        self.assertIn('<h1>Your <span class="nb">Paperless-ngx</span> <em>archive</em></h1>', html)
        self.assertIn('<p>Made by Vincent Verdet <a href="/docs/">there</a></p>', html)

    def test_a_language_has_its_own_pages_and_english_for_what_it_lacks(self):
        self.language("de", "Deutsch", {"hero": {"title": "Dein <em>Archiv</em>"}})
        self.language("fr", "Français", None)
        self.assertEqual(self.build(), "3 texts, in en, de")
        html = self.read("de/index.html")
        self.assertIn("<h1>Dein <em>Archiv</em></h1>", html)
        self.assertIn("<p>Made by Vincent Verdet", html)
        self.assertIn('<html lang="de">', html)
        self.assertIn('"inLanguage": "de"', html)
        self.assertIn(f'<link rel="canonical" href="{SITE_URL}de/">', html)
        self.assertIn('<a href="/de/#about">', self.read("de/404.html"))
        self.assertFalse((self.site / "fr").exists())

    def test_the_languages_lead_to_each_other(self):
        self.language("pt-PT", "Português", {})
        self.language("de", "Deutsch <b>{{lang}}", {})
        self.language("ko", "한국어", {})
        self.language("es", "Español", {})
        self.language("zh-CN", "简体中文", {})
        self.build()
        expected = {"en": "", "de": "de/", "es": "es/", "pt-PT": "pt-pt/", "ko": "ko/", "zh-CN": "zh-cn/"}
        for code, folder in expected.items():
            html = self.read(f"{folder}index.html")
            links = [tag for tag in Page(html).named("link") if tag.attrs["rel"] == "alternate"]
            self.assertEqual(
                [(tag.attrs["hreflang"], tag.attrs["href"]) for tag in links],
                [(one, SITE_URL + at) for one, at in expected.items()] + [("x-default", SITE_URL)],
            )
            menu = Page(html).named("a")[:-1]
            self.assertEqual([tag.attrs["href"] for tag in menu], [f"/{at}" for at in expected.values()])
            self.assertEqual([tag.attrs["lang"] for tag in menu], list(expected))
            self.assertEqual([tag.attrs["lang"] for tag in menu if "aria-current" in tag.attrs], [code])
            self.assertIn(">Deutsch &lt;b&gt;{{lang}}</a>", html)

    def test_names_a_country_only_if_the_code_does(self):
        for code in ("de", "pt-PT", "zh-Hans-CN"):
            self.language(code, code, {})
        self.build()
        for folder, expected in {"": ["en_US"], "de/": [], "pt-pt/": ["pt_PT"], "zh-hans-cn/": ["zh_CN"]}.items():
            self.assertEqual(Page(self.read(f"{folder}index.html")).meta("og:locale"), expected)

    def test_only_the_english_page_leads_to_another_language(self):
        self.language("de", "Deutsch", {})
        self.build()
        self.assertIn('})({"en": "/", "de": "/de/"})</script>', self.read("index.html"))
        for name in ("404.html", "de/index.html", "de/404.html"):
            self.assertNotIn("location.replace", self.read(name))

    def test_refuses_a_translation_with_other_tags(self):
        for text, problem in [
            ("<em>Archiv</em><script>alert(1)</script>", "<script>, </script> is not in the English text"),
            ('<em onclick="alert(1)">Archiv</em>', '<em onclick="alert(1)"> is not in the English text'),
            ("Archiv", "<em>, </em> is missing"),
            ("<em>A</em> <em>B</em>", "<em>, </em> is not in the English text"),
            ("</em>Archiv<em>", "not inside each other"),
            ("<em\u00a0>Archiv</em>", "is not in the English text"),
        ]:
            self.refuses_german("hero.title", text, problem)
        self.refuses_german("about.by", '{{author}} <a href="https://example.com/">da</a>', "https://example.com/")
        self.refuses_german("hero.alt", "Ein <b>Bild</b>", "<b>, </b> is not in the English text")

    def test_an_unfinished_tag_is_only_text(self):
        self.language("de", "Deutsch", {"hero": {"title": "<em>Archiv</em> <img src=x onerror=alert(1)"}})
        self.build()
        self.assertIn("</em> &lt;img src=x onerror=alert(1)</h1>", self.read("de/index.html"))

    def test_refuses_what_is_not_a_plain_text(self):
        for text, problem in [
            (5, "is not a text"),
            (None, "is not a text"),
            (["A"], "is not a text"),
            (" ", "is empty"),
            ("A\nrm -rf ~", "U+000A"),
            ("A\u202e", "U+202E"),
            ("\ud800", "U+D800"),
            ("A &amp; B", "&amp;: write the character itself"),
            ("&#60;b", "write the character itself"),
            ("{{home}}", "only {{author}}"),
            ("{{hero.title}}", "only {{author}}"),
            ("{{author}}", "exactly if it is in the English text"),
        ]:
            self.refuses_german("hero.alt", text, problem)
        self.refuses_german("about.by", 'Von uns <a href="/docs/">da</a>', "{{author}} has to be in it")

    def test_refuses_a_file_that_is_no_translation(self):
        for content, problem in [
            ('{"hero": "A"}', "hero: English has no such key"),
            ('{"hero": {"alt": {"x": "A"}}}', "hero.alt.x: English has no such key"),
            ('{"nope": {"x": "A"}}', "nope.x: English has no such key"),
            ("[]", "is not a JSON object"),
            ("{", "does not parse"),
            ('{"a":' * 200_000, "does not parse"),
        ]:
            with self.subTest(content=content[:20]):
                self.language("de", "Deutsch", content)
                self.refuses("de/website.json", problem)

    def test_refuses_a_link_to_another_file(self):
        self.language("de", "Deutsch", None)
        (self.root / "locales/de/website.json").symlink_to(self.root / "locales/en/website.json")
        self.refuses("de/website.json: is not a file")

    def test_refuses_a_language_without_a_name(self):
        for name in (None, " ", 5, "Deu\ntsch"):
            self.language("de", name, {})
            self.refuses("de/language.json", '"name"')

    def test_refuses_the_name_of_a_folder_that_is_no_code(self):
        for code in ("DE", "zh-cn", "zh_CN", "docs", 'de"><script>', "de\n"):
            with self.subTest(code):
                self.language(code, "Deutsch", {})
                self.refuses("the folder name is not a language code")
                shutil.rmtree(self.root / "locales" / code)

    def test_does_not_write_into_a_folder_of_the_site(self):
        (self.site / "css").mkdir()
        self.language("css", "Costanoan", {})
        with self.assertRaisesRegex(localize.LocalizeError, "has a folder css already"):
            self.build()

    def test_refuses_texts_and_templates_that_do_not_fit(self):
        self.language("en", "English", {**self.ENGLISH, "old": {"text": "Gone"}})
        self.refuses("no page uses old.text")
        self.language("en", "English", self.ENGLISH)
        for piece, problem in [
            ("<p>{{hero.none}}</p>", "{{hero.none}} has no English text"),
            ("<p>{{hero.alt | text}}</p>", "needs no filter here"),
            ('<p title="{{hero.alt}}">', "needs | text here"),
            ("<title>{{hero.alt}}</title>", "needs | text here"),
            ("<p {{hero.alt | text}}>", 'has to stand in "quotes"'),
            ('<p title="{{hero.title | text}}">', "the English text has a tag"),
            ("<script>{{hero.alt}}</script>", "cannot stand in a script"),
            ('<script type="application/ld+json">{"a": "{{hero.alt}}"}</script>', "needs | json here"),
            ('<script type="application/ld+json">{"a": {{hero.alt | json}}}</script>', 'has to stand in "quotes"'),
            ("<!-- {{hero.alt}} -->", "cannot stand in a comment"),
            ("<p>{{hero.alt | html}}</p>", "is not a placeholder"),
            ("<p>{{redirect}}</p>", "not on a line of its own"),
            ("<p>{{nothing}}</p>", "is not known"),
        ]:
            with self.subTest(piece):
                self.template("404.html", self.OTHER + piece)
                self.refuses("404.html: ", problem)


if __name__ == "__main__":
    unittest.main()
