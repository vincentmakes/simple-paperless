---
paths:
  - "website/**"
  - "mkdocs.yml"
  - "docs/**"
  - "scripts/docs/**"
  - "frontend/scripts/gen-website.mjs"
---

# Website and documentation

> Loaded when you touch the marketing page (`website/`) or the documentation pages (`docs/`, `mkdocs.yml`). How both
> are built and published, with the Cloudflare Pages settings, is in `docs/development/documentation.md`.

`make site` builds both into `website/_site/` and checks them; `make site-serve` shows them. The job *Website* does the
same. "The check" below is `website/tools/check_site.py`.

## Content

- **The marketing page and `website/llms.txt` say only what the documentation pages or `README.md` say.** No claim,
  figure or comparison that is not there: a page that promises more than the app does is wrong the day somebody tries
  it. Nothing checks this, so compare when you change either side.
- **No version of the app that would need a bump, and nothing about how mature or tested it is.** The rule for the docs
  in `CLAUDE.md` holds for the website too. The version that is there comes from `CHANGELOG.md`, on the release notes.
- **The credit of the author is never removed, hidden or replaced**: the About section with its photo and links, and
  "Made by Vincent Verdet" in the footer of `index.html` and `404.html`, marked `AUTHOR CREDIT`. The check fails when
  the marker, the line, the photo or one of the four links of that section (CV, GitHub, LinkedIn, Ko-fi) is missing.
  The documentation has the line in its footer too (`copyright` in `mkdocs.yml`); the check does not look for that one.
- **A change to a feature or a setting updates the page of its topic**:

| Topic | Page in `docs/` |
| --- | --- |
| Pitch, where to find what | `index.md` |
| Demo in GitHub Codespaces | `getting-started/demo.md` |
| Versions and servers the app needs | `getting-started/requirements.md` |
| Installation and update with Docker Compose | `getting-started/quick-start.md` |
| The Unraid template | `getting-started/unraid.md` |
| Storage paths as virtual folders | `user-guide/virtual-folders.md` |
| Nested tags | `user-guide/nested-tags.md` |
| From the scanner to the archive, working through the inbox | `user-guide/inbox.md` |
| Saved views | `user-guide/saved-views.md` |
| Common settings of `.env` (all of them: `dev/ARCHITECTURE.md`) | `configuration/settings.md` |
| Single sign-on | `configuration/single-sign-on.md` |
| *Analyse again*, `RESCAN_TAG` | `configuration/ai-tool.md` |
| Reverse proxy | `configuration/reverse-proxy.md` |
| Plain http | `configuration/without-https.md` |
| What is stored where, sessions, permissions | `trust/sign-in-and-data.md` |
| What protects the documents and the account | `trust/security.md` |
| Development, codespace, the generators of the pictures | `development/development.md` |
| Adding or improving a language: `TRANSLATING.md`, included | `development/translating.md` |
| Building and publishing the two sites | `development/documentation.md` |
| Changes per version: `CHANGELOG.md`, included | `release-notes.md` |

- **A new page goes into `nav` in `mkdocs.yml`**, into the table above, and into `website/llms.txt`, which is written by
  hand. `mkdocs build --strict` fails on a page that is not in `nav`, and on a broken link, anchor or picture. The
  documentation's own `llms.txt` follows `nav` by itself (`scripts/docs/llms_txt.py`).
- **`README.md` links to pages of the site, and the check follows these links**, to the place on the page as well. Moving a page
  or renaming a heading breaks them otherwise without a word: MkDocs does not read the README.
- **The app's own concept is called "virtual folder", never "folder" alone**, on the website, in the README and in the
  documentation: the owner decided so, and a bare "folder" reads like one on a disk. "Folder" alone is for real ones (the
  scanner's network folder, a folder on the server) and for a label of the app, such as *Show as folders*.

## Look

- **One theme, in the colours of the social picture** (`docs/social-preview.png`), for the website and the documentation.
  No light and dark scheme and no switch: the owner decided so. The app's light and dark themes are a feature shown on
  the page, not a mode of the site.
- **A tag on the page looks as in the app** (`TagChip.tsx`): filled, with the ink of `inkOn()`. The colours are those of the
  demo archive, listed in `frontend/scripts/website-tokens.ts`. A tag that is not listed there has no colour on the page.

## One source

- **`docs/` holds what the README, the documentation and the website share**: logo, font, screenshots, the picture for
  shared links. `website/build.sh` copies from there, and `website/tools/build_images.py` makes the WebP files. Do not
  put a second copy into `website/`: it would stay behind at the next change.
- **`website/build.sh` publishes only what it lists.** A new kind of file has to be added there.
- **Generated files are never edited by hand**; the next run overwrites them. Change the source and commit the result:

| Files | Written by (in `frontend/`) |
| --- | --- |
| `website/css/tokens.css`; the icons between the marker comments in `website/index.html` and `404.html`; `website/favicon.ico`, `website/assets/brand/`; `docs/logo-mark.svg`, `docs/favicon.svg`, `docs/fonts/` (Inter, and the licence texts of Inter and Material Symbols) | `npm run gen:website` |
| `docs/screenshots/hero-desktop.png`, `hero-phone.png`, `docs/social-preview.png` | `npm run gen:social-preview`, with `make demo` running |

- After a change to `frontend/src/theme/tokens.ts`, run `npm run gen:website`. `frontend/src/theme/websiteTokens.test.ts`
  fails when `tokens.css` does not fit. For the other files in that table there is no such test.
- To use another icon, write `<use href="#i-<name>"/>` with its Material Symbols name and run `npm run gen:website`.

## Built, never written

- The build writes the `FAQPage` data from the questions on the page, the one `sitemap.xml` from the canonical address of
  every page (`website/tools/build_pages.py`), and `?v=<version>` on the addresses of pictures
  (`website/tools/stamp_assets.py`). Written by hand, they would fall behind the pages. The build refuses a page that
  already has a `FAQPage` block or a query on such an address; the check compares the sitemap with the pages.
- **The two pages for unknown addresses say `noindex`, and no other page does**: `website/404.html`, and for everything
  under `/docs/` the one from `scripts/docs/overrides/404.html`. Cloudflare Pages answers with the nearest one at any
  depth, so every address in them starts with `/`. The check looks at all of this. `website/_headers` says `noindex` for
  the `*.pages.dev` addresses, which serve the same pages a second time.

## Nothing from another host

- **No font, script, style sheet or picture is loaded from another host.** A visitor's address is nobody else's
  business, and the app promises the same for itself. The check goes through the tags of every built page and the
  style sheets.
- Material for MkDocs would ask api.github.com about the repository. `scripts/docs/no_repo_facts.py` takes away the attribute
  by which its script finds the link. The check fails when a page still has `data-md-component="source"`, or when that link
  (`md-source`) has any `data-` attribute, because the hook does nothing, silently, once the theme names it otherwise.
- The check does not run a script, so it cannot see any other request at run time. After an update of the theme, look at the
  network log of a page.

## Publishing

- **Cloudflare Pages builds `main` with `bash website/build.sh`.** There is no deploy workflow, and none is needed. The
  build there has bash and Python only, no npm: that is why the generated files are committed.
- **`website/requirements.txt` is a lock with the hash of every file**, which `make lock` writes from `website/requirements.in`.
  Cloudflare, CI and `make site` install it with `--require-hashes`: Cloudflare installs at every publish, and a package
  replaced on PyPI must not get into the site. `website/tools/test_lockfile.py` fails when the two files do not fit.
  Dependabot opens a pull request for it only for a known vulnerability.
