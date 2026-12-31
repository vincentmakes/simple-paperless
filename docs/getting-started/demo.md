---
description: Open the app in GitHub Codespaces with a simulated Paperless-ngx server and an archive of invented documents.
---

# Try the demo

[![Try the demo](../demo-button.svg){ height="44" }](https://codespaces.new/vincentmakes/simple-paperless)

The button opens the app in GitHub Codespaces, with a simulated Paperless-ngx server and an archive of about
375 invented documents; you need a GitHub account, and the time counts towards its Codespaces quota.

1. Create the codespace. The first start takes a few minutes, because it installs the dependencies and
    builds the app.
2. The app opens in a new browser tab. If it does not, open the **Ports** tab in the lower panel of the
    editor and click the globe beside *Simple Paperless demo* (port 8989). The preview inside the editor
    stays empty, since the app does not allow other pages to embed it.
3. Sign in. `demo` / `demo` is filled in already; the page also names the other two accounts:

| User | Password | May |
| --- | --- | --- |
| `demo` | `demo` | Everything on documents, tags, correspondents, document types, storage paths and saved views |
| `reader` | `reader` | Only look, and not at the storage path "Health" |
| `mfa` | `mfa`, then the code `123456` | Everything; shows the sign-in with a second factor |

Try anything: every restart of the codespace brings the original archive back and signs you out. Do not
upload real documents. The port is private by default, which means that only your own GitHub account can
open it. "Open in Paperless-ngx" leads nowhere here, because there is no real server. Delete the codespace on
[github.com/codespaces](https://github.com/codespaces) when you are done.
