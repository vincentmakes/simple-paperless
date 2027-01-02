---
paths:
  - "website/**"
  - "mkdocs.yml"
  - "docs/**"
  - "scripts/docs/**"
  - "frontend/scripts/gen-website.mjs"
  - "frontend/scripts/website-tokens.ts"
  - "frontend/src/i18n/locales/*/website.json"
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
| Building the app for iPhone, iPad and Mac | `development/apple-app.md` |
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

- **Two themes, light and dark, for the marketing page and for the documentation**: the owner decided so. Both follow the
  system's setting until their own switch is used. Each remembers its own choice, so the one does not change the other.
- **The colours of the marketing page are the app's.** `frontend/scripts/website-tokens.ts` writes `website/css/tokens.css`
  from the pairs in `frontend/src/theme/tokens.ts`; `website/css/site.css` holds no colour, only the variables. A colour
  written there would stay the same in the other theme, and nothing checks this. A new one that differs between the themes
  goes into `themed()` of that script. `frontend/src/theme/websiteTokens.test.ts` measures the contrast in both themes.
- **The dark set is in `tokens.css` twice**: for the chosen theme (`:root[data-theme="dark"]`), and for the system's as long as
  light is not chosen, so that the page is dark without JavaScript too. The same test holds the two together. Both are for
  the screen only, because a printer leaves the grounds out and light words would be lost on white paper.
- **The teal of the bar and the bands is `--band`, not `--brand`**: the brand's own glares between dark papers. Its two values
  are written out in the `theme-color` tags of both templates and in `docs/stylesheets/extra.css`, which cannot read the
  variable. The class `Themes` in `website/tools/test_tools.py` fails when one of them differs.
- **The choice on the marketing page is stored as `simplepaperless.site.theme`.** A script in the `<head>` of each template reads it
  before the first paint, and `website/js/main.js` writes it: a new name has to go into all three. `Themes` compares the
  scripts of the two templates, not the name in `main.js`.
- **The documentation uses the palette of Material for MkDocs**, which stores the scheme it starts with as if it had been
  chosen. So `scripts/docs/overrides/main.html` keeps a key of its own for a real choice, and follows the system until there
  is one. It finds the theme's inputs by their names, and counts on light being first in `mkdocs.yml`; the check fails when
  an update of the theme names them otherwise. Without JavaScript the documentation is light.
- The colours in `docs/stylesheets/extra.css` are copies of the app's tokens, made by hand. Except for the bar, no test
  compares them: after a change to `tokens.ts`, change them too.
- **The screenshots are the same in both themes**, and so is their frame (`--window`): a light picture stays one.
- **A tag on the page looks as in the app** (`TagChip.tsx`): filled, with the ink of `inkOn()`. The colours are those of the
  demo archive, listed in `frontend/scripts/website-tokens.ts`. A tag that is not listed there has no colour on the page.
- **The scene of *How it works* is an SVG in `website/index.html` that CSS animates**, in an endless loop. Its rules:
  - Every animation lasts `var(--loop)`, which is set once on `.flow`; what comes later has an `animation-delay` that is a
    share of it. With a second duration the sheet, the blocks and the list would drift apart, a little more with every
    round. The class `Flow` in `website/tools/test_tools.py` fails on a time that is written out.
  - Its colours are the variables and `color-mix()` of them, like everywhere. Look at the three sides of a block in both themes
    after a change: the top has to stay the lightest and the right side the darkest.
  - **The list beside it is the scene's text**, so the scene has no words and is hidden from screen readers. A step that changes
    in the one changes in the other.
  - A motion that never ends needs a way to stop it (WCAG 2.2.2): do not remove the pause button. With reduced motion, and
    on paper, nothing moves; the rules outside the media query are that picture at rest.

## Languages

- **The marketing page is there in the languages of the app, the documentation in English only.** The documentation is marked
  `lang="en"`, has no control for translating, and leaves it to the browser's own translator. The check fails when
  a page of the site switches that one off.
- **The texts are in `website.json` of the app's language folders**, `frontend/src/i18n/locales/<code>/`, English in `en/`. There, all
  rules for translations hold without a second copy of them: `locales.test.ts`, `i18n:check`, `i18n:prune`, `i18n:status`, and that
  a pull request which changes an English text changes or removes its translations. The client never ships the file:
  `frontend/src/i18n/index.ts` leaves it out, and `index.test.ts` beside it checks that.
- **`website/index.html` and `website/404.html` are templates.** `website/tools/localize.py` writes them to `/` in English, and to
  `/<code in lower case>/` for every other folder with a `website.json`. So a new language needs its folder and nothing else. What
  it lacks is shown in English.
- **No text is written into a template**, `alt`, `aria-label` and `<title>` included. How a template asks for one depends on the
  place, because each is escaped differently; the build refuses the wrong form:

| Place | Form |
| --- | --- |
| Between tags | `{{hero.title}}`; the only place where a text may have tags |
| In an attribute, always in quotes, or in `<title>` | `{{hero.alt \| text}}` |
| In a string of a JSON-LD block | `{{meta.title \| json}}` |
| The language and its address | `{{lang}}`, `{{languageName}}`, `{{home}}`, `{{address}}` |
| On a line of its own | `{{alternates}}`, `{{ogLocale}}`, `{{languageLinks}}`, `{{redirect}}`, and `{{if languages}}` … `{{end}}` |

- In a script or a comment no placeholder can stand: a text for `main.js` goes into a `data-` attribute, as `data-copied` does.
- A text may contain `{{author}}`, and nothing else that is filled in. It is written with real characters, not with entities.
- "Paperless-ngx" never breaks at its hyphen: the build wraps the name between tags, so a text has no markup for it.
- **The build refuses** a key that English lacks, in a template or in a translation, and an English text that no template uses. This
  is its guard in the place of `keys.test.ts`, which leaves the file out. It also refuses what `text_fault()` names, such as an
  empty text, an entity, an invisible character or a missing `{{author}}`.
- **A translation has exactly the tags of its English text, attributes included**, and everything else in it is escaped. A tag goes into
  the page as it is, and translations come from people outside the project: one more could bring a script, or a link to
  somewhere else. `locales.test.ts` has the same rule, but the guard is in `localize.py`, where the text becomes HTML:
  Cloudflare Pages runs the build and no test. Do not move it, and do not add an exception.
- **The languages are in a menu in the bar and in a row in the footer**, each under its own name from `language.json`. The menu is a
  `<details>`, so that it works without JavaScript. The home pages name each other with `hreflang`, English as `x-default` too; the
  check compares these links with the pages.
- **One script leads to another language, in the `<head>` of the English `/index.html` and nowhere else.** It follows the choice
  stored as `simplepaperless.site.language`, "English" included, which `main.js` writes when somebody clicks on a language. Without one,
  whoever comes from outside the site gets the language of the browser, by the rule of the app's `matchLanguage()`
  (`frontend/src/i18n/languages.ts`; change both). On any other page it would take visitors away from an address they asked for.
  The check fails when the script is elsewhere or does not name exactly the built languages.
- **Look at the bar in every language after a change to it.** Translated labels are longer than the English ones, and the width
  in `site.css` from which the links stand side by side is chosen for them.
- **Look at the strip of facts at 1280 px after a change to one of its titles, in any language.** From that width on each title
  stands on one line, so that the texts under them begin at one height. A title that is too long does not wrap but pushes
  the last column out of the strip, and the longest one has only a few pixels to spare.
- **Korean keeps its words together** (`:lang(ko)` in `site.css`: `word-break: keep-all`, with `overflow-wrap` for a word wider than
  its line), because a browser otherwise breaks inside a word. Chinese does so only in labels of the app, in the titles of the
  install steps and, from 960 px, in the section headings: elsewhere it may break anywhere.
- A label of the app that the page quotes has the app's own words in that language. Nothing checks this: when a label in the app
  changes, look for it in `website.json`.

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

- After a change to `frontend/src/theme/tokens.ts`, run `npm run gen:website`. `websiteTokens.test.ts` beside it
  fails when `tokens.css` does not fit. For the other files in that table there is no such test.
- To use another icon, write `<use href="#i-<name>"/>` with its Material Symbols name into the template and run
  `npm run gen:website`. It reads the two templates only, so an icon cannot be named in a text.

## Built, never written

- The build writes the pages of all languages from the two templates (`website/tools/localize.py`), the `FAQPage` data from
  the questions on each of them, the one `sitemap.xml` from the canonical address of
  every page (`website/tools/build_pages.py`), and `?v=<version>` on the addresses of pictures
  (`website/tools/stamp_assets.py`). Written by hand, they would fall behind the pages. The build refuses a page that
  already has a `FAQPage` block or a query on such an address; the check compares the sitemap with the pages.
- **The pages for unknown addresses say `noindex`, and no other page does**: `404.html` of every language, and for everything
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
