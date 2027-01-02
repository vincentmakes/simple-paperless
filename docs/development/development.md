---
description: Run Simple Paperless from the source against a simulated Paperless-ngx, test it, and work on it in a codespace.
---

# Development

Needs Python 3.11 or later and Node.js 22 (22.22 or later). No Paperless-ngx server is needed: the
repository has a simulated one with a sample archive.

```bash
make install         # once
make dev-fake        # terminal 1: simulated Paperless-ngx on :8010
make dev-backend     # terminal 2: gateway on :8000
make dev-frontend    # terminal 3: web client on :5173
```

Open <http://localhost:5173> and sign in as `demo` / `demo`, or with *Sign in with Fake SSO*: the simulated server is an
identity provider as well.

| Command | Does |
| --- | --- |
| `make lint` | Checks format and style of both parts |
| `make test` | Runs the backend and frontend tests |
| `make coverage` | Runs them again and says how much of the code they reach |
| `make test-e2e` | Builds the client and tests it in a browser; needs `npx playwright install chromium` in `frontend/` once |
| `make format` | Formats the backend |
| `make lock` | Writes the lockfiles of the backend and the website again after a change of their dependencies; needs [uv](https://docs.astral.sh/uv/) |
| `make contract` | Records the tests of the gateway's API as cases, which the gateway of the [Apple app](apple-app.md) has to answer in the same way |
| `make apple` | Builds the client and writes the Xcode project of the [Apple app](apple-app.md); needs a Mac |
| `make site` | Builds the website and this documentation, and checks both; see [Documentation](documentation.md) |
| `make site-serve` | Serves what `make site` built on <http://localhost:8080> |
| `make demo` | Serves the built client with the simulated server on <http://localhost:8989>, configured as in production; run `npm run build:demo` in `frontend/` first, which also fills in the sign-in |

Safari does not keep the session cookie of `make demo`, because the address is not `https://`. Use
`SESSION_COOKIE_SECURE=false make demo` there.

The logo is defined in `frontend/src/components/logo.ts`. After a change to it or to the design tokens, run
`npm run gen:app-icons` in `frontend/`, which draws the app icons and the logos in `docs/` again,
`npm run gen:demo-button`, which does the same for the button on [Try the demo](../getting-started/demo.md),
`npm run gen:workflow`, which does it for the picture of [the way from the scanner to the archive](../user-guide/inbox.md),
and with `make demo` running
`npm run gen:social-preview`, which makes the picture for links to this project. GitHub does not take that one
from the repository: upload `docs/social-preview.png` under *Settings → General → Social preview*.

`npm run gen:website` writes what the website and this documentation take from the app: the design tokens, the logo, the
font, the icons and their licence texts. Run it after a change to the logo or to the design tokens, after
`npm run gen:app-icons`, and when a page of the website uses another icon.

## In a codespace

The [dev container](https://github.com/vincentmakes/simple-paperless/blob/main/.devcontainer/devcontainer.json) has Python, Node.js and all dependencies, and works
in VS Code with Docker as well. The demo is running already, and its simulated server is the one to
develop against, so two terminals are enough:

```bash
make dev-backend     # terminal 1
make dev-frontend    # terminal 2, then open port 5173 from the Ports tab
```

Changes show up on port 5173 at once. The demo on port 8989 keeps the client it was built with:
`npm run build:demo` in `frontend/` renews it, and `bash scripts/demo.sh stop` followed by
`bash scripts/demo.sh start` restarts its servers. `make test-e2e` needs a browser first: run
`npx playwright install --with-deps chromium` in `frontend/`.
