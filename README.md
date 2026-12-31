<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
    <img src="docs/logo.svg" width="420" alt="Simple Paperless">
  </picture>
</h1>

<p align="center">
  Your <a href="https://docs.paperless-ngx.com/">Paperless-ngx</a> archive in virtual folders:
  a clean, mobile-friendly web client for your existing server
</p>

<p align="center">
  <a href="https://codespaces.new/vincentmakes/simple-paperless"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/demo-button-dark.svg">
    <img src="docs/demo-button.svg" height="44" alt="Try the demo">
  </picture></a>
  <br>
  <sub>In GitHub Codespaces. Sign in as <code>demo</code> / <code>demo</code>.</sub>
</p>

<p align="center">
  <a href="https://github.com/vincentmakes/simple-paperless/actions/workflows/ci.yml?query=branch%3Amain"><img src="https://github.com/vincentmakes/simple-paperless/actions/workflows/ci.yml/badge.svg?branch=main" height="20" alt="CI status of the main branch"></a>
  <a href="https://github.com/vincentmakes/simple-paperless/actions/workflows/ci.yml?query=branch%3Amain"><img src="https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/vincentmakes/simple-paperless/coverage/backend.json" height="20" alt="Test coverage of the backend"></a>
  <a href="https://github.com/vincentmakes/simple-paperless/actions/workflows/ci.yml?query=branch%3Amain"><img src="https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/vincentmakes/simple-paperless/coverage/frontend.json" height="20" alt="Test coverage of the frontend"></a>
  <a href="https://github.com/vincentmakes/simple-paperless/actions/workflows/github-code-scanning/codeql?query=branch%3Amain"><img src="https://img.shields.io/github/actions/workflow/status/vincentmakes/simple-paperless/github-code-scanning/codeql?branch=main&amp;label=CodeQL" height="20" alt="CodeQL analysis of the main branch"></a>
  <a href="https://github.com/vincentmakes/simple-paperless/pkgs/container/simple-paperless"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Fvincentmakes%2Fsimple-paperless%2Fsimple-paperless&amp;query=%24.downloadCount&amp;label=ghcr%20pulls&amp;color=0f766e&amp;cacheSeconds=3600" height="20" alt="Pulls of the image from the GitHub Container Registry"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-0f766e" height="20" alt="Licence: MIT"></a>
</p>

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

![Documents grouped by storage path, shown as virtual folders inside each other: Taxes in Finance is open, with 2024 and 2025 inside it and Receipts inside 2025, each with its documents indented below it; the filter sidebar has the same tree](docs/screenshots/storage-paths.png)

<table>
  <tr>
    <td width="50%" align="center" valign="top"><img src="docs/screenshots/documents-nested-tags.png" alt="Documents grouped by nested tags, four levels deep: Tax 2025, which is in Taxes in Money, is open, with its own documents and those of Deductions inside it; the filter beside it shows the same tree"><br>Nested tags as a tree</td>
    <td width="50%" align="center" valign="top"><img src="docs/screenshots/quick-preview.png" alt="Preview of an invoice in a panel on the right, with its title, tags and details to edit above the file, beside the document list"><br>Preview and edit beside the list</td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top"><img src="docs/screenshots/phone-documents.png" width="160" alt="Document list on a phone, grouped by storage path: the virtual folders Work, Clients, Meridian Publishing and Invoices are open inside each other, down to the documents"><br>Phone: documents</td>
    <td width="50%" align="center" valign="top"><img src="docs/screenshots/phone-filters.png" width="160" alt="Filter sheet on a phone, with the storage paths as a tree of virtual folders and a button that shows 375 documents"><br>Phone: filters</td>
  </tr>
</table>

<details>
<summary>More pictures: grouped by tag, saved views, a document, upload, dark theme</summary>
<br>

<table>
  <tr>
    <td width="50%" align="center" valign="top"><img src="docs/screenshots/documents-by-tag.png" alt="Document list grouped by tag, with the filter sidebar on the left"><br>Grouped by tag, without nesting</td>
    <td width="50%" align="center" valign="top"><img src="docs/screenshots/saved-views.png" alt="The tab with the saved views in the sidebar; the list differs from the open view, which offers Update and Reset"><br>Saved views</td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top"><img src="docs/screenshots/document-detail.png" alt="A document with its preview on the left and its editable details on the right"><br>A document with its details</td>
    <td width="50%" align="center" valign="top"><img src="docs/screenshots/upload.png" alt="Upload dialog with two files and optional details"><br>Upload</td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top"><img src="docs/screenshots/documents-dark.png" alt="Document list in the dark theme"><br>Dark theme</td>
    <td width="50%"></td>
  </tr>
</table>

</details>

**[Website](https://simple-paperless.verdet.me/)** · **[Documentation](https://simple-paperless.verdet.me/docs/)** · **[Try the demo](https://simple-paperless.verdet.me/docs/getting-started/demo/)**

## Features

- **Document list** with columns you can sort, move, resize and hide
- **Grouping** by tag, correspondent, document type, storage path, year or month; a document with several tags is in
  each of their groups
- **Virtual folders** made from your storage paths, inside each other, in the list and in the filter, see
  [Storage paths as virtual folders](https://simple-paperless.verdet.me/docs/user-guide/virtual-folders/)
- **Nested tags** inside their parents, in the list, the filter and wherever you pick one, see [Nested tags](https://simple-paperless.verdet.me/docs/user-guide/nested-tags/)
- **Search and filters** that are part of the address, so you can bookmark them
- **Saved views** for a search, filters and an order, shared with Paperless-ngx, see [Saved views](https://simple-paperless.verdet.me/docs/user-guide/saved-views/)
- **Thumbnail** of a document when you point at its title or at the eye beside it
- **Quick preview** beside the list, which follows as you click or move through the rows with the arrow keys
- **Editing in the quick preview**: title, tags and the other details are saved as you change them, with *Undo*
- **Editing of many documents** at once
- **Remove from inbox** with one button, which then opens the next document in the inbox, in the quick preview too, see
  [Working through the inbox](https://simple-paperless.verdet.me/docs/user-guide/inbox/#working-through-the-inbox)
- **Rotating a PDF** in the preview, which turns it in Paperless-ngx too. The buttons are there for PDFs, and only for the
  owner of the document or if it has none, because Paperless-ngx lets nobody else but a superuser do it
- **Analyse again** with one button, for an AI tool such as Paperless-AI, see [Analyse again with an AI tool](https://simple-paperless.verdet.me/docs/configuration/ai-tool/)
- **Full page** for a document, with a preview of PDFs and images and the extracted text
- **Upload** by button, drag and drop, or phone camera
- **Management** of tags, correspondents, document types and storage paths, with nested tags and virtual folders as a tree
- **Single sign-on** through the identity provider of your Paperless-ngx, see [Single sign-on](https://simple-paperless.verdet.me/docs/configuration/single-sign-on/)
- **Installable** on phones and computers, with a light and a dark theme
- **Several languages** for the interface, which follows your browser and can be switched in *Settings*. What a language
  lacks is shown in English, see [Translating](https://simple-paperless.verdet.me/docs/development/translating/)

## From the scanner to the archive

A common way to work with Paperless-ngx, and the place of this app in it:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/workflow-dark.png">
  <img src="docs/workflow.png" alt="Five steps from left to right. Without you: 1, the scanner saves the paper as a file in a network folder; 2, Paperless-ngx takes it in, reads the text and adds the inbox tag and the tag the AI tool waits for; 3, Paperless-AI fills in title, correspondent, type and tags and takes its own tag off. You, in Simple Paperless: 4, check and correct the document, or send it back with Analyse again; 5, remove it from the inbox. Below each step the same document as it is in Paperless-ngx then: first without details and with both tags, at the end with its details and without the inbox tag">
</picture>

The first three steps happen without you. They are set up in Paperless-ngx and in the AI tool, here
[Paperless-AI](https://github.com/clusterzx/paperless-ai). This app is for the last two:
[working through the inbox](https://simple-paperless.verdet.me/docs/user-guide/inbox/), and [Analyse again](https://simple-paperless.verdet.me/docs/configuration/ai-tool/) for a
document the AI tool got wrong. It works the same without an AI tool; there is then more to fill in by hand.

## Quick start

You need **Paperless-ngx 3.5 or later** and Docker with Compose, see [Requirements](https://simple-paperless.verdet.me/docs/getting-started/requirements/).
In a copy of this repository:

```bash
cp .env.example .env      # then set PAPERLESS_URL and SECRET_KEY in it
docker compose pull
docker compose up -d
```

`SECRET_KEY` must be random: `openssl rand -base64 48` makes one. Open <http://localhost:8989> and sign in with your
Paperless-ngx account. From another device, use HTTPS or read
[Running without https](https://simple-paperless.verdet.me/docs/configuration/without-https/) first. The [Quick start](https://simple-paperless.verdet.me/docs/getting-started/quick-start/) has the
details.

On **Unraid**, install it from [Community Applications](https://ca.unraid.net/apps/simple-paperless-1e2jwyj1j5to53), see [Unraid](https://simple-paperless.verdet.me/docs/getting-started/unraid/).

## Documentation

All of it is at <https://simple-paperless.verdet.me/docs/>.

- **Getting started**: [Try the demo](https://simple-paperless.verdet.me/docs/getting-started/demo/) · [Requirements](https://simple-paperless.verdet.me/docs/getting-started/requirements/) ·
  [Quick start](https://simple-paperless.verdet.me/docs/getting-started/quick-start/) · [Unraid](https://simple-paperless.verdet.me/docs/getting-started/unraid/)
- **User guide**: [Storage paths as virtual folders](https://simple-paperless.verdet.me/docs/user-guide/virtual-folders/) · [Nested tags](https://simple-paperless.verdet.me/docs/user-guide/nested-tags/) ·
  [Inbox](https://simple-paperless.verdet.me/docs/user-guide/inbox/) · [Saved views](https://simple-paperless.verdet.me/docs/user-guide/saved-views/)
- **Configuration**: [Settings](https://simple-paperless.verdet.me/docs/configuration/settings/) · [Single sign-on](https://simple-paperless.verdet.me/docs/configuration/single-sign-on/) ·
  [AI tool](https://simple-paperless.verdet.me/docs/configuration/ai-tool/) · [Reverse proxy](https://simple-paperless.verdet.me/docs/configuration/reverse-proxy/) ·
  [Running without https](https://simple-paperless.verdet.me/docs/configuration/without-https/)
- **Sign-in and security**: [Sign-in and data](https://simple-paperless.verdet.me/docs/trust/sign-in-and-data/) · [Security](https://simple-paperless.verdet.me/docs/trust/security/)
- **Development**: [Development](https://simple-paperless.verdet.me/docs/development/development/) · [Translating](https://simple-paperless.verdet.me/docs/development/translating/) ·
  [Documentation](https://simple-paperless.verdet.me/docs/development/documentation/) · [Release notes](https://simple-paperless.verdet.me/docs/release-notes/)

## Licence

[MIT](LICENSE). The fonts, icons and libraries in the app have licences of their own, listed in
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). The app itself shows their texts under
*Settings → About → Open-source licences*.
