---
description: How you sign in with your Paperless-ngx account, and what Simple Paperless keeps and where.
---

# Sign-in and data

You sign in with your Paperless-ngx account. The app exchanges the password for your API token, and from
then on acts as you: you see and change what Paperless-ngx allows you, and nothing else.

With [single sign-on](../configuration/single-sign-on.md) you enter no password here. You sign in at the identity provider, which confirms it to
the app with an *ID token*, and the app exchanges that for the same API token.

| What | Where |
| --- | --- |
| Password | Nowhere; it is used once, to get the token |
| ID token of a single sign-on | Nowhere; it is used once, to get the token |
| A single sign-on that has begun | In a cookie, encrypted, for ten minutes at most |
| API token | In a cookie, encrypted with `SECRET_KEY`; scripts in the browser cannot read it |
| View settings (theme, columns, grouping) | In your browser; those of a saved view in your Paperless-ngx settings |
| Documents, tags and everything else | In Paperless-ngx only |

Signing out deletes the cookie on that device, and over HTTPS also the files the browser has cached. The
token stays valid, because Paperless-ngx has one per user and your other apps share it. If a device is
lost, delete or renew the token in Paperless-ngx; that ends every session of that user. Signing out here does not sign
you out at the identity provider: on a shared device, sign out there too.
