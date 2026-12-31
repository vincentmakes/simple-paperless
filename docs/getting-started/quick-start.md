---
description: Start Simple Paperless with Docker Compose beside your Paperless-ngx server, and update it.
---

# Quick start

In a copy of the [repository](https://github.com/vincentmakes/simple-paperless), with what the [requirements](requirements.md) name:

```bash
cp .env.example .env
openssl rand -base64 48          # a value for SECRET_KEY
```

Set two values in `.env`:

```ini
PAPERLESS_URL=https://paperless.example.com
SECRET_KEY=<the generated value>
```

`SECRET_KEY` must be random, not a phrase of your own: whoever gets hold of a session cookie could try
out phrases until one fits.

Then start it, and open <http://localhost:8989>:

```bash
docker compose pull
docker compose up -d
```

Sign in with your Paperless-ngx account. From another device, use HTTPS or read [Running without
https](../configuration/without-https.md) first. To update:

```bash
docker compose pull
docker compose up -d
```

The image is `ghcr.io/vincentmakes/simple-paperless`, for amd64 and arm64, tagged with the version and
`latest`. To build it from the source in this repository instead, run `docker compose up -d --build`.

If Paperless-ngx runs in Docker on the same host, the app can join its network and reach it by its
service name; `docker-compose.yml` has an example. Set `PAPERLESS_PUBLIC_URL` as well then, so that
"Open in Paperless-ngx" leads to an address your browser knows.
