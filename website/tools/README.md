# Tools of the website

`website/build.sh` runs the first four in this order. All are plain Python; only `build_images.py`
needs a package (Pillow, `website/requirements.txt`).

| Tool | Does |
| --- | --- |
| `localize.py` | Writes `index.html` and `404.html`, which are templates, in every language that has a `website.json`, and the menu, the links and the redirect between them. Fails on a translation whose tags are not those of the English text, on a text that a template asks for and English lacks, and on an English text that no template uses |
| `build_images.py` | Makes WebP pictures in two widths from `docs/screenshots/*.png`, and copies the PNG files |
| `build_pages.py` | Writes the structured data of the questions in every `index.html`, and one `sitemap.xml` for the pages and the documentation |
| `stamp_assets.py` | Adds `?v=<checksum>` to the addresses of pictures, because `_headers` lets browsers keep them for a month |
| `check_site.py` | Checks the built site: links, places in a page, other hosts, titles, picture sizes, sitemap, `llms.txt`, the language each page says it is in, the links and the redirect between the languages, the inputs of the documentation's theme switch, the author's credit, the links from `README.md` to the site |
| `pages.py` | What they share: reading a page, which file an address leads to, and which pages are the home page of a language |
| `test_tools.py`, `test_lockfile.py` | Their tests. The first also compares the colour of the bar in the templates and in the documentation with `tokens.css`, and holds the animation of *How it works* to one duration |

```bash
bash website/build.sh                               # PYTHON=… for an interpreter that has the packages
python3 website/tools/check_site.py website/_site
python3 -m unittest discover -s website/tools -p 'test_*.py'
```

## The texts

| In the site | From |
| --- | --- |
| `/index.html`, `/404.html` | The templates in `website/`, and `frontend/src/i18n/locales/en/website.json` |
| `/de/index.html`, `/de/404.html` | The same templates, and `locales/de/website.json`; what it lacks is in English |
| The names of the languages | `locales/<code>/language.json` |

A text is changed in `website.json`, never in a template. A translation that no longer fits its changed English text is removed by
`npm run i18n:prune` in `frontend/`. How a template asks for one is at the top of `localize.py`.

## What is generated, and from what

`npm run gen:website` in `frontend/` writes the following from the app's own sources. The results are committed,
so that a build needs no Node.js. Never edit them by hand.

| File | From |
| --- | --- |
| `website/css/tokens.css`, the light and the dark theme | `frontend/src/theme/tokens.ts`, through `frontend/scripts/website-tokens.ts`; `frontend/src/theme/websiteTokens.test.ts` compares them |
| The icons in `index.html` and `404.html`, between the two marker comments | The names in `<use href="#i-…">` on that page, which are Material Symbols, and the logo |
| `website/favicon.ico`, `website/assets/brand/` | The app's icons |
| `docs/logo-mark.svg`, `docs/favicon.svg`, `docs/fonts/` | The logo and Inter, for both sites, and the licence texts of Inter and Material Symbols |

To use another icon, write `<use href="#i-<name>"/>` with its
[Material Symbols](https://fonts.google.com/icons) name (`-fill` at the end for the filled form) and run the script.

The pictures of the hero, `docs/screenshots/hero-desktop.png` and `hero-phone.png`, are photographs of the demo that
`npm run gen:social-preview` takes.
