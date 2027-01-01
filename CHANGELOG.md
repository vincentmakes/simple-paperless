# Changelog

All notable changes to Simple Paperless are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), the versions follow
[Semantic Versioning](https://semver.org/).

## [1.0.0] - 2027-01-01

### Changed

- The document list runs on a new version of its grid component, AG Grid 37.
- In the inbox list, the scroll bar below the documents is now one piece that goes on below *Remove from inbox*.

### Fixed

- Ctrl+End always goes to the end of the document list; it could stop on the way.
- After a click on the header of a group, the arrow keys collapse and expand it right after the page was loaded too.

## [0.17.0] - 2026-12-31

### Added

- The filter *Recently added*, below *Inbox*, shows the documents added in the last day, 7 days or 30 days.
- A saved view can open when the app starts: choose *Open at start* in its menu, and it does so on every device you sign in on.

## [0.16.0] - 2026-12-31

### Added

- The app is available in French, German, Italian, Spanish, Portuguese, Simplified Chinese and Korean beside English. It follows the language of your browser, and you can choose another in *Settings*.
- Whatever a language does not have yet is shown in English.

### Changed

- The bar for selected documents now shows icons without words up to a slightly wider window, so that it fits in every language.

## [0.15.0] - 2026-12-31

### Added

- With `SSO_PROVIDER_ID` set, the sign-in page has a second button that signs you in through the identity provider (OpenID Connect) of your Paperless-ngx.

### Changed

- *Remove from inbox* in the quick preview now goes on to the next document in the inbox, as it does on the document's page.

## [0.14.0] - 2026-12-30

### Added

- The preview of a PDF, in the quick preview and on the document's page, has buttons that rotate the document to the left or right, in Paperless-ngx too.
- With `RESCAN_TAG` set to a tag that your AI tool such as Paperless-AI reacts to, the quick preview and the document's page have a button *Analyse again* that gives the document this tag.

### Fixed

- The message about a new version no longer returns after every *Reload* when something in front of the server delivers changing copies of the app.

## [0.13.0] - 2026-12-30

### Added

- A saved view keeps its grouping and columns on every device you sign in on, once you save or update it there.

### Fixed

- With a saved view open, a click on a column header is no longer sometimes undone at once.
- *Remove from inbox* in a row no longer sometimes loses its message and *Undo* when the preview of that document has just been opened.

## [0.12.0] - 2026-12-29

### Added

- In a list filtered on the inbox, each row has a green button at its right edge that takes the document out of the inbox, with *Undo*.

### Fixed

- The numbers of documents beside the filters and in Manage no longer include old versions of documents, so that an empty inbox says 0.
- These numbers now follow an upload from any page of the app.
- When you come back to the app after a while, the documents, the saved views and these numbers show what was changed elsewhere.

## [0.11.1] - 2026-12-29

### Changed

- *Done* is now called *Remove from inbox*.
- *Remove from inbox* now opens the next document that is in the inbox, also from a list that is not filtered.

## [0.11.0] - 2026-12-29

### Added

- *Done* takes a document out of the inbox in one step: on its page it also opens the next document, and it is in the quick
  preview too. For selected documents the bar has *Out of inbox*.

### Changed

- On a phone, a selected document is marked with a round check on its thumbnail, which stays visible.

## [0.10.0] - 2026-12-29

### Added

- Pull down to refresh: the document list on a phone, and the lists in Manage on any touch screen.

## [0.9.0] - 2026-12-29

### Added

- A ready-built image for amd64 and arm64, `ghcr.io/vincentmakes/simple-paperless`. Compose now pulls it: update with
  `docker compose pull` and `docker compose up -d`. `docker compose up -d --build` still builds from the source.
- A template to install the app on Unraid.

## [0.8.0] - 2026-12-28

### Added

- `BIND_ADDRESS` in `.env` opens the port on one address of the host only, for example `127.0.0.1` behind a reverse
  proxy on the same host.

### Changed

- The image installs exactly the dependency versions that were tested. To update, get the new source, then run
  `docker compose build --pull` and `docker compose up -d`.

### Fixed

- Downloads and previews that a browser had stopped reading could block the app for everybody. The number of files
  open at once is now limited per user, and one that makes no progress for a minute is dropped.
- Signing out, or signing in as someone else, reaches the other open tabs of the browser.
- Renaming a folder of storage paths stops when you sign out, and no longer goes on as the user who signs in next.
- The names of collapsed storage path folders no longer stay in the browser after signing out. Folders you had
  collapsed are open once after this update.
- Sign-in attempts from one IPv6 network (/64) count together, so a new address no longer gets around the limit.

### Security

- Pages on other addresses, a sibling subdomain included, can no longer embed thumbnails or, when the app runs over
  https, keep a handle on its window.

## [0.7.0] - 2026-12-28

### Added

- A list of more than 10,000 documents no longer stops there: the rest loads while you scroll.

### Changed

- Such a long list is sorted by Paperless-ngx, so it cannot be sorted by tags, storage path or file name, and documents
  without a value stand where Paperless-ngx puts them.
- Grouped, a list of more than 10,000 documents still covers the first 10,000, and the notice now says so.
- `MAX_DOCUMENTS` is now the size up to which a list is loaded whole; nothing needs to be changed.

## [0.6.0] - 2026-12-28

### Added

- *Manage → Storage paths* shows storage paths as folders inside each other, like the document list and the filter.
- The dialog for a storage path has a field for its folder and shows the full name it is saved under. *New
  storage path here* on a row fills the folder in.
- Rename or move a whole folder of storage paths: every storage path in it is renamed, and if that stops halfway, the
  app says how many were.
- Before you delete a storage path that has others inside, the app names those that are kept.

### Changed

- Lines in *Manage* join each nested tag and storage path to the one it is inside.
- Renaming a storage path that has others inside renames those too, and says so before you save.

## [0.5.1] - 2026-12-28

### Fixed

- Behind a sign-on, the app no longer says that the server cannot be reached when that sign-on has expired: it
  offers to sign on again and returns to the same page.

## [0.5.0] - 2026-12-28

### Changed

- Needs Paperless-ngx 3.5 or later; an older server is refused at sign-in with a message.
- Tags with a parent stand right after it wherever a document's tags are shown.

### Added

- Nested tags: grouped by tags, the list shows each tag inside its parent, as it does with folders of storage paths. A
  document is under the deepest tags it has. *Show nested* turns this off.
- The tag filter and the pickers show tags inside their parents. While you search, a picker shows the way to each tag.
- Adding a tag shows its parents at once, and removing one takes the tags below it along. The app says so, and *Undo* in
  the quick preview takes all of it back.
- Manage shows tags inside their parents, lets you choose the parent of a tag, and says before you save or delete which
  documents and tags are affected.

## [0.4.3] - 2026-12-28

### Added

- *Settings → About* links to the open-source licences of everything the app is built from. The project itself
  is now under the MIT licence.

## [0.4.2] - 2026-12-28

### Changed

- The app has a new logo: a document with a leaf over its corner, in the same colours. The icon in the browser tab
  is a simpler form of it that stays clear when it is small.

## [0.4.1] - 2026-12-28

### Added

- The column with the type of the file can be made wider. As soon as there is room, the name of the type stands beside
  the icon.

### Changed

- Pointing at the eye in the document list shows the small picture of the document again, as pointing at the title does.
- The title column can be made narrower, down to 120 pixels.
- While storage paths are shown as folders, documents are moved in with their folder, on a phone too.

### Fixed

- The edge of a column stays where you let go of it, also when the title had room to spare.
- In the preview, "Previous" and "Next" go on from where the document was after an edit, also when the list was grouped
  differently in the meantime.
- A column that was made very wide is no longer back at its old width after a reload.

## [0.4.0] - 2026-12-28

### Added

- Edit a document in the preview beside the list: its title, tags, correspondent, document type, storage path and
  date. Each change is saved at once and can be undone. The arrow at the side folds these details away.

### Changed

- The icon for the type of the file has a column of its own in the document list, which you can move or hide.

## [0.3.0] - 2026-12-28

### Added

- Saved views: keep a search, filters and an order under a name, and open them again with one click, in the
  sidebar or in the filter sheet on a phone. They are stored in Paperless-ngx, so the views you have there are
  listed here too, and the other way round.
- A view that was changed says so, with *Update* and *Reset*. The browser remembers the grouping and the columns
  of each view.

### Changed

- The sidebar beside the document list has tabs: *Filters*, *Columns* and *Views*. The *Columns* button of the
  toolbar has moved there.
- Storage paths are shown as folders, in the grouped list and in the filter, unless you switch *Show as folders* off.
  In the list, documents without a storage path come after the folders.

### Fixed

- The headers of groups are where their group begins, also far down the list. After scrolling, they could lie
  over documents of another group, mostly on a phone.

## [0.2.0] - 2026-12-27

### Added

- Quick preview: the eye beside a title shows the document in a panel next to the list. The panel follows
  as you click other rows or use the arrow keys; Enter, a double click or *Open* opens the document.
- Storage paths: see and change the storage path of a document, set it when uploading or for many documents
  at once, filter and group by it, and show it as a column.
- Storage paths as folders: with *Show as folders*, "Finance/Taxes" is shown as Taxes in Finance, in the
  grouped list and in the filter.
- Create, edit and delete storage paths under *Manage*.

### Fixed

- Tags, correspondents and document types that were created elsewhere after you signed in get their names by
  themselves, and *Refresh* reloads these lists too, instead of showing "Unknown" until the page is reloaded.
- Changing or deleting many documents at once with Paperless-ngx 3.5 or later: the list now waits until the
  server has made the change, instead of showing the old values, and says so if it failed.

## [0.1.0] - 2026-12-27

### Added

- Sign in with your Paperless-ngx user name and password, a one-time code if your account needs one,
  or an API token.
- Document list for the whole archive, with columns you can sort, resize, move and hide.
- Group documents by tag, correspondent, document type, year or month. A document with several tags
  appears under each of them, and the header of the current group stays in view.
- Full-text search with results by relevance.
- Filters for inbox, tags (any, all or none of), correspondent, document type, and the dates created
  and added. They are part of the address, so a filtered list can be bookmarked.
- Change tags, correspondent or type of many documents at once, or move them to the trash.
- Preview of PDFs and images with zoom, and the text Paperless-ngx has read from a document.
- Edit title, correspondent, document type, tags, date and archive serial number.
- Download the archived or the original file, or open the document in Paperless-ngx.
- Upload by button, by dropping files anywhere, or with the camera of a phone, and follow each file
  until Paperless-ngx has filed it.
- Create, rename, colour and delete tags, correspondents and document types.
- A layout of its own for phones, with thumbnails, filter sheet, bottom navigation and selection by
  long press.
- Install the app on a phone or computer; it offers a reload when a new version is ready.
- Light and dark theme, following the device or chosen by you.
- Actions your Paperless-ngx account does not allow are not shown.
- Works without https on a trusted home network, with `SESSION_COOKIE_SECURE=false`. The sign-in page
  says so when a browser does not keep the session.
- Signing out also removes documents and thumbnails from the browser's cache (over https).
- Docker image that needs no database and runs read-only without root.
