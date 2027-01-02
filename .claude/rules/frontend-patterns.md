---
paths:
  - "frontend/src/**"
  - "frontend/vite.config.ts"
---

# Frontend patterns

> Loaded when you touch the web client. The grid has a file of its own,
> `.claude/rules/frontend-grids.md`; the design system is `frontend/UI_GUIDELINES.md`.

## Requests

- **Read with `useApiQuery(path, { select })`.** It aborts the previous request, keeps the last data
  while the next loads and gives `data`, `loading`, `error` and `refetch`. A `null` path means
  "not yet". After `refetch()`, no answer to an earlier request is taken, not even one that arrives before the new
  request is sent (`requests.test.ts`).
- **For everything it does not fit, use `useLatestRequest`** (started by an event) **or
  `useAbortableEffect`** (started by a dependency), both in
  `frontend/src/hooks/useLatestRequest.ts`. Pass on their `signal`, and ask `isCurrent()` after
  every `await` before you set state:

  ```ts
  useAbortableEffect(
    async ({ signal, isCurrent }) => {
      const page = await api.get<DocumentPage>(path, { signal });
      if (isCurrent()) setRows(page.results);
    },
    [path],
  );
  ```

  Aborting alone is not enough: an answer that has already arrived cannot be aborted.
- **An upload has two ways in `client.ts`**: in a browser the form is the body of the request; in the native app it is staged first and the request names
  it (see "Inside the native app"). Status, errors, the end of the session and aborting are one code path for both, `send()`. An
  app that does not take the body is a `network_error`, or the error that the app names (`client.test.ts`).
- **Do not abort a change.** An aborted `PATCH` may have been carried out. The client accepts a
  `signal` on every method; the only change that uses it is an upload the user cancels.
- An abort is not a failure. `isAbortError()` tells them apart, and `notify.apiError()` ignores it.

- **`api` sends `redirect: "manual"`.** The gateway redirects nothing that is fetched: its one redirect under `/api` is
  `/auth/sso/callback`, which the browser navigates to and `api` never asks for. But a sign-on in front of the app redirects once it has expired, to a login page on another origin. Followed, that fails in `fetch` exactly like a dead
  connection, and the user is told to check it. Held back, it is `sign_on_required`, as is an HTML
  page in place of JSON (`client.test.ts`). A 401 without the gateway's `detail.code` is not: a proxy that replaces the
  gateway's error bodies sends the same without any sign-on, and a visitor would be told to renew one that is not there
  instead of reaching the sign-in page. `XMLHttpRequest` cannot hold a redirect back, so
  an upload still ends as `network_error`.
- **`SignOnNotice` (`frontend/src/features/auth/`) reports it, and nothing else handles it.** It never navigates by
  itself: edits would be lost, and a proxy that is set up wrongly would cause a loop.
- **The client reports it once**, and again only after the gateway has answered in between. A task that is followed asks
  every few seconds; without this, "Not now" would not last (`client.test.ts`).

- **`api` sends `cache: "no-store"`.** The gateway's answers say so too, but a proxy may drop the header, and what
  a browser stored would come back as the state of the server (`client.test.ts`). Images and files are not fetched through
  `api` and have a short cache on purpose.

Enforced by `frontend/src/hooks/requests.test.ts` for the hooks. That a component uses them is a
convention.

## Providers

`frontend/src/App.tsx` nests them: theme mode, waiting for the language, error boundary, notifications, session,
router. Reference data and uploads are mounted inside, for signed-in users only.

- **Whatever uses `useTranslation()` waits until the language has loaded**, which for all but English takes a
  request. The `Suspense` around everything in `App.tsx` covers that, and its fallback uses no text: `LoadingState`
  would wait itself and leave the page blank (`App.test.tsx`).

- **`useAuth()`** loads `/bootstrap` once, StrictMode included, and offers `can(permission)`. Any
  answer with `not_authenticated` ends the session centrally; a component never handles it.
  `login()` asks for `/bootstrap` before anyone counts as signed in: a browser drops a `Secure` cookie
  on plain http silently, and only this shows it. It then rejects with `SessionNotKeptError`, which the
  sign-in page explains (`AuthProvider.test.tsx`, `frontend/e2e/plain-http.spec.ts`).
- **A sign-in or sign-out reaches the other tabs** through `frontend/src/lib/sessionChannel.ts`. They share the cookie, and
  would go on showing the documents of someone who has left. A message holds an id or the reason of a sign-out, and only what happened in
  this tab is announced, never what it was told: tabs would answer each other for ever. After an expired session every tab says so and
  keeps the way back; after a sign-out on purpose none does. When another user has signed in
  elsewhere, `AuthProvider` goes through the signed-out state, as after a sign-out here: that takes down everything
  below `RequireAuth`, and the address with its search. State that knows a user's data belongs below it, not into a module
  (`AuthProvider.test.tsx`, `RequireAuth.test.tsx`, `sessionChannel.test.ts`, "signs out the other tabs too" in
  `frontend/e2e/session.spec.ts`).
- **A sign-in that came by navigation is announced with `announceSignIn()`**, because `login()` was never called. Only the sign-in
  page does it, only when it was opened with `?sso=done`, and only for the session it arrived with: a session that comes later
  is one `login()` announces or another tab has told of ("tells the other tabs once" and "does not pass on a session it was
  told of" in `LoginPage.test.tsx`, `AuthProvider.test.tsx`).
- **Work of several requests that goes on when its page is left stops with the session it was started in**, or the rest is
  sent as the next user. `sessionSignal` of `useAuth()` is aborted at that moment, before the page goes. Take it when the work
  starts and ask `aborted` before each request, each message and each app event; do not hand it to a change, which may
  have been carried out (`AuthProvider.test.tsx`, `storagePathRename.test.tsx`).
- **`useReferenceData()`** holds all tags, correspondents, document types and storage paths, loaded
  at sign-in and again by events and by the list's Refresh. Documents carry ids only: resolve them with
  `useReferenceName()`, which also has a text for an id it does not know. Never fetch these lists
  in a component. It skips lists the user may not view.
- **`document_count` of these lists is not what the server's lists say.** Those numbers include old versions of documents,
  so the provider writes the ones of `/documents/counts` over them, here and nowhere else. The server names
  every item, so one that is not named is newer than the counts, and keeps the number of its list until the next ones. If the
  counts cannot be loaded or have another shape, the last known ones stay, or else the server's own, and nobody is told
  (`ReferenceDataProvider.test.tsx`).
- **The first lists wait for the first counts, for 2 s at most** (`MAX_WAIT_FOR_COUNTS_MS`, from when the lists are there), or an
  empty inbox would say 5 for a moment at every start. Until then nothing is handed out and all is `loading`, as during any
  first load. Later loads never wait, nor does a user without `view_document` ("on the first load" in
  `ReferenceDataProvider.test.tsx`).
- **What has not changed stays the same object**: counts that say the same change no array, no `byId` and no tag tree, and a
  reload of one list leaves the others alone (`documentCounts.ts`, `ReferenceDataProvider.test.tsx`). The counts are loaded
  after every edit, and a new array makes the trees, the groups and all that shows a name again.
- **Who loads the counts again, and when.** Each of these is one place; do not call `refresh()` for the counts in a page.
  - `documentsChanged`: the provider, which is mounted on every page, 300 ms after the last event of a burst, and the
    counts alone.
  - `referenceDataChanged` and `refresh()`: with the list or lists.
  - An id that is looked for: after its list, and only if that has an item now that the counts do not name. For one that
    stays hidden, as storage paths often do, the server would go through all documents for nothing.
  - Other filters in the document list: `refreshIfStale()`, which does nothing for half a minute after the last full load.
  - **On return to the app: `useOnReturn`**, at most every 30 s. `DocumentsPage` does what its Refresh button does, also
    below an open document. On every other page `AppLayout` calls `refresh()`. It has no listener under `/documents`, so
    nothing is loaded twice (`useOnReturn.test.ts`, `AppLayout.test.tsx`, `DocumentsPage.test.tsx`). A return emits no
    `documentsChanged`: nobody knows of a change, and an open form is not to be touched. The document page reads its document
    again itself, and only without unsaved changes (see "Forms").
    **It is quiet**: nobody asked for it, and a phone that wakes up may not have its network yet. The documents are loaded with
    `refresh({ quiet: true })`, after whose failure rows, texts and errors are what they were before it (`useDocuments.test.ts`,
    `DocumentsPage.test.tsx`, `savedViews.test.tsx`, `AppLayout.test.tsx`). Without a connection, nothing is asked for.
- **An id that no list knows may be newer than the list**: the app stays open for days. Whoever loads
  documents passes them to `useLookUpDocuments()` (other ids: `useLookUp()`), and the provider loads the
  list again, once per id, so that a hidden one causes no loop. Until then `statusOf()` is `pending`, and the name
  reads "Loading…" or stays empty in a cell. A list that failed to load is `failed`: nothing is called hidden then
  (`ReferenceDataProvider.test.tsx`).
- **`AppStartContext` (`frontend/src/hooks/appStart.ts`) says whether the app is still starting**, for the view that opens then.
  The documents page goes when another page is opened, so it cannot know; in a module, the next user would have no start. `AppLayout`
  holds it, and its file imports nothing from the documents, because the layout is in the first bundle (`AppLayout.test.tsx`,
  "opens for the next user" in `DocumentsPage.defaultView.test.tsx`).
- **A new app-wide provider needs a reason**: state that several distant parts share. Otherwise use
  props or a hook.

## App events

`frontend/src/lib/appEvents.ts` has three events, `documentsChanged`, `referenceDataChanged` and
`savedViewsChanged`.

- **Whoever changes data emits, whoever shows it subscribes** with `useAppEvent`. The two do not
  know each other. That is how an upload that finishes reaches the list, wherever it was started.
- Pass the ids you know. The list then updates those rows and stays where it is; without ids it
  reloads.
- After a deletion pass `deleted: true` with the ids, so that nobody asks the server for documents
  that are gone. The type allows `deleted` only together with ids.
- `savedViewsChanged` carries the view that was saved, or the id that was deleted. `useSavedViews` shows that at once and
  loads the list again: a new view is open before the list has it. A change is given up only for a list that was
  requested after it (`useSavedViews.test.tsx`).
- Emit after the server has confirmed, not before.

## Changes to many documents

Every bulk edit goes through `useBulkEdit`. It answers with a `task_id`.

- **A `task_id` means "not done yet"**: Paperless-ngx 3.5 and later queues the change, and a list that is
  refreshed at once shows the old values for good. `followTask` (`frontend/src/lib/followTask.ts`) waits for
  the end; the upload queue uses the same function. `null` means that the change is made.
- **The wait has an end** (60 s), and the user may lack the permission to read tasks. The list is refreshed
  anyway then, and the message says that the change is not confirmed. Never report a success nobody saw.
- Emit `deleted: true` only for deletions that are confirmed. A document that is still there would vanish from
  the list.
- It goes on when the page is left, and stops with `sessionSignal`: neither the rest nor a message reaches the next user.
- **"Out of inbox" in the bulk bar has no dialog**, so the list stays in use while the task runs. The bar disables its actions
  meanwhile and shows which one is running (`name` and `running` of `useBulkEdit`), and `onFinished` takes only the documents of
  that change out of the selection (`DocumentsPage.bulk.test.tsx`).
- **It sends only the selected documents that are in the inbox**, by the rows of the list. Sent with the others, the message
  would count documents that never were in it, and the server would touch them for nothing. The others stay selected
  (`DocumentsPage.bulk.test.tsx`).
- **The bar's widths depend on whether that action is there** (`bulk/barWidths.ts`). They are measured with its texts, so a
  longer label or another action needs new ones. There is one pair of numbers for all languages, set by the longest of them (the comment
  there names it): sized for English, the bar with words would not fit in some windows in French, Spanish, Italian or Portuguese.
  Before raising them for one long label, look for a shorter word.

### Rotating one document

`useRotate` (`frontend/src/features/documents/`) turns a PDF. There is one, in `RotateProvider`, which `AppLayout` mounts.

- **A turn outlives the page it was started on, but not the session**: it can take minutes, and someone who comes back from
  Manage would otherwise start a second one. So the provider is in the layout of all pages, below `RequireAuth`, and the waiting,
  the message and the event go on there. It stops with `sessionSignal`. A reload of the browser does forget it: Paperless-ngx turns the
  document all the same, but the buttons are free before it has, and nothing says when it is done.
- **The end of the task is not the end**: it only queues the task that stores the file, whose id is not known. After it the document
  is read until `file_version` differs from the one read just before the request. The row's own may be old, and an earlier turn would
  be taken for this one. Paperless-ngx reads the text of all pages again, so the wait is ten minutes, with a look every 2 s at first
  and every 10 s later. After that the message says that the turned page shows after a refresh, once it is stored.
- **Who may turn what is asked with `useRotation`**, and nowhere else: PDFs alone, and only for the owner, for anyone who may change
  it if it has no owner, or for a superuser. Other changes are not that strict. Where Paperless-ngx would do nothing, there is no button.
- A press while the same document is being turned is ignored. The buttons stay focusable, or the focus would be lost. Both are
  `aria-disabled` meanwhile, and the one for the direction in `pending` is `aria-busy` with a spinner.
- **Pages hear of the turned file through `documentsChanged`**, as of any other change; see "Forms" for the one with a form.

Enforced by `useRotate.test.tsx`, and in a browser by `frontend/e2e/documents.spec.ts`. The rest is enforced by `useBulkEdit.test.tsx` and `barWidths.test.ts` in `frontend/src/features/documents/bulk/`, and `frontend/src/lib/followTask.test.ts`.

## Folders of storage paths

Paperless-ngx has no folders: they are read from the "/" in the names of storage paths.

- **How a name becomes folders, and back, is known to `frontend/src/lib/storagePathTree.ts` alone**: `splitName`,
  `splitFolder`, `joinName`, `renamedInside`. Do not split or join a name at "/" anywhere else
  (`storagePathTree.test.ts`).
- **A name that was not touched is sent as it is.** "Finance / Bank" is a valid name, and taking it apart and putting it
  together again would rename it when only the template was edited (`ManagePage.test.tsx`).
- **Renaming a folder is one request per storage path, one after the other** (`storagePathRename.ts`), and not atomic.
  Everything that can be known is refused before the first request: a name that is empty, too long or taken. At the
  first failure it stops, loads the list again and says how many were renamed, where it stopped and why. Never go on
  after a failure, never report more than was confirmed, and do not say that the one it stopped at was not renamed: if
  only the answer was lost, it was (`ManagePage.test.tsx`). It goes on when the page is left, and stops without a word
  when the session ends (`storagePathRename.test.tsx`).
- `renamedInside` begins with the storage paths further out. In another order, one can be given a name that the next one
  still has (`storagePathTree.test.ts`).
- **The rows of a tree in Manage come from `referenceRows.ts`**, with the lines beside them: which line goes on depends
  on the siblings that are left after the search and the sort (`referenceRows.test.ts`). `TreeLines` draws them; its row
  needs `treeRow`, or the lines have a gap at each divider (`frontend/e2e/storage-paths.spec.ts`).

## Preferences

`usePrefs(key, defaults, validate)` stores an object under `simplepaperless.<key>`. The validator
gets whatever is stored, perhaps by an older version, and returns only what is still valid; the rest
falls back to the defaults (`usePrefs.test.ts`). Define the validator outside the component. Nothing
from a document or about a session belongs in there. That goes for names of tags, folders and the like too: what is stored
of collapsed groups are ids, dates and fixed words (`groupKeys.ts` in `frontend/src/features/documents/`), and `validatePrefs`
drops anything else ("stores no part of a folder's name" in `DocumentsPage.test.tsx`, `prefs.test.ts`). Preferences are shared by everyone who signs in with this
browser. What refers to objects that not every user sees has the user's id in its key, like
`documentViews.<user id>`: otherwise the clean-up for one user removes entries of another (`savedViews.test.tsx`).

## Pickers

- **`EntityPicker` for a correspondent or document type, `TagPicker` for tags**, and `TagAdder` to add one tag at a time
  from a popover, `TagParentPicker` for the parent of a tag, and `FolderField` (Manage) for the folder of a storage
  path. Do not build an `Autocomplete` by hand.
- Both can create what was typed if the user may add it. The new entry is saved at once, before the
  form around it is.
- **Both keep an id they do not know.** The list may be out of date or partly invisible to this
  user, and dropping the id would remove it from the document on save.
- **A storage path id that is not in the list is common**: Paperless-ngx names it on a document although the
  user may not see it. Once it has been looked for, it reads "Not visible to you" (`useReferenceName`), never "None" and never the number,
  and a form that was not touched does not send it (`pickers.test.tsx`, `DocumentDetailPage.test.tsx`).
- **Which tags come and go together is known to `frontend/src/lib/tagTree.ts` alone.** Paperless-ngx adds the tags above
  a tag that is added and removes those below one that is removed. The user is to see that before it is saved, so every
  list of tags that is sent goes through `change`, `withAbove` or `withBelow`: in `TagPicker` (document form, upload, bulk
  dialog) and `useQuickEdit`. In the bulk dialog, `purpose="remove"` turns the rule round.
- **What the inbox tags are is asked with `useInboxTagIds()`** (`frontend/src/hooks/useTagTree.ts`), and whether a document
  is in the inbox with `isInInbox()`. The hook gives none to a user who may not see tags, so nothing about the inbox is
  offered then.
- **"Remove from inbox" and "Out of inbox" never send a list of tags without the inbox tag.** One document gets `remove_inbox_tags: true`, many get
  `modify_tags` with the inbox tags alone. The server takes those below them off as well, from what the document has at
  that moment. It keeps an inbox tag that the same request adds, so read in the answer what has gone
  (`goneWithInbox`, `useDoneText`), and never say that a document left the inbox which is still there.
- **Say what came along**: below the field in a picker, in the message after a quick edit. Undo puts back exactly what
  the change did, and leaves what was there before (`useQuickEdit.test.tsx`).
- **Tags stand in the order of `sort` of that tree wherever chips are in a row**: a parent before those below it, inbox
  tags first, then by name. Without nested tags that is inbox first, then by name.
- The picker cannot create a storage path, since a name is not enough for one. That is done in Manage.

## Dialogs

- **`ResponsiveDialog`** for anything with content: full screen below 600 px, Enter submits, and
  `busy` blocks closing and a second submit. **`ConfirmDialog`** for a question.
- A destructive `ConfirmDialog` puts the focus on Cancel, so that Enter pressed too early does no
  harm.
- A dialog that opens by itself takes `focusButton={false}`: whoever is typing would answer it with the next key.
- On a phone, the first field does not get the focus: the keyboard would cover the dialog before
  it was read. `ResponsiveDialog` passes `autoFocus` to its children for this.
- The title and the button name the action: "Delete 3 documents?" and "Delete", not "Are you sure?"
  and "Yes".

Enforced by `frontend/src/components/dialogs.test.tsx`.

## Notifications

`useNotify()` gives `success`, `error`, `info` and `apiError`. Messages come one at a time, a repeat
of a waiting one is dropped, and they stay for 4 seconds, or 8 for errors and messages with an
action. A `persistent` one stays until it is answered, and lets others pass.

- A `key` lets a message replace the one before it, and `dismiss(key)` takes it away when its action is out of date.
- Messages are shown above the session. `AppLayout` calls `clear()` when it goes, so that none that is on screen outlives a
  sign-out (`AuthProvider.test.tsx`). What finishes later must not add one: ask `sessionSignal` first.
- Escape closes the message too. A field that uses Escape for itself prevents the default (`PreviewTitle.tsx`).
- `notify.apiError(err)` for a failed *action*. A failed *load* is shown in place, with
  `ErrorState` and a retry button.
- **Every dialog renders a `NotifyHost`**; `ResponsiveDialog` and `ConfirmDialog` do. An open dialog
  hides the rest of the page from the keyboard and from screen readers, so a message has to appear
  inside it (`NotifyProvider.test.tsx`).
- **A bar at the lower edge of the page takes `ref={messagesAbove}`** (`frontend/src/hooks/messagesAbove.ts`), or messages lie on
  top of it. It sets a CSS property on the root while the bar is mounted, which `NotifyProvider` reads for messages on the
  page; those in a dialog ignore it. Only one bar may hold it at a time, so a bar that is hidden gives it up: the bulk bar
  under an open document does (`NotifyProvider.test.tsx`, `DocumentsPage.bulk.test.tsx`, `e2e/documents.spec.ts`).
- A change the user started is confirmed with one short `success` message ("Changes saved"). Loading,
  filtering and changes to preferences are not.

## Forms

- Field errors of the server come in `ApiError.fields` and are shown at the field.
  `frontend/src/lib/apiErrorMessage.ts` makes the sentence for the rest.
- After a failure, the form keeps what was typed.
- On the full page, document details are saved with an explicit Save, which appears once something has changed, and
  only the changed fields are sent. Leaving with unsaved changes asks first (`useUnsavedGuard`).
- **"Remove from inbox" is offered only without unsaved changes**, while the stored document is in the inbox. It sends `remove_inbox_tags`
  alone (`finish` of `useDocumentForm`). With changes there is Save, and the button comes back after it: two filled buttons
  that both finish an edit, side by side, were confused, while Save and then "Remove from inbox" are two clear steps (`DocumentDetailPage.test.tsx`).
- **It goes on only from a document that has left the inbox.** If the answer says that it is still there, for example because
  a workflow has put a tag back, it stays open with the message, since the cause is on that page
  (`DocumentDetailPage.test.tsx`).
- **The page follows changes that were made elsewhere, but never under unsaved changes.** On a `documentsChanged` for its document that it
  did not send itself, `useDocumentForm` reads the document again, without a word if that fails. A form without changes shows the
  answer. One with changes takes only `file_version` from it, so that a turned file shows, and the rest after Save or Discard. The
  answer to a save is newer than a read that is still on its way, which is dropped. On return to the app it does the same, unless
  something is unsaved: an AI tool that has taken its tag off tells nobody (`DocumentDetailPage.test.tsx`).
- **"Analyse again" is offered under the same rule as "Remove from inbox"**, and leaves the document open. A PATCH of the tags carries the
  whole list and the page may be hours old, so `analyseAgain` reads the document first and sends its tags and the one of
  `RESCAN_TAG`, through the tag tree. If it cannot be read, nothing is sent. Which tag that is, is asked with `useRescanTagId()` (`frontend/src/hooks/useTagTree.ts`); with `null`
  nothing of it is on screen. Nobody waits for the AI tool: the app cannot know when it is done (`DocumentDetailPage.test.tsx`).
- Whoever has left the document while the request was on its way is not taken to the next one.

## Quick edits in the preview

`useQuickEdit` (`frontend/src/features/documents/preview/`) saves each change in the preview panel as it is made.

- **A change is built on the document as the server has it, never on the list row.** The list is loaded once and may be
  hours old, and a PATCH of the tags carries the whole list: built on the row, it would remove a tag that a colleague or a
  workflow has added since, without a word. The row is only what is shown until the answer is there.
  - `GET /documents/{id}` is sent when the panel has settled on a document (`SETTLE_DELAY_MS`), when the full page above
    it is closed, after a `documentsChanged` from elsewhere, when a reload of the list brings something else, and before a
    change if the last answer is older than `KNOWN_FOR_MS`: the panel can stay open for hours. After a PATCH,
    its answer is the stored state.
  - A change made before the answer waits for it, also when the panel moves on. If the document cannot be read, the change
    is given up with a message that names the document, and the next one tries again. It is not sent on the strength of the row.
    A read that fails while nothing waits for it is not reported. After a 404 the document counts as deleted.
  - **These reads are in the queue of the document (`work()`), not in a request hook.** A hook would abort the one a change
    is waiting for as soon as the panel moves on, and could overlap with a PATCH. One request at a time per document gives
    the order that `isCurrent()` gives elsewhere.
  - News that the list does not have goes to it with a `documentsChanged` of the panel's own. **Not while the list is still
    asking for a change that was announced with the document's id** (`isCatchingUp`, 10 s at most): told again, it would look like one more change.
    The row's "Remove from inbox" would lose its message and Undo, and the panel would stay open on a document that has left the list.
  - What someone changes between the last read and the PATCH is lost all the same, as in the web interface of
    Paperless-ngx. Its API has no conditional write; do not try to close this.
- **One field per request, one request after the other for a document.** Each is built from the last confirmed state
  when its turn comes, not from what was on screen: a PATCH of the tags carries the whole list, so two at a time would
  lose one of them. A tag is therefore added to or removed from the list; never pass a list of tags in.
- **Never send the document from here, and never use the Save bar of the full page here.** A storage path the user cannot
  see would go along, and a change by someone else would be overwritten.
- What the panel shows is the stored state with the waiting changes on top. A late answer replaces the
  stored state only, so it cannot overwrite a newer value.
- **The hook lives in `PreviewPanel`, not in its content**, and its functions are bound to the document they were made for.
  Requests finish after the panel has moved on; their messages and errors do not appear at the other document. Only a
  failure is reported, with the title of its document. The same goes for a panel that is closed or behind the full page:
  the hook is told `open` and `covered`, since the panel keeps its last document while it slides out.
- **After an edit, Previous and Next go on from where the document was**, whether the edit moved its row or took it out of
  the list. `DocumentsPage` notes the order of the list in which it was changed (`movedIn`), and `useRowNeighbours` keeps the
  neighbours from before until another row is shown or the list is ordered, grouped or filtered differently.
- A field that was opened and left as it was saves nothing: its text may be older than what the server has by now
  (`PreviewTitle.tsx`).
- Only the latest change offers Undo. The message has a `key`, so that the next one replaces it.
- **"Remove from inbox" (`finish`) goes through the same queue, with `patch` in place of the changed fields**: the flag alone. What it says
  and what Undo puts back come from the answer, not from what was expected: inbox tags and those below them that are gone.
  A tag that someone else has removed meanwhile is not put back.
- **Once the document is out of the inbox, the panel goes on to the next one**, by the rule of the document page (see "Documents and the list
  below"). Not at the press: after a failure, or when a workflow keeps the document in the inbox, the user has to see it.
  - `DocumentsPage` notes the place at the press (`onLeavingInbox`) and shows the row at the answer (`onLeftInbox`). The row that was
    named may be gone by then, so the rule is asked again from the same place.
  - **Only if the user is still there**: the panel is open, not covered, on that document, and nothing else was changed in it since.
    When there is no other document, it stays, and so does Undo.
  - **The message goes along, unlike any other** (`leftBehind` in `useQuickEdit.ts`). Its Undo would be gone before anybody has seen it. Undo says
    "Change undone" at the other document and does not lead back. The next edit in the panel takes the offer away as always.
  - The documents the panel has been through are passed over until their rows say that they are out (`through` in `DocumentsPage`): the
    list hears of it a moment later. A row, Previous, Next or closing the panel ends the run.
  - **The button is not disabled meanwhile and not taken away**, only `aria-disabled`, and it is the same element at the next document: the focus stays on it.
    A held Enter does nothing, or it would empty the inbox. Neither does a click of a double click whose click before was for another document:
    nobody has looked at the one that is there now. The click after it counts, so that whoever clicks fast is not ignored for good.
    When the button goes, the focus it had moves to Next, or to Open without a next one.
- **"Analyse again" adds one tag through the same queue**, as "Add tag" does, with words of its own. Undo takes away what it added and
  nothing else, and sends nothing if the AI tool has removed the tag by then. The focus goes to "Waiting for analysis" and not to a
  button, where one more Enter would leave the document (`PreviewPanel.test.tsx`).
- The queue stops with `sessionSignal`: what is still waiting would be sent as the next user.
- `EntityPicker` gets `emptyIsNone={false}` where a change is saved at once: emptying the text is the start of typing
  another name. The date is saved when it is picked, or when typing ends.
- Rules and texts for the fields are those of the full page: `documentForm.ts` and `problemText.ts` in
  `frontend/src/features/document-detail/`.

Enforced by `useQuickEdit.test.tsx`, `PreviewPanel.test.tsx`, `DocumentsPage.previewEdits.test.tsx`, `useRowNeighbours.test.tsx` and `frontend/e2e/documents.spec.ts`.

## Remove from inbox in the list

`useRemoveFromInbox` (`frontend/src/features/documents/`) is behind the button in each row of an inbox list. It is not `useQuickEdit`,
whose queue belongs to the one document in the preview. The cells reach it through `RowActionsContext`.

- **It reads the document, then sends the flag alone.** The row may be hours old, and message and Undo are about what this request
  took away: from the document just read to the answer. If it has left the inbox elsewhere, nothing is sent and the list is told.
- **Undo is built on the answer**: its tags and exactly those that went. It is offered for a few seconds, and is taken back when a
  `documentsChanged` for that document comes from anywhere else, such as an edit in the preview: it would undo that as well.
  Elsewhere is every event that the hook did not send itself. The event does not say what changed, so whoever only reads the
  document must not announce this very change again: see `isCatchingUp` in "Quick edits in the preview".
- **Message and Undo are for the document that was clicked last, not for the answer that comes last** (`clicks`). An earlier one still
  tells the list, and says if it failed or is still in the inbox. A click that came to nothing does not count.
- One change at a time per document (`pending`); several documents may be on their way at once. A second press on the same button is
  ignored meanwhile, but **Undo never is: it waits for its turn**. Between the answer and the refresh of the list the button can be pressed again.
- A failure names the document (`useNotSaved`, shared with the preview), and after a 404 it counts as deleted.
- `sessionSignal` is asked before each request, message and event.

Enforced by `useRemoveFromInbox.test.tsx`, and with an open preview by `DocumentsPage.inboxColumn.test.tsx`.

## Documents and the list below

`frontend/src/features/documents/DocumentsLayout.tsx` keeps the list mounted while a document is
open. The document is an overlay, a child route of the list.

- The list is hidden with `visibility: hidden` and `inert`, not with `display: none` or by
  unmounting. It keeps its layout, scroll position, loaded rows and selection.
- Navigate with `useDocumentNavigation`, which keeps the query string, and with it the filters.
- Closing returns the focus to the row, or to the list itself if the row is gone. **After "Remove from inbox" the row goes a moment after
  the document**, once the list has asked the server, and the browser would drop the focus on the page with it. So
  `DocumentsLayout` watches until the focus has moved on (`DocumentsLayout.test.tsx`). Escape closes, except from a field or an open dialog.
- **`NextDocumentContext` tells the open document which one of the inbox comes after it.** `DocumentsLayout` provides it,
  `DocumentsPage` fills it with `useNextDocument`, and `DocumentView` asks `nextAfter(id)` for "Remove from inbox". **The preview goes by the same rule**, through `noteLeaving`
  and `rowAfter` of the same hook: they answer with the row, as a document can be in several groups, and leave the places of the open document alone. The context has a file of its own
  without imports from the grid, which must not come along with a document's page.
  - **The next one is always in the inbox, and one the user may change** (`user_can_change`), both by its row: the next below in
    the list, else the first from the top of the list, else `null`, which means the list. Whoever works through the
    inbox from a list that is not filtered would otherwise get documents that need nothing, and whoever started in the
    middle would miss those above. A document that is read-only has no button, so the run would end on it instead of at the
    list ("passes over what the user may not change").
  - **Ask before the request.** Afterwards the row may have left the list. At that moment the open document still has its
    inbox tag, and so may those it was reached through, until the list has heard of them: none of these is the answer
    (`through` in `useNextDocument.ts`).
  - **The places are forgotten when the document closes.** The browser's Forward opens it again without a row, and with its old
    place it would pass over a document that has come back to the inbox since. `noteOpened` runs before the document opens,
    and the next document replaces the open one without closing, so neither place is lost ("forgets where a run has been").
  - It starts from the very row the document was opened from (`noteOpened`), since a document can be in several groups. After
    a change to the document it goes on from where that row was, like the preview: with the row that was next, or from there if that
    one has left the inbox. A document that was not opened from a row, but by its address, after an upload or by the
    browser's Forward, is followed by the first of the list that is in the inbox and may be changed.
  - The rows are those the grid has loaded and shows; those of a closed group are passed over. The server is not asked for
    more: it would name a document that the list does not hold, in an order nobody chose. Their tags may be
    older than the server's, and a document that has left the inbox elsewhere may open.
- When one document replaces another, the focus goes to the overlay if its button is gone.
- **Escape goes through `useEscapeKey`** (`frontend/src/hooks/`) for every surface that is not a dialog. It has the
  exceptions and prevents the default, so that one key press closes one thing (`useEscapeKey.test.tsx`).

Enforced by `DocumentsLayout.test.tsx` and `useNextDocument.test.tsx` in `frontend/src/features/documents/`, and by
`frontend/e2e/documents.spec.ts`.

## Pull to refresh

`frontend/src/components/PullToRefresh.tsx`, for touch screens. The theme sets `overscroll-behavior-y: none`, which takes
the browser's own gesture away, and that one would reload the whole app and drop unsaved edits; an installed app has
no reload button at all.

- **It goes into the element that is pulled**, which is positioned and does not scroll itself. It listens there, and
  draws its mark at the top edge. On Manage that is a box around `PageBody`: inside the page, the mark would scroll away.
- **Only what scrolls, or lies in it, belongs into that element.** A pull begins where nothing between the finger and
  the element is scrolled down, so a bar beside the list would refresh wherever the list is. On the documents page the
  element is the list's surface for this reason, without the toolbar and the bulk bar.
- **The first 8 px decide nothing**, since no finger comes down still. Then a touch is a pull if it went down more than
  sideways, and a scroll otherwise, until it is lifted. Until then a movement that leans down is held back all the
  same: a scroll that has started cannot be stopped.
- **The listeners are native and `touchmove` is not passive.** React's cannot prevent the scroll, and without that the list
  is dragged along and bounces on iOS. A movement the browser does not let it prevent ends the pull: it scrolls already.
- **A touch reports to the element it began on**, also after that is gone, as a placeholder is when the rows arrive. The
  component listens there as well, or the mark would stay on screen with no end to the pull.
- `onRefresh` starts the same work as the page's Refresh and reports its own failures: the mark only ends. The document
  list has its notice for that; Manage keeps its list, so `refresh()` of the reference data resolves with the failure
  and the page passes it to `notify.apiError()`. The mark stays for a promise `onRefresh` returns, while `refreshing`
  is true, and for half a second at least. No second refresh starts meanwhile.
- **It is never the only way to refresh**: a gesture is nothing a keyboard or a screen reader can do.
- A page with gestures of its own under the finger (the file preview with its pinch and pan) gets none.

Enforced by `PullToRefresh.test.tsx`, "on a phone" in `DocumentsPage.test.tsx`, `ManagePage.test.tsx` and, over the real
grid, `frontend/e2e/pull-to-refresh.spec.ts`. Tests pull with `pullDown` from `frontend/src/test/touch.ts`.

## Upload queue

`frontend/src/features/upload/uploadQueue.ts` is a plain class outside React, read with
`useSyncExternalStore`. Uploads continue while the user moves through the app.

- Start one with `useUpload().openUpload(files?)`, from anywhere.
- One file at a time. Then the task is polled, from every second up to every 5 seconds.
- **Never send a file again by itself.** After 15 minutes without a result the state is `delayed`:
  Paperless-ngx may still be working, and a second copy is worse than a late one.
- **In the native app the `progress` of an upload is `null`, not known**, and progress events are ignored. The app
  takes the file at once and then sends it to the server itself, so the page would show 0 % or 100 % all the while.
- A finished file emits `documentsChanged` with its id.

Enforced by `frontend/src/features/upload/UploadProvider.test.tsx`.

## Preview

`frontend/src/components/filePreview/` shows PDFs and images. Import it lazily.

- **`pdfjs.ts` is the only file that loads pdf.js**, with a dynamic import. It uses the legacy
  build, for browsers a few years old.
- **The CSP allows no WebAssembly and no other origin.** pdf.js therefore runs with
  `useWasm: false`, and its character maps, standard fonts and plain JavaScript image decoders are
  served by the app from `assets/pdfjs/<version>/`. The `pdfjsAssets` plugin in
  `frontend/vite.config.ts` puts them there. The version is in the path because files under
  `assets/` are cached for a year.
- **After a pdf.js upgrade**, open a PDF without embedded fonts, one with Asian text and one with a
  JPEG 2000 or JBIG2 scan. A missing file fails only there. Check that the plugin's file pattern
  still matches the `wasm` folder of the package.
- `assetsInlineLimit` is 0, so that no asset becomes a `data:` address.
- The file is loaded in ranges of 256 KB as pages come into view. Pages far from the view are
  freed; phones run out of canvas memory quickly.
- Pages are drawn to a canvas only. There is no text layer; the extracted text is in the Text tab.
- **Addresses of a document's files come from `documentFileUrl()`** (`frontend/src/lib/`), which puts `file_version` into them. An address
  made by hand shows the old page for up to a day after the document was turned (`documentFileUrl.test.ts`).
- **The folder knows nothing of documents.** What turns the file comes in as `rotation`; the turned file is another `url`, and
  so a new preview with a new toolbar. The focus of the button that was pressed goes along, but not to a toolbar
  that comes later for another reason, after a turn that was refused (`FilePreview.test.tsx`).
- TIFF has no preview, since most browsers cannot show it. It is offered as a download.

## Installable app

`vite-plugin-pwa` in `frontend/vite.config.ts` makes the manifest and the service worker. It exists in
production builds only; tests use `frontend/src/test/pwaRegister.ts` in its place.

- **The service worker stores the app shell and nothing else.** Documents are private, and what it
  stores outlives signing out. Never add `runtimeCaching`, and keep `/api/` on
  `navigateFallbackDenylist`, although the allowlist below leaves it out already. Offline, the app opens and says that the server cannot be reached.
- **It answers the pages of the app and no other address**: `APP_ADDRESSES` in `frontend/src/pwa/appAddresses.ts` is
  the `navigateFallbackAllowlist`. A new page goes on it (`appAddresses.test.ts` compares it with the routes). It is not a
  denylist because a sign-on in front of the app comes back through addresses of its own on this host, such as
  `/oauth2/callback`, and nobody can list them all. Answered with the app, it could never renew itself.
- **`/sign-on` stays off that list.** A reload is answered from the store, so the sign-on never sees one. "Sign on again"
  goes to `/sign-on?to=…` for this reason (`frontend/e2e/sign-on.spec.ts`). Offline, an address that is not on the list
  gives the browser's own error page.
- pdf.js is left out of the shell for its size, by file name (`globIgnores`). Renaming its chunks
  puts it back in.
- **It is registered from the bundle**, since the CSP forbids inline scripts.
- **A new version waits for the user.** `frontend/src/pwa/UpdateNotice.tsx` offers a reload and never
  reloads by itself: someone may be in the middle of an edit. It looks for a version when the app is
  shown again, at most once an hour.
- **After a Reload, the server decides whether there is more to offer.** The browser announces a version whenever `sw.js`
  differs from the one it has. If a cache or proxy in front delivers changing copies of it, that is after every
  reload, for ever. Pressing Reload therefore stores the running version (`usePrefs`, key `update`). When the version that is running
  now is the stored one, `/health` is asked, and nothing is offered while the server runs the same. A request that fails, or an
  answer without a version, offers as before. The waiting worker is never activated silently: it may be the old copy.
  The price is that a rebuild with an unchanged `VERSION` is not announced in that browser after a Reload; it takes over when all
  tabs are closed.
- `frontend/src/pwa/install.ts` keeps the browser's install offer for the button in Settings. iOS has no
  such offer, so Settings explains the two steps there. Where neither applies, the section is absent.
- The app icons, `docs/logo.svg` and `docs/logo-dark.svg` are made by `npm run gen:app-icons`. `frontend/src/components/LogoMark.test.tsx`
  fails when the shapes in `logo.ts` have changed and the tab icon has not.
- `backend/app/static.py` serves `index.html` and the manifest with `no-cache`, and `sw.js` with `no-store`: no cache in front may
  keep a copy, because an old one keeps an old version alive or, in turns with the new one, causes the loop above.
  The page is not `no-store`, which would cost it the back/forward cache.

Enforced by `frontend/src/pwa/pwa.test.tsx`, `backend/tests/api/test_static.py` and, against a real service
worker, `frontend/e2e/pwa.spec.ts`.

## Inside the native app

The app for iPhone, iPad and Mac shows this client, unchanged, in a web view at `app://simple-paperless/`. Its rules are in
`.claude/rules/apple.md`; here is what the client knows of it.

- **Only `frontend/src/lib/nativeShell.ts` knows the bridge**: the message handler, the messages, the addresses below `/shell/` and the
  header `X-Shell-Body`. `ShellMessagesTests` in `apple/Shell` reads this one file to compare the names with the app's side. Elsewhere
  ask `isNativeShell()`.
- **An upload is staged**, because WebKit drops files from a request to the app. `api.upload` encodes the form with `encodeMultipart()`
  (`frontend/src/lib/multipart.ts`), hands it over with `stageBody()` and sends the request without a body. Any other request that gets a file as
  its body one day needs the same, and the app has to allow it; JSON needs nothing. Whoever does not use a staged body calls
  `dropStagedBody()`, since the app keeps four at most (`nativeShell.test.ts`, `client.test.ts`).
- **What the device can do comes from `useNativeCapabilities()`**, never from the user agent or the width of the screen. Until the app has
  answered, and in a browser, it is nothing. The app is asked once (`nativeShell.test.ts`).
- **The upload dialog has a Scan button if the device can scan** (`FileChooser.tsx`). A scan goes the way of a chosen file, with the same
  limit. The app hands the file out once, so there is no second attempt: a failure is a message, and the user scans again
  (`FileChooser.test.tsx`).
- **No install offer** (`frontend/src/pwa/install.ts`): an iPhone would otherwise be told to use a Share menu that is not there ("says
  nothing in the native app on an iPhone" in `pwa.test.tsx`). Nor is there a service worker: the app does not serve one, and its
  files come with it.
- **The gateway behind it is another program with the same API.** Do not ask `isNativeShell()` to work around a difference between the two:
  that is a mistake in `apple/Gateway`.

## Routes

- A page is a `lazy()` import in `frontend/src/routes.tsx`. Eager are only the shell, the session
  check, the loading state, the crash screen and the way back from a sign-on.
- After signing in, the user goes to `?next=`, which passes through `safeReturnPath()`
  (`frontend/src/lib/returnPath.ts`). It accepts paths inside the app only; do not read `next`
  anywhere else (`returnPath.test.ts`). `/sign-on?to=…` does the same with `to` (`SignOnReturn.tsx`, `routes.test.tsx`), and `signOnPath()` makes that address.
- Each page sets its title with `usePageTitle()`.

### Single sign-on on the sign-in page

`frontend/src/features/auth/LoginPage.tsx`. The gateway does the work; its side is in `.claude/rules/gateway.md`. Without
another file named, the tests are in `LoginPage.test.tsx`.

- **The button depends on `GET /auth/sso`, and a failure of that is silent**: no button and no message, because the other
  ways to sign in do not depend on it ("is left out without a word"). It is asked only while signed out.
- **Leave with `window.location.assign()`, and only for what `absoluteHttpUrl()` returned**, never for the raw answer: a
  `javascript:` address would run on this origin ("does not go to", `absoluteHttpUrl.test.ts`).
- **The page stays busy while it leaves, and `pageshow` frees it.** Going back from the identity provider, a browser may show the
  page from its back/forward cache exactly as it was left ("can be used again").
- **`?sso=` is a fixed list**, the gateway's `SsoResult`: `done`, `cancelled`, `expired`, `no_account`, `code_needed`,
  `misconfigured`, `failed`. Each has its key written out, and an unknown value reads as `failed`. Never show the value itself:
  whoever makes a link can write it ("says how it ended").
- **`done` without a session means that the browser did not keep the cookie**, and says so as after a password ("says why
  nobody is signed in after all").
- **`expired` over plain http does not say "start again"**: there the browser may have dropped the cookie of the
  sign-on, and another attempt would end the same way ("says why it has to be started again").
- A new attempt takes `sso` out of the address and keeps `next` ("drops the message").
- The callback is no address of the app, so the service worker leaves it to the network (`appAddresses.test.ts`).

`frontend/e2e/sso.spec.ts` goes the whole way in a browser, with the identity provider on another site.

## Tests

- The browser tests in `frontend/e2e/` run in parallel against one fake server. A test that changes
  something creates it first, under a name of its own, and removes it.

- Mock the client with the shared helper, so that `ApiError` and `fileUrl` stay real:

  ```ts
  vi.mock("@/api/client", async (original) =>
    (await import("@/test/apiMock")).mockClient(original),
  );
  ```

- **A test file runs on one core from its first test to its last**, and CI deals whole files out to its shards. One
  that takes much longer than the others is what everybody waits for, so split it before it gets there. The tests of
  the documents page are seven files for this reason, `DocumentsPage*.test.tsx`. They share
  `frontend/src/test/documentsPage.tsx` (the rows, the gateway, `setup`) and `documentsPageStubs.tsx` (the grid as a
  plain list); a mock counts for the file it is written in, so each of them has the three `vi.mock` lines.
- `renderWithProviders` takes a session and reference data; `makeAuth` and `makeReferenceData` build
  them, and `frontend/src/test/fixtures.ts` has bootstrap and tag objects.
- **After a dialog was confirmed or closed, wait until it is gone before you query the page by role**:
  `await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())`. While it fades out, the page is
  `aria-hidden`: `findByRole` finds nothing, and `queryByRole(…).not` passes whatever the page shows. Do not leave the
  waiting to `findByRole`. Each attempt on a large page keeps the thread busy for hundreds of milliseconds, in which the
  dialog cannot leave, and on a busy machine two or three attempts use up its second.
- **`router.state.location` is ahead of the page.** The router renders a navigation as a React transition, so a new
  address there does not mean that the page shows it. Before you read the page, wait for something it renders, like
  `Address` in `savedViews.test.tsx`.
- Set the width with `setViewportWidth(390)` for a phone. jsdom has no layout: whatever depends on
  measured sizes belongs into a pure function with its own test, like `phoneRowHeight.ts` or
  `pageLayout.ts`.
