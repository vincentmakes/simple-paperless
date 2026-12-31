---
description: Open Simple Paperless at a plain http address on a home network you trust, and what that means.
---

# Running without https

If you open the app at an address such as `http://nas.local:8989`, set this in `.env` and start it again
with `docker compose up -d`, or set it in the template on [Unraid](../getting-started/unraid.md):

```ini
SESSION_COOKIE_SECURE=false
```

Do this only on a network where you trust every device, and never on the internet. Nothing is encrypted
then: anyone who can observe the traffic can read your password when you sign in, see the documents, and
take over your session, which gives them your access to Paperless-ngx. Browsers also withhold some
features from plain `http://`: the app cannot be installed, and signing out does not empty the browser's
cache, so opened documents and thumbnails can stay on the device for up to a day.

`ENVIRONMENT=development` is not needed for this and should stay off.
