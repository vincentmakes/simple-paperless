---
description: The most common settings of Simple Paperless in the .env file, with their defaults.
---

# Settings

The most common settings of `.env`. The complete list is in
[`dev/ARCHITECTURE.md`](https://github.com/vincentmakes/simple-paperless/blob/main/dev/ARCHITECTURE.md#configuration-environment-variables).

| Variable | Default | Meaning |
| --- | --- | --- |
| `PAPERLESS_URL` | required | Where the app reaches Paperless-ngx |
| `SECRET_KEY` | required | Encrypts the sessions; at least 32 characters |
| `PAPERLESS_PUBLIC_URL` | `PAPERLESS_URL` | Where your browser reaches Paperless-ngx |
| `PORT` | `8989` | Port on the host |
| `BIND_ADDRESS` | all | Address of the host on which the port is open; `127.0.0.1` behind a [reverse proxy](reverse-proxy.md) on the same host |
| `SESSION_COOKIE_SECURE` | `true` | `false` allows plain `http://`, see [Running without https](without-https.md) |
| `SESSION_MAX_AGE_DAYS` | `30` | Days until you have to sign in again |
| `MAX_UPLOAD_MB` | `100` | Largest file for upload |
| `MAX_DOCUMENTS` | `10000` | Up to this many documents, the list is loaded whole; a longer one loads while you scroll |
| `RESCAN_TAG` | none | Tag for the button *Analyse again*, see [Analyse again with an AI tool](ai-tool.md) |
| `SSO_PROVIDER_ID` | none | Provider for [single sign-on](single-sign-on.md) |
| `SSO_CLIENT_SECRET` | none | Secret of its client, if it has one |
| `SSO_TOKEN_AUTH_METHOD` | as Paperless-ngx | How that secret is sent, if Paperless-ngx has a `token_auth_method` for the provider |
| `SSO_SCOPE` | `openid profile email` | What the identity provider is asked for; **if Paperless-ngx syncs groups, the same as there** |
| `FORWARDED_ALLOW_IPS` | `127.0.0.1` | Address of your reverse proxy |
