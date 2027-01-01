<!-- For a pull request with nothing but translations. TRANSLATING.md explains how. -->

## Language

<!-- Code and name, e.g. `nl`, Nederlands. -->

- [ ] New language
- [ ] Improvement of an existing one

## How it was translated

- [ ] By somebody who speaks the language fluently
- [ ] By machine, and I checked the texts
- [ ] By machine, unchecked

<!-- Anything a reviewer should know: a choice of words, texts you were not sure about. -->

## Checklist

- [ ] Only files under `frontend/src/i18n/locales/<code>/` are changed
- [ ] The `{{placeholders}}` are unchanged and not translated, and so are the tags, such as `<em>` and `<a …>`
- [ ] Terms follow Paperless-ngx's own translation where it has one (correspondent, document type,
      storage path, tag, archive serial number)
- [ ] CI: Translations passed, and Website if a `website.json` or a `language.json` is changed

`VERSION` and `CHANGELOG.md` stay as they are: the maintainer adds the language to the next version.
