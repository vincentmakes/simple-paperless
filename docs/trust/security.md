---
description: What protects your documents and your Paperless-ngx account in Simple Paperless.
---

# Security

- The server address is fixed in the configuration. A browser cannot make the app call another one. The address of an
  identity provider comes from Paperless-ngx, and its client secret stays in the configuration of the app.
- The session cookie travels over HTTPS only, unless you [turn that off](../configuration/without-https.md).
- Changes need a header and an origin that other sites cannot send.
- The page loads nothing from other servers, enforced by a Content Security Policy.
- Only PDFs and pictures are shown in the browser. Every other file type is a download.
- Sign-in attempts are limited per client address.
- The container runs without root, on a read-only file system, and writes no access log.

The installed app keeps its own program files on the device, but no documents.
