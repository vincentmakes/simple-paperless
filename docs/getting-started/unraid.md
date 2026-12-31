---
description: Install Simple Paperless on Unraid from Community Applications or with the template.
---

# Unraid

The template is in <https://github.com/vincentmakes/unraid-templates>. In Community Applications, search for
*Simple Paperless*. If it is not listed there, add the template by hand:

1. Save it from Unraid's terminal:

    ```bash
    curl -fL -o /boot/config/plugins/dockerMan/templates-user/my-simple-paperless.xml \
      https://raw.githubusercontent.com/vincentmakes/unraid-templates/main/templates/simple-paperless.xml
    ```

2. Choose it under *Docker → Add Container → Template*.

Two fields are required:

- **Paperless-ngx Address**: Paperless-ngx as the container reaches it, with the address and port of the
    server, not `localhost`.
- **Secret Key**: generate it with `openssl rand -base64 48` in Unraid's terminal.

If you open the app at a plain `http://` address such as `http://tower:8989`, sign-in needs the field
*HTTPS Only* (`SESSION_COOKIE_SECURE`) set to `false`; read [Running without https](../configuration/without-https.md)
for what that means. The template starts the container with the same read-only file system and dropped
capabilities as `docker-compose.yml`. The app stores nothing, so there is no appdata folder.
