---
description: How the website and the documentation of Simple Paperless are built and published.
---

# Documentation

The project has a website, <https://simple-paperless.verdet.me/>, and this documentation under `/docs/` of the same
address. Both are built from the repository, and published together.

## What is where

| Path | Contents |
| --- | --- |
| `docs/<section>/` | The pages of this documentation, in Markdown |
| `docs/screenshots/` | The pictures of the app, for the documentation, the website and the README |
| `docs/stylesheets/extra.css` | The colours of the documentation in both themes, and its font |
| `mkdocs.yml` | The settings of the documentation, and its navigation |
| `scripts/docs/` | The build hooks: `llms.txt`, a name for the search box, and no request to GitHub from the pages |
| `scripts/docs/overrides/main.html` | The script that lets the documentation follow the system's light or dark setting |
| `scripts/docs/overrides/404.html` | The page for unknown addresses under `/docs/`; the website has its own, `website/404.html` |
| `website/` | The website, and the build of both; `index.html` and `404.html` are templates |
| `frontend/src/i18n/locales/<code>/website.json` | The texts of the website in each language, beside those of the app |

A new page must be added to `nav` in `mkdocs.yml`; the build fails otherwise. The [release notes](../release-notes.md)
are `CHANGELOG.md` and [Translating](translating.md) is `TRANSLATING.md`, included when the site is built, so change them there.

## Languages

The website is there in every language that has a `website.json`. `website/tools/localize.py` fills the texts into the two templates and
writes the English pages to `/` and the others to an address of their own, such as `/de/`. A text that a language lacks is
shown in English. To change a text, change it in `website.json`, not in a template; how a template asks for one is at the top of
`localize.py`. [Translating](translating.md) says how to add a language.

The English home page leads a visitor to the page in the language of their browser, unless they have chosen one in the menu.
This documentation is in English only.

## Light and dark

Both sites have a light and a dark theme. They follow the system's setting until a visitor uses the switch, and each
remembers its own choice. The colours of the website are in `website/css/tokens.css`, which `npm run gen:website` in `frontend/` writes
from the app's design tokens. Those of the documentation are in `docs/stylesheets/extra.css`, and are changed by hand.

## Build it on your computer

```bash
make site          # builds and checks both sites
make site-serve    # serves them on http://localhost:8080
```

For the documentation alone, `mkdocs serve` shows a change as soon as you save it. It needs the packages in
`website/requirements.txt`.

`make site` also checks that the links from `README.md` to the site lead to a page and to a place on it. It fails on a
translation whose tags, such as `<em>` or a link, are not those of the English text.

`website/requirements.txt` has every package with its exact version and hashes. To change one, edit
`website/requirements.in` and run `make lock`, which needs [uv](https://docs.astral.sh/uv/).

## Publishing

Cloudflare Pages builds and publishes both sites with every commit on `main`. There is no deploy workflow on GitHub. It is one
Cloudflare Pages project with these settings:

| Setting | Value |
| --- | --- |
| Repository | `vincentmakes/simple-paperless` |
| Production branch | `main` |
| Root directory | The root of the repository |
| Build command | `bash website/build.sh` |
| Output directory | `website/_site` |
| Environment variable `PYTHON_VERSION` | `3.12` |
| Custom domain | `simple-paperless.verdet.me` |

`website/build.sh` installs the locked packages there, writes the website in all its languages and runs `mkdocs build --strict -d website/_site/docs`. With `--strict`, a
broken link or anchor, a missing picture or a page that is not in `nav` fails the build.

## Documents in the repository

| Document | For |
| --- | --- |
| [`CLAUDE.md`](https://github.com/vincentmakes/simple-paperless/blob/main/CLAUDE.md) | Conventions for every change; start here |
| [`TRANSLATING.md`](https://github.com/vincentmakes/simple-paperless/blob/main/TRANSLATING.md) | Adding a language or improving one; no programming needed |
| [`dev/ARCHITECTURE.md`](https://github.com/vincentmakes/simple-paperless/blob/main/dev/ARCHITECTURE.md) | Configuration, errors and API of the gateway |
| [`frontend/UI_GUIDELINES.md`](https://github.com/vincentmakes/simple-paperless/blob/main/frontend/UI_GUIDELINES.md) | Design system |
| [`CHANGELOG.md`](https://github.com/vincentmakes/simple-paperless/blob/main/CHANGELOG.md) | What changed |
