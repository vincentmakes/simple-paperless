# Third-party notices

Simple Paperless is under the [MIT licence](LICENSE). The parts below are the work of others and keep
their own licences. The tables name the main parts of the built web client and the Docker image. The
packages these depend on are included too, and keep their licences as well.

**The licence texts travel with the app.** The build of the web client writes those of every package in it
to one file, `licences.txt`. The running app serves it at `/licences.txt`, linked under *Settings → About*.

## Fonts, icons and PDF data

| Part | Used for | Licence |
| --- | --- | --- |
| [Inter](https://github.com/rsms/inter), from [`@fontsource-variable/inter`](https://fontsource.org/fonts/inter) | The font of the app | [SIL Open Font License 1.1](https://openfontlicense.org), Copyright 2016 The Inter Project Authors |
| [Material Symbols](https://github.com/google/material-design-icons), from [`@material-symbols/svg-400`](https://github.com/marella/material-symbols) | The icons, as outlines in `frontend/src/components/icons.generated.ts` | [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0) |
| [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`), with its worker | The preview of PDFs | [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0), Copyright Mozilla Foundation |
| Character maps of pdf.js | Text in PDFs, mainly Asian scripts | BSD 3-Clause, Copyright Adobe Systems Incorporated |
| Foxit fonts of pdf.js | Standard fonts a PDF does not bring along | BSD 3-Clause, Copyright PDFium Authors |
| [Liberation Sans](https://github.com/liberationfonts/liberation-fonts), from pdf.js | The same | GPL 2.0 with font exceptions, Red Hat, Inc. (newer releases of the font are under another licence) |
| Image decoders of pdf.js (OpenJPEG, JBIG2) | JPEG 2000 and JBIG2 pictures in PDFs | BSD 2-Clause (OpenJPEG), BSD 3-Clause and Apache 2.0 (JBIG2, from PDFium); the code around them BSD 2-Clause and Apache 2.0, Copyright Mozilla Foundation |
| [core-js](https://github.com/zloirock/core-js), from pdf.js | What pdf.js needs in older browsers | MIT |

The words "Simple Paperless" in the logo and "Try the demo" on the button in the README are drawn from the
outlines of Inter.

The licence texts of the character maps, the fonts and the decoders of pdf.js are not in `licences.txt` but
beside these files in the built client, below `assets/pdfjs/`.

## Web client

| Part | Licence |
| --- | --- |
| [React](https://react.dev/) (`react`, `react-dom`) | MIT |
| [React Router](https://github.com/remix-run/react-router) (`react-router`) | MIT |
| [MUI](https://mui.com/material-ui/) (`@mui/material`, `@mui/utils`) | MIT |
| [Emotion](https://github.com/emotion-js/emotion) (`@emotion/react`, `@emotion/styled`) | MIT |
| [AG Grid Community](https://www.ag-grid.com/) (`ag-grid-community`, `ag-grid-react`) | MIT |
| [i18next](https://www.i18next.com) (`i18next`, `react-i18next`, `i18next-browser-languagedetector`) | MIT |
| [Workbox](https://github.com/GoogleChrome/workbox), in the service worker, and [vite-plugin-pwa](https://github.com/vite-pwa/vite-plugin-pwa), which registers it | MIT |

## Gateway

| Part | Licence |
| --- | --- |
| [FastAPI](https://github.com/fastapi/fastapi) | MIT |
| [Uvicorn](https://github.com/Kludex/uvicorn) | BSD 3-Clause |
| [HTTPX](https://github.com/encode/httpx) | BSD 3-Clause |
| [Pydantic](https://github.com/pydantic/pydantic) and [pydantic-settings](https://github.com/pydantic/pydantic-settings) | MIT |
| [cryptography](https://github.com/pyca/cryptography) | Apache 2.0 or BSD 3-Clause |
| [python-multipart](https://github.com/Kludex/python-multipart) | Apache 2.0 |
| [SlowAPI](https://github.com/laurents/slowapi) | MIT |

In the image, this file and the [licence](LICENSE) of Simple Paperless are in `/app`, and each Python
package has its licence text in its `.dist-info` folder. The image is built on the official
[Python image](https://hub.docker.com/_/python) with Alpine Linux, whose parts have licences of their own.

Tools for building, testing and checking the code, such as Vite, TypeScript, Playwright, pytest and Ruff,
are not part of the app and are not listed.
