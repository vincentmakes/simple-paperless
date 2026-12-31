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
  <a href="https://github.com/vincentmakes/simple-paperless/pkgs/container/simple-paperless"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Fvincentmakes%2Fsimple-paperless%2Fsimple-paperless&amp;query=%24.downloadCount&amp;label=ghcr%20pulls&amp;color=0f766e&amp;cacheSeconds=3600" height="20" alt="Pulls of the image from the GitHub Container Registry"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-0f766e" height="20" alt="Licence: MIT"></a>
</p>

Simple Paperless shows your archive in virtual folders. A folder here is a view, not a place. It is made from
what Paperless-ngx already knows about a document: its storage path, its tags, its correspondent, its type and
its date. So one document can be in several folders at once, for example under each of its tags, and you choose
the hierarchy that suits what you are looking for. Group the list by storage path, tag, correspondent, type,
year or month, open and close whole branches, filter with the same tree of storage paths or tags in the
sidebar, and preview or edit a document beside the list, on a phone as well as on a desktop.

Nothing in Paperless-ngx is altered for this. No folder is created on the server, no file is moved or copied,
and its tags, storage paths, saved views and permissions are used as they are.

It runs beside Paperless-ngx, uses its accounts and permissions, and stores no documents of its own. This is
an independent project, not affiliated with or endorsed by the Paperless-ngx project.

![Documents grouped by storage path, shown as folders inside each other: Taxes in Finance is open, with 2024 and 2025 inside it and Receipts inside 2025, each with its documents indented below it; the filter sidebar has the same folders](docs/screenshots/storage-paths.png)

<table>
  <tr>
    <td width="50%" align="center" valign="top"><img src="docs/screenshots/documents-nested-tags.png" alt="Documents grouped by nested tags, four levels deep: Tax 2025, which is in Taxes in Money, is open, with its own documents and those of Deductions inside it; the filter beside it shows the same tree"><br>Nested tags as a tree</td>
    <td width="50%" align="center" valign="top"><img src="docs/screenshots/quick-preview.png" alt="Preview of an invoice in a panel on the right, with its title, tags and details to edit above the file, beside the document list"><br>Preview and edit beside the list</td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top"><img src="docs/screenshots/phone-documents.png" width="160" alt="Document list on a phone, grouped by storage path: the folders Work, Clients, Meridian Publishing and Invoices are open inside each other, down to the documents"><br>Phone: documents</td>
    <td width="50%" align="center" valign="top"><img src="docs/screenshots/phone-filters.png" width="160" alt="Filter sheet on a phone, with the storage paths as a folder tree and a button that shows 375 documents"><br>Phone: filters</td>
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

## Contents

- **Look at it**: [Try the demo](#try-the-demo) · [Features](#features)
- **Run it**: [Requirements](#requirements) · [Quick start](#quick-start) · [Unraid](#unraid) ·
  [Configuration](#configuration) · [Reverse proxy](#reverse-proxy) · [Running without https](#running-without-https)
- **Trust it**: [Sign-in and data](#sign-in-and-data) · [Security](#security)
- **Work on it**: [Development](#development) · [In a codespace](#in-a-codespace) ·
  [Documentation](#documentation) · [Licence](#licence)

## Try the demo

<p>
  <a href="https://codespaces.new/vincentmakes/simple-paperless"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/demo-button-dark.svg">
    <img src="docs/demo-button.svg" height="44" alt="Try the demo">
  </picture></a>
</p>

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

## Features

- **Document list** with columns you can sort, move, resize and hide
- **Grouping** by tag, correspondent, document type, storage path, year or month; a document with several tags is in
  each of their groups
- **Storage paths as virtual folders** inside each other, in the list and in the filter, see
  [below](#storage-paths-as-folders)
- **Nested tags** inside their parents, in the list, the filter and wherever you pick one, see [below](#nested-tags)
- **Search and filters** that are part of the address, so you can bookmark them
- **Saved views** for a search, filters and an order, shared with Paperless-ngx, see [below](#saved-views)
- **Thumbnail** of a document when you point at its title or at the eye beside it
- **Quick preview** beside the list, which follows as you click or move through the rows with the arrow keys
- **Editing in the quick preview**: title, tags and the other details are saved as you change them, with *Undo*
- **Editing of many documents** at once
- **Remove from inbox** with one button, which then opens the next document in the inbox, in the quick preview too, see
  [below](#working-through-the-inbox)
- **Rotating a PDF** in the preview, which turns it in Paperless-ngx too. The buttons are there for PDFs, and only for the
  owner of the document or if it has none, because Paperless-ngx lets nobody else but a superuser do it
- **Analyse again** with one button, for an AI tool such as Paperless-AI, see [below](#analyse-again-with-an-ai-tool)
- **Full page** for a document, with a preview of PDFs and images and the extracted text
- **Upload** by button, drag and drop, or phone camera
- **Management** of tags, correspondents, document types and storage paths, with nested tags and folders as a tree
- **Single sign-on** through the identity provider of your Paperless-ngx, see [below](#single-sign-on)
- **Installable** on phones and computers, with a light and a dark theme

The interface is in English. It is prepared for other languages.

### Storage paths as folders

In Paperless-ngx, storage paths are a plain list: each has a name, and a template that decides where the
files are kept. This app shows them as virtual folders inside each other. The folders come from the **names**:

| Storage path | Shown as |
| --- | --- |
| `Finance/Bank`, `Finance/Taxes` | *Bank* and *Taxes* in *Finance* |
| `Home`, `Home/Utilities` | *Utilities* in *Home*, next to the documents that are directly in *Home* |
| `Car` | *Car*, at the top |

So name your storage paths with a `/` wherever you want a folder. The folders are in the storage path filter, and in
the list when you choose *Group by → Storage path*; on a phone, *Group by* is behind the sliders icon. Ticking a
folder in the filter selects everything in it; while you search there, everything you see in it. If you prefer a
plain list with the full names, turn off *Show as folders* under *Group by*, or with the button in the header of
the filter.

*Manage → Storage paths* has the same folders. There you choose the folder of a storage path, add one to a folder, and
rename or move a whole folder. That renames every storage path in it, one after the other, since Paperless-ngx has no
folders of its own to rename. If one fails, the app stops, and says how many were renamed and where it stopped; those
after it are still in the old folder. Storage paths you may not change stay where they are, and the dialog names them
before you save.

The folders are only a view of this app. They say nothing about the folders on the disk of your server, which
follow the template, and turning them on or off moves no file. Paperless-ngx does move files when you give a
document another storage path, or change the template; renaming a folder changes neither.

### Nested tags

In Paperless-ngx a tag can have a parent, up to five levels deep: *Bank* and *Taxes* in *Money*. This app shows them that
way in the list when you choose *Group by → Tags*, in the tag filter, wherever you pick a tag, and in *Manage*, where you
also choose the parent of a tag.

- **A document is listed under the deepest tags it has.** One with *Money* and *Bank* is in *Bank*, inside *Money*, and is
  counted once in *Money*. One with only *Money* is directly in *Money*. If you prefer every tag side by side, turn off
  *Show nested* under *Group by*, or with the button in the header of the filter.
- **Parents come along.** Paperless-ngx gives a document the parents of each of its tags, and takes the tags below away
  when you remove a parent. The app shows this at once and says so; in the quick preview, *Undo* takes all of it back.
- **Giving a tag a parent changes its documents**: all of them get the parent too. **Deleting a tag deletes the tags
  below it.** *Manage* says how many documents and which tags before you confirm.

### From the scanner to the archive

A common way to work with Paperless-ngx, and the place of this app in it:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/workflow-dark.png">
  <img src="docs/workflow.png" alt="Five steps from left to right. Without you: 1, the scanner saves the paper as a file in a network folder; 2, Paperless-ngx takes it in, reads the text and adds the inbox tag and the tag the AI tool waits for; 3, Paperless-AI fills in title, correspondent, type and tags and takes its own tag off. You, in Simple Paperless: 4, check and correct the document, or send it back with Analyse again; 5, remove it from the inbox. Below each step the same document as it is in Paperless-ngx then: first without details and with both tags, at the end with its details and without the inbox tag">
</picture>

The first three steps happen without you. They are set up in Paperless-ngx, which watches the folder and gives new
documents their tags, and in the AI tool, here [Paperless-AI](https://github.com/clusterzx/paperless-ai). The tools do not
talk to each other: a tag on the document hands it from one to the next, and the document stays in Paperless-ngx all the time.

This app is for the last two: [working through the inbox](#working-through-the-inbox), and
[Analyse again](#analyse-again-with-an-ai-tool) for a document the AI tool got wrong. It works the same without an AI tool;
there is then more to fill in by hand.

### Working through the inbox

Paperless-ngx puts its inbox tags on new documents. Filter the list by *Inbox*, open the first document, correct what is
wrong and *Save*, then press **Remove from inbox**: that opens the next document of the list that is in the inbox and that you may change. After the last one it goes on with
the first from the top, and when the list shows no other, it returns to the list. So it works without the filter too. While there
are unsaved changes, only *Save* is offered; it keeps the document in the inbox. The quick preview has the same as a round green button:
it goes on to the next document as well, stays on the last one, and *Undo* puts back the one you have just removed.
On a larger screen, each row of a list filtered on the inbox has such a button at its right edge as well, for documents that need no more than a look at the row.
With the keyboard, Enter goes from one button to the next.
For selected documents, *Out of inbox* in the bar does the same without opening any. Tags inside an inbox tag are removed with it, and the app names them.

### Saved views

*Views* in the sidebar, or in the filter sheet on a phone, lists the saved views of your Paperless-ngx account. *Save
current view* adds one. It is a real saved view of Paperless-ngx, private to you, and is there on every device.

- **Grouping and columns are remembered with the view, for you alone.** They are kept in your own settings in
  Paperless-ngx and follow you to every device. Somebody you share the view with has their own.
- They get there when you save or update the view. Until then, each browser remembers them for itself. So it does for an
  account without the permission *UISettings: Add* in Paperless-ngx.
- **A view made in Paperless-ngx may have rules that this app does not know**, such as custom fields. It is marked
  *Partly shown*: the list then has more documents than the view has there. Updating it here keeps those rules.
- The inbox filter is saved as the inbox tags there are at that moment.

## Requirements

- **Paperless-ngx 3.5 or later.** The app says so at sign-in if the server is older.
- Docker with Compose, or [Unraid](#unraid).
- HTTPS, see [Reverse proxy](#reverse-proxy). On a home network you trust it also works
  [without](#running-without-https).

## Quick start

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
https](#running-without-https) first. To update:

```bash
docker compose pull
docker compose up -d
```

The image is `ghcr.io/vincentmakes/simple-paperless`, for amd64 and arm64, tagged with the version and
`latest`. To build it from the source in this repository instead, run `docker compose up -d --build`.

If Paperless-ngx runs in Docker on the same host, the app can join its network and reach it by its
service name; `docker-compose.yml` has an example. Set `PAPERLESS_PUBLIC_URL` as well then, so that
"Open in Paperless-ngx" leads to an address your browser knows.

## Unraid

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
*HTTPS Only* (`SESSION_COOKIE_SECURE`) set to `false`; read [Running without https](#running-without-https)
for what that means. The template starts the container with the same read-only file system and dropped
capabilities as `docker-compose.yml`. The app stores nothing, so there is no appdata folder.

## Configuration

The most common settings of `.env`. The complete list is in
[`dev/ARCHITECTURE.md`](dev/ARCHITECTURE.md#configuration-environment-variables).

| Variable | Default | Meaning |
| --- | --- | --- |
| `PAPERLESS_URL` | required | Where the app reaches Paperless-ngx |
| `SECRET_KEY` | required | Encrypts the sessions; at least 32 characters |
| `PAPERLESS_PUBLIC_URL` | `PAPERLESS_URL` | Where your browser reaches Paperless-ngx |
| `PORT` | `8989` | Port on the host |
| `BIND_ADDRESS` | all | Address of the host on which the port is open; `127.0.0.1` behind a [reverse proxy](#reverse-proxy) on the same host |
| `SESSION_COOKIE_SECURE` | `true` | `false` allows plain `http://`, see [below](#running-without-https) |
| `SESSION_MAX_AGE_DAYS` | `30` | Days until you have to sign in again |
| `MAX_UPLOAD_MB` | `100` | Largest file for upload |
| `MAX_DOCUMENTS` | `10000` | Up to this many documents, the list is loaded whole; a longer one loads while you scroll |
| `RESCAN_TAG` | none | Tag for the button *Analyse again*, see [below](#analyse-again-with-an-ai-tool) |
| `SSO_PROVIDER_ID` | none | Provider for [single sign-on](#single-sign-on) |
| `SSO_CLIENT_SECRET` | none | Secret of its client, if it has one |
| `SSO_TOKEN_AUTH_METHOD` | as Paperless-ngx | How that secret is sent, if Paperless-ngx has a `token_auth_method` for the provider |
| `SSO_SCOPE` | `openid profile email` | What the identity provider is asked for; **if Paperless-ngx syncs groups, the same as there** |
| `FORWARDED_ALLOW_IPS` | `127.0.0.1` | Address of your reverse proxy |

### Single sign-on

If people sign in to Paperless-ngx through an identity provider (OpenID Connect), such as Authentik, Authelia or
Keycloak, they can do the same here. The sign-in page then has a second button, *Sign in with …*, with the name the
provider has in Paperless-ngx. Password and API token go on working.

1. At the identity provider, open **the client that Paperless-ngx uses** and add one more redirect URI. Do not
   create a client for this app: Paperless-ngx accepts a sign-in for its own client only.

   ```text
   https://<address of this app>/api/v1/auth/sso/callback
   ```

2. Set these in `.env` and start the app again. `SSO_PROVIDER_ID` is the `provider_id` in
   `PAPERLESS_SOCIALACCOUNT_PROVIDERS` of Paperless-ngx. Leave out the secret if the client has none.

   ```ini
   SSO_PROVIDER_ID=authentik
   SSO_CLIENT_SECRET=<the secret of that client, as in Paperless-ngx>
   ```

   If the provider has a `token_auth_method` there, set `SSO_TOKEN_AUTH_METHOD` to the same value
   (`client_secret_basic` or `client_secret_post`).

3. **If Paperless-ngx syncs groups** (`PAPERLESS_SOCIAL_ACCOUNT_SYNC_GROUPS`, or superuser or staff by group), set `SSO_SCOPE` to
   the scopes that Paperless-ngx asks for, for example `openid profile email groups`, and make sure that the ID token has the
   groups claim. Otherwise a sign-in through this app can take all groups from a user in Paperless-ngx. The app notices when
   the ID token and *userinfo* name different groups, but not a scope that it never asked for.

The app learns the rest from Paperless-ngx, and has to reach the identity provider itself, at the address that
Paperless-ngx has for it. If the button does not appear although `SSO_PROVIDER_ID` is set, Paperless-ngx does not answer
or has no OpenID Connect provider with this id.

If the button is there but pressing it says *Single sign-on is not available right now*, the app could not use the
identity provider's discovery document. The commonest cause is a provider behind a TLS proxy that it does not know of:
asked over https, it names `http://` addresses all the same, and the app refuses those, since the client secret would
travel in clear. Correct that at the provider, in its external address or in how it takes the proxy's forwarded headers.

What to know before you turn it on:

- **One provider, and only OpenID Connect.** Other kinds that Paperless-ngx knows, such as a sign-in with GitHub, are
  not offered.
- **An account with a one-time code in Paperless-ngx cannot sign in this way**, even if the identity provider has already
  asked for a second factor: `PAPERLESS_SOCIAL_ACCOUNT_MFA_TRUSTED_AMR` has no effect here. Such an account uses username,
  password and code, or an API token.
- **Paperless-ngx decides who has an account.** Whoever has none is refused, unless `PAPERLESS_SOCIAL_AUTO_SIGNUP` is
  on: then Paperless-ngx may create the account. It does so from the ID token alone, while in a sign-in of its own it
  prefers *userinfo*. If your provider names `preferred_username` and `email` in userinfo only, the new account gets a
  made-up user name and no e-mail address. So have people sign in at Paperless-ngx itself the first time, or put
  those claims into the ID token.
- **Groups have to be the same in the ID token and in *userinfo***, the two places where an identity provider names them. In
  a sign-in through this app, Paperless-ngx sees the ID token alone. If it takes groups from the provider
  (`PAPERLESS_SOCIAL_ACCOUNT_SYNC_GROUPS`, or superuser and staff by group), it would give people other groups than in a
  sign-in of its own, or take groups away. So the app refuses when userinfo has groups and the ID token has different ones
  or none.
  - The sign-in page then says *Single sign-on is not set up completely for this app*, and the log says why.
  - The app cannot see whether your Paperless-ngx uses the groups at all, so it refuses also when it does not.
  - Have the provider put the same `groups` claim into the ID token. If it does that for a scope, ask for it with
    `SSO_SCOPE`, for example `openid profile email groups`.
  - If your groups are in a claim of another name (`PAPERLESS_SOCIAL_ACCOUNT_SYNC_GROUPS_CLAIM`), the app does not compare
    them, and you have to check this yourself.

This is not the same as [a sign-on in front](#reverse-proxy) of the app. That one decides who can open the page at all, and
people still sign in to Paperless-ngx on it. You can use both.

### Analyse again with an AI tool

Tools such as [Paperless-AI](https://github.com/clusterzx/paperless-ai) can analyse a document when it gets a certain tag.
Create that tag in Paperless-ngx and set `RESCAN_TAG` to its name. The quick preview and the page of a document
then have a button **Analyse again**, which gives the document this tag. That is all this app does: it does not talk
to the AI tool, and shows *Waiting for analysis* for as long as the document has the tag.

Whatever analyses the document has to take the tag off again afterwards. Until then the document stays
*Waiting for analysis*, and the button does not come back.

As the [configuration guide](https://github.com/clusterzx/paperless-ai/blob/main/docs/guide/configuration.md) of
Paperless-AI describes it, three settings make it process only documents with a certain tag: `PROCESS_PREDEFINED_DOCUMENTS`,
`TAGS` and `REMOVE_TRIGGER_TAGS`. New documents then need the tag too. For the values, for other ways to start an analysis
and for what applies to your version, see that guide and its
[installation guide](https://github.com/clusterzx/paperless-ai/blob/main/docs/guide/installation.md).

## Reverse proxy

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

**A sign-on in front** (an authenticating proxy, not the same as [single sign-on](#single-sign-on)) protects the app only if it is the only way in: set
`BIND_ADDRESS` as above, or close the port with a firewall that also covers the ports Docker publishes. It
needs no other setting. When it expires while the app is open,
the app says so and offers **Sign on again**, which leads through your sign-on and back to the page you were on.
An address that the app does not know, such as the `/oauth2/callback` of a sign-on, is left to the network. One limit:
an upload that meets an expired sign-on still fails as if the server could not be reached.

## Running without https

If you open the app at an address such as `http://nas.local:8989`, set this in `.env` and start it again
with `docker compose up -d`, or set it in the template on [Unraid](#unraid):

```ini
SESSION_COOKIE_SECURE=false
```

Do this only on a network where you trust every device, and never on the internet. Nothing is encrypted
then: anyone who can observe the traffic can read your password when you sign in, see the documents, and
take over your session, which gives them your access to Paperless-ngx. Browsers also withhold some
features from plain `http://`: the app cannot be installed, and signing out does not empty the browser's
cache, so opened documents and thumbnails can stay on the device for up to a day.

`ENVIRONMENT=development` is not needed for this and should stay off.

## Sign-in and data

You sign in with your Paperless-ngx account. The app exchanges the password for your API token, and from
then on acts as you: you see and change what Paperless-ngx allows you, and nothing else.

With [single sign-on](#single-sign-on) you enter no password here. You sign in at the identity provider, which confirms it to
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

## Security

- The server address is fixed in the configuration. A browser cannot make the app call another one. The address of an
  identity provider comes from Paperless-ngx, and its client secret stays in the configuration of the app.
- The session cookie travels over HTTPS only, unless you [turn that off](#running-without-https).
- Changes need a header and an origin that other sites cannot send.
- The page loads nothing from other servers, enforced by a Content Security Policy.
- Only PDFs and pictures are shown in the browser. Every other file type is a download.
- Sign-in attempts are limited per client address.
- The container runs without root, on a read-only file system, and writes no access log.

The installed app keeps its own program files on the device, but no documents.

## Development

Needs Python 3.11 or later and Node.js 22 (22.22 or later). No Paperless-ngx server is needed: the
repository has a simulated one with a sample archive.

```bash
make install         # once
make dev-fake        # terminal 1: simulated Paperless-ngx on :8010
make dev-backend     # terminal 2: gateway on :8000
make dev-frontend    # terminal 3: web client on :5173
```

Open <http://localhost:5173> and sign in as `demo` / `demo`, or with *Sign in with Fake SSO*: the simulated server is an
identity provider as well.

| Command | Does |
| --- | --- |
| `make lint` | Checks format and style of both parts |
| `make test` | Runs the backend and frontend tests |
| `make coverage` | Runs them again and says how much of the code they reach |
| `make test-e2e` | Builds the client and tests it in a browser; needs `npx playwright install chromium` in `frontend/` once |
| `make format` | Formats the backend |
| `make lock` | Writes the backend's lockfiles again after a change of its dependencies; needs [uv](https://docs.astral.sh/uv/) |
| `make demo` | Serves the built client with the simulated server on <http://localhost:8989>, configured as in production; run `npm run build:demo` in `frontend/` first, which also fills in the sign-in |

Safari does not keep the session cookie of `make demo`, because the address is not `https://`. Use
`SESSION_COOKIE_SECURE=false make demo` there.

The logo is defined in `frontend/src/components/logo.ts`. After a change to it or to the design tokens, run
`npm run gen:app-icons` in `frontend/`, which draws the app icons and the logos in `docs/` again,
`npm run gen:demo-button`, which does the same for the button "Try the demo" above,
`npm run gen:workflow`, which does it for the picture of [the way from the scanner to the archive](#from-the-scanner-to-the-archive),
and with `make demo` running
`npm run gen:social-preview`, which makes the picture for links to this project. GitHub does not take that one
from the repository: upload `docs/social-preview.png` under *Settings → General → Social preview*.

### In a codespace

The [dev container](.devcontainer/devcontainer.json) has Python, Node.js and all dependencies, and works
in VS Code with Docker as well. The demo is running already, and its simulated server is the one to
develop against, so two terminals are enough:

```bash
make dev-backend     # terminal 1
make dev-frontend    # terminal 2, then open port 5173 from the Ports tab
```

Changes show up on port 5173 at once. The demo on port 8989 keeps the client it was built with:
`npm run build:demo` in `frontend/` renews it, and `bash scripts/demo.sh stop` followed by
`bash scripts/demo.sh start` restarts its servers. `make test-e2e` needs a browser first: run
`npx playwright install --with-deps chromium` in `frontend/`.

## Documentation

| Document | For |
| --- | --- |
| [`CLAUDE.md`](CLAUDE.md) | Conventions for every change; start here |
| [`dev/ARCHITECTURE.md`](dev/ARCHITECTURE.md) | Configuration, errors and API of the gateway |
| [`frontend/UI_GUIDELINES.md`](frontend/UI_GUIDELINES.md) | Design system |
| [`CHANGELOG.md`](CHANGELOG.md) | What changed |

## Licence

[MIT](LICENSE). The fonts, icons and libraries in the app have licences of their own, listed in
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). The app itself shows their texts under
*Settings → About → Open-source licences*.
