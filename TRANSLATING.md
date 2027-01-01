# Translating Simple Paperless

You can add a language or improve one without programming, and without installing anything: the texts
are in plain files that GitHub's web editor can change.

## How it works

Each language is one folder in
[`frontend/src/i18n/locales/`](https://github.com/vincentmakes/simple-paperless/tree/main/frontend/src/i18n/locales/),
named after its [language tag](https://en.wikipedia.org/wiki/IETF_language_tag), such as `nl` or `pt-BR`:

```text
frontend/src/i18n/locales/
  en/                  English, which everything else is translated from
  nl/
    language.json      the name of the language in itself: {"name": "Nederlands"}
    common.json        translated texts, in a file with the same name as in en/
    website.json       the texts of the website, not of the app
```

The app finds the folder by itself and lists the language in *Settings*. **Whatever is missing is shown in
English**, whether it is one text or a whole file. So you can translate as much or as little as you like.

## Add a language

1. Create `frontend/src/i18n/locales/<code>/language.json` with the name of the language in itself.
2. Copy a file from [`en/`](https://github.com/vincentmakes/simple-paperless/tree/main/frontend/src/i18n/locales/en/)
   into your folder. `common.json` and `documents.json` hold what people see most.
3. Translate the texts to the right of the colons, and leave the keys to the left as they are. Remove the
   lines you do not translate; do not leave them empty or in English, or nobody can tell that they are missing.

## Improve a language

Change the texts in its folder, or add those that are missing: look for keys that are in `en/` and not there.

Please call things as Paperless-ngx does in your language where it has a word for them: correspondent,
document type, storage path, tag, archive serial number. People use both side by side.

Keep buttons and column titles about as short as in English. The tightest spot is the bar that appears when documents are
selected: `bulk` in `documents.json`, from `selected` to `delete`.

## The website

`website.json` holds the texts of <https://simple-paperless.verdet.me/>. It is optional, like every other file: with it, the
website gets a page in your language, and what you leave out is in English there. This documentation is in English only.

- **Leave the tags as they are**: `<em>`, `<code>`, `<a …>`, `<span …>` and the like. Translate the text between them, and move them to
  where your language needs them, but do not add, remove or change one. What is in `<code>` is typed or shown exactly like
  that, so it stays too.
- **Leave `{{author}}`**, which becomes a name, and "Paperless-ngx". Names of settings, such as `SECRET_KEY`, are not translated either.
- **For a label of the app, use the app's own words** in your language: look up in the other files how *Remove from inbox* or
  *Settings* is called there.
- **A "virtual folder" is never only a "folder"**: nothing is created on a disk, and the short word would say so.
- Write characters as they are, `&` and not `&amp;`.

## Rules

A check looks at every pull request. It wants:

- **Placeholders as they are.** In `"Version {{version}}"`, the app puts the number in place of `{{version}}`. Move it
  to where your language needs it, but do not translate or remove it. The same goes for `{{count, number}}`.
- **Plurals with all the forms of your language.** A text that depends on a number has one key for each form. In
    English there are two:

    ```json
    "documentCount_one": "{{count}} document",
    "documentCount_other": "{{count}} documents"
    ```

    German has the same two. French, Italian, Spanish and Portuguese need `documentCount_many` as well, for round
    millions, which mostly reads like `_other`. Chinese and Korean have `documentCount_other` only. Translate all
    forms of a text or none; the check names the ones that are missing. A plural may leave out the number, as in
    "One document", but every other placeholder stays.

- **The same tags as in English**, if a text has any. Most of those that do are in `website.json`.
- **Only files and keys that English has**, and no empty texts.
- **No broken or invisible characters**, such as line breaks, marks for the direction of writing, or the `�` that a file
  not saved as UTF-8 leaves behind. The check names them by number, as in `U+202E`. No-break spaces are fine.
- **No languages written from right to left yet**, such as Arabic or Hebrew: the layout of the app cannot be mirrored,
  and the texts alone would make it hard to use.

## Check your work

**On GitHub only**: open the pull request and wait for the job *Translations*. If it fails, its log names the file
and the key. Its summary shows how much of each language is translated. With a `website.json` or a `language.json`, the
job *Website* runs as well, and builds the website with your texts.

**On your computer**, with Node.js 22 (22.22 or later):

```bash
cd frontend
npm ci
npm run i18n:status -- nl     # what is missing, with the English texts
npx vitest run src/i18n       # the rules above
```

To see your texts in the app, start it as described under
[Development](https://simple-paperless.verdet.me/docs/development/development/).

To see them on the website, which needs Python 3.11 or later and no Node.js, run this in the root of the repository:

```bash
make site          # builds and checks it
make site-serve    # serves it on http://localhost:8080
```

Your language is at its code in lower case, such as <http://localhost:8080/nl/> or <http://localhost:8080/pt-br/>.

## Open the pull request

There is a short form for translations. GitHub uses it only if you open the pull request through a link like
this one; put the name of your branch in place of `YOUR-BRANCH`:

```text
https://github.com/vincentmakes/simple-paperless/compare/main...YOUR-BRANCH?expand=1&template=translation.md
```

If you work in a fork, which GitHub creates for you when you edit a file of this project, your user name goes in
front of the branch: `main...USER:YOUR-BRANCH`.

**Such a pull request contains translations and nothing else**: no other files, no `VERSION`, no `CHANGELOG.md`. The
check refuses a mix. Found a mistake in an English text, or a text that cannot be translated well? Open an issue or
a separate pull request for that.

If an English text changes later, its translation is removed and the text is English again until somebody
translates it. A translation that no longer says what the app does would be worse.
