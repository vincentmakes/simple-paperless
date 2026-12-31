# Tools of the website

`website/build.sh` runs the first three in this order. All are plain Python; only `build_images.py`
needs a package (Pillow, `website/requirements.txt`).

| Tool | Does |
| --- | --- |
| `build_images.py` | Makes WebP pictures in two widths from `docs/screenshots/*.png` and `docs/workflow.png`, and copies the PNG files |
| `build_pages.py` | Writes the structured data of the questions in `index.html`, and one `sitemap.xml` for the page and the documentation |
| `stamp_assets.py` | Adds `?v=<checksum>` to the addresses of pictures, because `_headers` lets browsers keep them for a month |
| `check_site.py` | Checks the built site: links, places in a page, other hosts, titles, picture sizes, sitemap, `llms.txt`, the author's credit, the links from `README.md` to the site |
| `pages.py` | What they share: reading a page, and which file an address leads to |

```bash
bash website/build.sh                               # PYTHON=… for an interpreter that has the packages
python3 website/tools/check_site.py website/_site
python3 -m unittest discover -s website/tools -p 'test_*.py'
```

## What is generated, and from what

`npm run gen:website` in `frontend/` writes the following from the app's own sources. The results are committed,
so that a build needs no Node.js. Never edit them by hand.

| File | From |
| --- | --- |
| `website/css/tokens.css` | `frontend/src/theme/tokens.ts`; `frontend/src/theme/websiteTokens.test.ts` compares them |
| The icons in `index.html` and `404.html`, between the two marker comments | The names in `<use href="#i-…">` on that page, which are Material Symbols, and the logo |
| `website/favicon.ico`, `website/assets/brand/` | The app's icons |
| `docs/logo-mark.svg`, `docs/favicon.svg`, `docs/fonts/` | The logo and Inter, for both sites, and the licence texts of Inter and Material Symbols |

To use another icon, write `<use href="#i-<name>"/>` with its
[Material Symbols](https://fonts.google.com/icons) name (`-fill` at the end for the filled form) and run the script.

The pictures of the hero, `docs/screenshots/hero-desktop.png` and `hero-phone.png`, are photographs of the demo that
`npm run gen:social-preview` takes.
