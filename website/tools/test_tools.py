"""Tests of the tools beside this file, on a small site of their own.

python3 -m unittest discover -s website/tools -p 'test_*.py'
"""

import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_pages  # noqa: E402
import check_site  # noqa: E402
import stamp_assets  # noqa: E402
from pages import SITE_URL, Page, local_target  # noqa: E402


def png(width: int, height: int) -> bytes:
    """As much of a PNG as the size is read from."""
    head = b"\x89PNG\r\n\x1a\n" + (13).to_bytes(4) + b"IHDR"
    return head + width.to_bytes(4) + height.to_bytes(4) + b"rest"


def page(title: str, address: str | None, body: str, head: str = "") -> str:
    canonical = f'<link rel="canonical" href="{SITE_URL}{address}">' if address is not None else ""
    return (
        f'<!DOCTYPE html><html lang="en"><head><title>{title}</title>'
        f'<meta name="description" content="About {title}">{canonical}{head}</head>'
        f"<body><h1>{title}</h1>{body}</body></html>"
    )


INDEX_BODY = """
<section id="about"><!-- AUTHOR CREDIT: never remove -->
<a href="https://cv.verdet.me">CV</a> <a href="https://github.com/vincentmakes">GitHub</a>
<a href="https://www.linkedin.com/in/vincent-verdet/">LinkedIn</a> <a href="https://ko-fi.com/vincentmakes">Ko-fi</a>
<a href="https://github.com/vincentmakes/simple-paperless">Source</a>
<a href="https://cv.verdet.me"><img src="assets/about/vincent-verdet.jpeg" alt="Portrait" width="5" height="5"></a>
Made by Vincent Verdet</section>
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
        self.write("index.html", page("Main", "", INDEX_BODY, STRUCTURED))
        self.write(
            "404.html",
            page(
                "Not found",
                None,
                '<a href="/">Main</a><!-- AUTHOR CREDIT -->Made by Vincent Verdet',
                '<meta name="robots" content="noindex">',
            ),
        )
        self.write("docs/index.html", page("Docs", "docs/", '<p id="start">Start</p>'))
        self.write(
            "docs/404.html",
            page("Not found", None, '<a href="/docs/">Docs</a>', '<meta name="robots" content="noindex">'),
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
        scripts = [re.findall(r"<script>(.+)</script>", html) for html in self.pages()]
        self.assertEqual(len(scripts[0]), 1)
        self.assertEqual(scripts[0], scripts[1])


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
        self.change("index.html", "Made by Vincent Verdet", "")
        self.expect("index.html", "credit of the author")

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


if __name__ == "__main__":
    unittest.main()
