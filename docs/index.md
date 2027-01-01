---
description: Documentation of Simple Paperless, a clean, mobile-friendly web client that shows your Paperless-ngx archive in virtual folders.
---

![Simple Paperless](logo.svg#only-light){ width="320" }
![Simple Paperless](logo-dark.svg#only-dark){ width="320" }

# Simple Paperless

Your [Paperless-ngx](https://docs.paperless-ngx.com/) archive in virtual folders: a clean, mobile-friendly web client
for your existing server.

Simple Paperless shows your archive in virtual folders. A virtual folder is a view, not a place. It is made
from what Paperless-ngx already knows about a document: its storage path, its tags, its correspondent, its type
and its date. So one document can be in several of them at once, for example under each of its tags, and you choose
the hierarchy that suits what you are looking for. Group the list by storage path, tag, correspondent, type,
year or month, open and close whole branches, filter with the same tree of storage paths or tags in the
sidebar, and preview or edit a document beside the list, on a phone as well as on a desktop.

Nothing in Paperless-ngx is altered for this. No folder is created on the server, no file is moved or copied,
and its tags, storage paths, saved views and permissions are used as they are.

It runs beside Paperless-ngx, uses its accounts and permissions, and stores no documents of its own. This is
an independent project, not affiliated with or endorsed by the Paperless-ngx project.

![Documents grouped by storage path, shown as virtual folders inside each other: Taxes in Finance is open, with 2024 and 2025 inside it and Receipts inside 2025, each with its documents indented below it; the filter sidebar has the same tree](screenshots/storage-paths.png)

## Where to go next

| Section | What is in it |
| --- | --- |
| [Getting Started](getting-started/demo.md) | [The demo](getting-started/demo.md), the [requirements](getting-started/requirements.md), the [quick start](getting-started/quick-start.md) with Docker, and [Unraid](getting-started/unraid.md) |
| [User Guide](user-guide/virtual-folders.md) | [Storage paths as virtual folders](user-guide/virtual-folders.md), [nested tags](user-guide/nested-tags.md), [the inbox](user-guide/inbox.md) and [saved views](user-guide/saved-views.md) |
| [Configuration](configuration/settings.md) | The [settings](configuration/settings.md), [single sign-on](configuration/single-sign-on.md), [an AI tool](configuration/ai-tool.md), the [reverse proxy](configuration/reverse-proxy.md) and [running without https](configuration/without-https.md) |
| [Sign-in and Security](trust/sign-in-and-data.md) | [Sign-in and data](trust/sign-in-and-data.md): what is kept where; [security](trust/security.md) |
| [Development](development/development.md) | [Working on the app](development/development.md), [translating it](development/translating.md), and [how this site is built](development/documentation.md) |
| [Release Notes](release-notes.md) | What changed in each version |

The website is [simple-paperless.verdet.me](https://simple-paperless.verdet.me/), the source is on
[GitHub](https://github.com/vincentmakes/simple-paperless).

Made by [Vincent Verdet](https://cv.verdet.me) · [GitHub](https://github.com/vincentmakes) · [LinkedIn](https://www.linkedin.com/in/vincent-verdet/) · [Ko-fi](https://ko-fi.com/vincentmakes)
