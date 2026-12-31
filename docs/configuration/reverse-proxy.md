---
description: Put Simple Paperless behind nginx, Caddy or Traefik with HTTPS, a cache or a sign-on in front.
---

# Reverse proxy

**Use HTTPS.** The session cookie is marked `Secure`, so a browser does not keep it on a plain `http://`
address; the sign-in page tells you so. Most browsers make an exception for `localhost`.

The app speaks HTTP and expects a proxy such as nginx, Caddy or Traefik in front. The proxy should

- pass on the `Host` header, or send `X-Forwarded-Host`,
- set `X-Forwarded-For` to the address it sees, and `X-Forwarded-Proto`,
- allow request bodies as large as `MAX_UPLOAD_MB`.

For nginx:

```nginx
location / {
    proxy_pass http://127.0.0.1:8989;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 101m;
}
```

If the proxy runs on the same host, as in the example, set `BIND_ADDRESS=127.0.0.1` in `.env`. The port is
open on every interface of the host otherwise, and the app can be reached past the proxy and its TLS.

Set `FORWARDED_ALLOW_IPS` to the address the proxy has *as the container sees it*, usually the gateway
of the Docker network. Until then, all users share one limit for sign-in attempts. The proxy must
**overwrite** `X-Forwarded-For`, as in the example, not pass on or extend what the client sent
(`$proxy_add_x_forwarded_for` in nginx): a client could otherwise invent a new address for every attempt
and get around the limit. For the same reason, do not name an address from which the port can also be
reached directly. The app needs a host name of its own; it cannot run under a path such as
`/simple-paperless/`.

**A cache in front**, in the proxy or at a CDN, must not keep `/sw.js`, the file by which browsers notice a new
version. The app sends it with `Cache-Control: no-store`. If you have a rule that overrides the headers of the
app, exempt this file from it, and purge a copy that was stored earlier once.

**A sign-on in front** (an authenticating proxy, not the same as [single sign-on](single-sign-on.md)) protects the app only if it is the only way in: set
`BIND_ADDRESS` as above, or close the port with a firewall that also covers the ports Docker publishes. It
needs no other setting. When it expires while the app is open,
the app says so and offers **Sign on again**, which leads through your sign-on and back to the page you were on.
An address that the app does not know, such as the `/oauth2/callback` of a sign-on, is left to the network. One limit:
an upload that meets an expired sign-on still fails as if the server could not be reached.
