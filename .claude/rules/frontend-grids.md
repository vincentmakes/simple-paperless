---
paths:
  - "frontend/src/components/grid/**"
  - "frontend/src/features/documents/**"
  - "frontend/src/lib/agGridSetup.ts"
  - "frontend/e2e/grid.ts"
---

# Document grid

> Loaded when you touch the grid components or the documents feature. How it looks is in
> `frontend/UI_GUIDELINES.md`, chapter "Document grid".

## AG Grid Community only

The Enterprise features (row grouping, column menu, set filter, status bar) are not available and
need a licence. Do not import from `ag-grid-enterprise`. Modules and themes are registered once, in
`frontend/src/lib/agGridSetup.ts`, which only page code may import: it pulls the whole library into
the chunk that imports it.

**The grid's DOM is not a public interface, and much here hangs on it**: the pinned headers, the room of the title, the marks on
rows. A selector that matches nothing fails without a word, so:

- **Every class, private variable and id prefix of the grid is a constant in `frontend/src/components/grid/agGridDom.ts`**, with
  what goes wrong without it. `agGridDom.test.ts` beside it fails for a name that is anywhere else under `src/`, and for one that
  the installed package does not contain. It cannot tell whether a name still means the same.
- **`frontend/e2e/grid.ts` is the one place for AG Grid's selectors in the browser tests.** They measure what the names are for.
- `agGridSetup.ts` turns on the grid's own checks in the development build. A production build says no more than the number of an
  error, and goes on without what was asked for: `e2e/fixtures.ts` fails every browser test in which the grid says anything.

The parts from the outside in, and what each is to us: one element scrolls in both directions (`SCROLLER`). The column header is in it, stuck to
its top. Below that is a layer as tall as all rows (`ROWS_LAYER`), and **a row is one element**, whose pinned cells are a part of it that sticks to the edge.

## Row grouping

Grouping is our own. `frontend/src/components/grid/rowGrouping.ts` is the logic, without React or a
grid; `frontend/src/components/grid/useRowGrouping.tsx` connects it to AG Grid.

- **The grid gets one flat list**: header, members, next header, … A header row is drawn full width.
- **A header row is a copy of one of its members**, marked with `__group`. Value getters, formatters
  and comparators run over every row, so a header has to have the fields of one. Code that walks
  over grid rows must skip those with `__group`.
- **An axis may give a row several keys.** A document with three tags appears under each of them as
  a separate *instance* with its own `__rowId`, because AG Grid needs unique row ids. Never use
  `data.id` as a row id; use `gridRowId()`.
- **Instances are cached per row and key.** Collapsing a group rebuilds the list, and the same
  object tells the grid that the row did not change. A new copy each time would re-render
  everything.
- **Groups keep their order whatever the sort**: rows without a value first, then the vocabulary in
  its order, then keys the vocabulary does not know. An axis with `notSetLast` puts the rows without a value
  after all of these. Only nested axes have it: these documents are like loose files, which a file
  manager lists below the folders, and on top they filled the first screen of a phone, with no folder in sight.
  A column sort applies inside the groups. The grid sorts headers among the members; `glueGroups` runs in
  `postSortRows` and puts each back on top. It works in place, on the array it is given.
- **Totals count documents, not rows.** The sum of the group counts is larger than the number of
  documents when the axis has several values per row.
- `rows`, `axis`, `collapsed` and `isSelectable` must be memoised by the caller. A new object on
  every render rebuilds up to 10,000 rows each time.
- **A new axis** goes into `frontend/src/features/documents/useGroupAxes.ts` and into the allowed
  values in `frontend/src/features/documents/prefs.ts`; the grouping code needs no change.

Enforced by `rowGrouping.test.ts` and `useRowGrouping.test.tsx` in `frontend/src/components/grid/`.

## Nested groups

An axis with `nested: true` may give an entry of its vocabulary a `parent`. The grid parts know nothing about
storage paths or tags; `useGroupAxes.ts` makes the entries from `frontend/src/lib/storagePathTree.ts` and
`frontend/src/lib/tagTree.ts`. **Nested tags behave as folders do.** A rule for one is a rule for both, and belongs
into the shared part. What is different is this:

- **A document is only under the deepest tags it has** (`deepest`), once in each branch. Paperless-ngx gives it the
  parents as well, where it would be listed a second time.
- **Tags keep their pill** (`pills: true`). Without it a header has the folder icon and no colour.
- **Nesting shows only while some tag has a parent that is in the list** (`tree.nested`). Until then the switch is not
  there, and grouping, filter and pickers are as if there were no such thing.

For both:

- **It is still one flat list**, in the order of a walk through the tree: header, the group's own rows, then its
  sub-groups. Own rows first, because a row after a sub-group would read as belonging to it.
- **`index` numbers the groups in that order.** `glueGroups` sorts by it and by nothing else, which is why a sort
  cannot tear a tree apart. A parent has to have a smaller index than its children.
- `count` and `selectableIds` of a folder cover everything below it, each document once. They do not change
  when it is collapsed.
- **Collapsing hides the whole subtree**, and leaves the state of the folders in it alone. "Collapse all" needs
  `allGroupKeys()`: the groups that are displayed are not all there are.
- `ancestors` exists on nested axes only, also for groups at the top (`[]`). Its absence is what keeps flat
  headers as they are.
- **`__level` on a member is how many groups its own one is in**, and only nested axes set it. `TitleCell` and
  `PhoneRow` move in by it, one step more than the header. The indents of header, member and filter are all defined in
  `treeIndent.ts`. `phoneRowHeight` takes it off the width of the title: what moves in has less room for its text.
- **A group that a flat axis may have too ("Not set", unknown keys) gives its members other row ids when nested**
  (`__not_set__/:7`). With the same id the grid takes them for the same rows when the folders are switched on or
  off, and draws neither the indent nor the new height.
- A folder's key is its level and the smallest storage path id in it (`f2:12`, `folderKey` in
  `frontend/src/features/documents/groupKeys.ts`), since keys are stored and must hold no name; that of a nested tag is its
  id with a slash (`/7`). Neither can be an id. Flat and nested keys share the stored list of collapsed groups
  (`useGroupAxes.test.tsx`).
- `GroupHeaderRow` writes `aria-level` and `aria-expanded` on the grid's row, and `StickyGroupBars` makes the
  grid a `treegrid` while it is nested, since levels mean nothing in a `grid`. AG Grid does neither for
  rows of our own.
- A pinned bar is a breadcrumb only after it has left its header. Before that it lies on the header and has to
  look the same.
- **Ids the user may not see share one group after the folders**, `HIDDEN_PATHS_KEY`. They are not
  "No storage path", which comes after them, as the very last group.

Enforced by `nestedGrouping.test.ts` and `nestedGrid.test.tsx` in `frontend/src/components/grid/`,
`storagePathTree.test.ts`, `tagTree.test.ts`, `DocumentsPage.folders.test.tsx`, `frontend/e2e/storage-paths.spec.ts` and
`frontend/e2e/nested-tags.spec.ts`.

## Activating a row

- `onActivate(row, how)` says `click`, `doubleClick` or `enter`. **A double click comes after its two clicks**,
  so the handler of a click has to be harmless when a second one follows.
- `onKeyboardFocus(row)` reports the row a navigation key went to. It reads the focused cell after the key,
  which the grid has handled by then. Do not use the grid's focus event: it fires for the mouse as well,
  and ticking a checkbox would count as a move.
- **Clicks and keys on a `button`, `a` or `input` in a cell are ignored here**, and nowhere else.
  `stopPropagation` in the cell comes too late, since the grid listens below React's root. Tab, Enter and the
  space bar additionally need `suppressKeyboardEvent` on the column (`useColumns.tsx`), or the
  grid moves on or selects the row.
- **A click on the header of a group gives its row the focus**, so that the arrow keys go on from there. For this the real header is
  above the bar that covers it, although it is transparent ("gives a header the focus" in `frontend/e2e/storage-paths.spec.ts`).
- `rowNeighbours.ts` finds the previous and next row. It relies on nothing but displayed rows without
  `__group`, and starts from the exact instance (`RowPosition`), not from the first row with that id.
  `neighbour` and `firstDisplayed` take a predicate on the row for a caller that skips more, as `useNextDocument.ts` does
  with what is not in the inbox. The grid parts themselves know nothing about tags. Previous and Next of the preview pass none:
  they go through the whole list.

Enforced by `useRowGrouping.test.tsx` and `rowNeighbours.test.ts`.

## Thumbnail of the document under the mouse

`useThumbnailPreview.tsx` and `DocumentGrid.tsx` in `frontend/src/features/documents/`.

- The grid reports the title's cell once, when the mouse enters it, and says nothing between the eye and the title.
  Where the mouse is in the cell comes from React's `onMouseOver` (`move`), which does not start the wait again.
- **A click hides it, and only entering a cell brings it back.** The grid reports late, so an entry that is
  older than the last click does not count.
- **The eye has either its tooltip or the thumbnail.** Whether a thumbnail can come is asked in one place,
  `hasThumbnails()`: not beside an open preview, and not where the primary pointer cannot hover. A tablet with a mouse
  gets the tooltip. `cells.tsx` opens the tooltip by hand. Do not use
  `disableHoverListener` for it: that also takes away what closes the tooltip.

Enforced by `DocumentGrid.test.tsx`, `cells.test.tsx` and `frontend/e2e/documents.spec.ts`.

## Preview panel

- **It is a persistent MUI `Drawer` in a `Portal`**, over the whole height of the window. Not a temporary one, not even
  without its backdrop: that is a modal, which hides the list from assistive technology and keeps the focus.
  A persistent one brings no Escape and no shadow, so both are added.
- **It is outside the list in the DOM**, so the `inert` of the list under an open document does not reach it.
  `covered` does the same for the panel. It stays mounted, which keeps its page and zoom.
- React events still bubble through the portal. That is how `DocumentsLayout.tsx` learns that the focus was in
  the panel, and gives it back there.
- Layers: the panel is at `zIndex.drawer`, the bulk bar one above it, the uploads panel two. The bar can only be above
  as long as nothing around the list makes a stacking context (a `zIndex`, a `transform`).
- Which document it shows is component state: neither in the URL nor in the preferences.
- The eye reaches the page through `PreviewContext`. **The row is marked by CSS**, with
  `:has(button[aria-pressed="true"])` on the row in `DocumentGrid.tsx`. That marks every instance and needs no refresh
  of the grid. A second toggle button in a row would break it. The grid takes cells out of the DOM when they are scrolled out of
  sight sideways, the one with the eye too, and the mark would go with it. So the inbox cell, which always stays, says
  `data-previewed` ("keeps the mark" in `frontend/e2e/documents.spec.ts`). The bar at the left edge needs the eye.
- It closes when its document is not listed any more *and* the load is settled (`idle`, not `stale`), or at
  once when the document is deleted. **Not after an edit in the panel itself** (`editedIn`): that must not take the
  document from under the user's hands. `useRowNeighbours` remembers the neighbours of a row that is gone or that an
  edit has moved, so Previous and Next go on from there. "Remove from inbox" is the exception: it goes on to the next document of the inbox.
- **The previewed row is an instance, and another grouping has other instances.** `DocumentsPage` notes the order of the list
  its `rowId` belongs to, and when that changes takes the instance shown now (`instanceOf`): with an old id, an edit would
  leave no place to go on from.
- How its edits are saved: "Quick edits in the preview" in `frontend-patterns.md`.

Enforced by `DocumentsPage.preview.test.tsx`, `DocumentsPage.previewEdits.test.tsx`, `PreviewPanel.test.tsx` and
`frontend/e2e/documents.spec.ts`.

## Pinned group headers

`frontend/src/components/grid/StickyGroupBars.tsx` keeps the header of the current group at the top.
AG Grid places rows absolutely, so a row cannot stick. Each group gets a box as tall as the group in
the grid's own layer of rows, and inside it a bar with `position: sticky`. There is no scroll
handler that could lag behind.

- The bar covers the real header row, which is made transparent but stays focusable and readable.
  It shows itself only while the keyboard is in it, for the ring. A click gives it the focus too, and would move everything by a pixel.
  The bar is hidden from assistive technology.
- **The bars are in an element of ours inside `ROWS_LAYER`**, where `rowTop` counts from. Its `z-index` is 3: the grid puts selected
  rows at 2, and they would show through the bar. The real headers are at 4, see "Activating a row". All of this stays below
  the column header, because the layer is a stacking context of its own.
- **A bar sticks in two directions.** At the top it stops below the column header (`STUCK_HEIGHT`), which is in the same scroller: with 0
  it would be behind it. It sticks to the left edge as well and is as wide as what is seen (`VISIBLE_WIDTH`), since the layer
  is as wide as all columns. Both are variables that the grid sets on the scroller, and follow when a scroll bar comes or goes.
- **The grid guesses row heights until a row comes near**, and moves the rows below when it knows better. It says
  so only through `viewportChanged`, which is why the bars are measured again then. Without it they lie on
  documents of another group, far off on a phone (`frontend/e2e/storage-paths.spec.ts`).
- **The grid writes `role="grid"` back whenever the columns change**, also where `StickyGroupBars` has made it a `treegrid`. An
  observer claims it again (`nestedGrid.test.tsx`, "stays a tree" in `frontend/e2e/storage-paths.spec.ts`).

Enforced by `frontend/e2e/storage-paths.spec.ts` ("lies on the header at rest, and below the column header").

## Upgrading AG Grid to another major version

`agGridDom.test.ts` names what is gone, and the browser tests measure most of the rest. Neither sees everything. Check by hand, on
a desktop and on a phone, in both themes, and **with scroll bars that take up room**: the browser of the tests hides them.

1. Each constant in `agGridDom.ts` still is what its comment says, and `rowTop` and `rowHeight` of a row node are pixel
   positions in `ROWS_LAYER`.
2. The bar covers its header exactly, the next group pushes it out, and there is no double header
   while scrolling fast, neither over selected rows nor scrolled sideways.
3. Collapsing from the pinned bar leaves the bar where it is.
4. A click on a header that is not pinned gives it the focus.
5. The selection event sources in `selection.ts`; the type check catches renamed ones.
6. **Space selects from every cell**, in groups too, with Shift up to there, and the list does not scroll. What it does
   outside the checkbox column has changed once already, without an error.
7. The mark of the previewed row, also while it is selected or hovered, and scrolled sideways. The grid paints hovering in `::before` of each
   part of a row, which is opaque; our bar is in `::after` of the row.
8. Focus rings are in `::before` of a cell. A click leaves none, a key does, and no second one comes from our theme.
9. The grid still moves the focus before it reports the key (`onKeyboardFocus`).
10. The role is a `treegrid` while groups are nested, after a sort and after a column has been hidden.
11. **The scroll bar is one that the grid draws over the scroller and sizes by the rows alone.** So the room after the last row
    (`paddingBottom`) is given to both, `SCROLLER` and `SCROLL_BAR_CONTENT`. Drag it to the end with documents selected: the last row is
    above the bulk bar. Without the second, dragging stops short of it.
    Known and accepted: where the rows fit but rows and room together do not, the list scrolls without a scroll bar.
12. **Cells that are far out of sight sideways are not in the DOM**, and a row looked up by what is in one of them is not found.
    Only pinned cells and the one with the focus stay.
13. The title takes all the room beside the inbox column, with and without a vertical scroll bar.
14. The grid's messages in the console of `make dev-frontend`, and texts it has that we do not (`useRowGrouping.test.tsx`).
15. `frontend/scripts/gen-social-preview.mjs` scrolls the list by the class of the scroller, which it names itself. No test covers
    it: run it, and look at the picture of the desktop.

## Selection

- **The set of document ids in the store is the truth; the grid's checkboxes mirror it**
  (`frontend/src/components/grid/selection.ts`). AG Grid's own selection is per row instance and
  forgets rows in collapsed groups. Never read `api.getSelectedRows()` for a bulk action.
- One document in three groups is one selected document, ticked in all three. It stays selected
  while its group is collapsed.
- Only events that come from the user change the store (`isUserSelection`). The grid also reports
  its own changes when it gets new rows; taking those would clear the selection.
- **Space selects from every cell, and not because the grid does it.** To the grid it is the same as a click, and a click does not select
  here (`enableClickSelection: false`), so it only acts in the checkbox column. Elsewhere `onCellKeyDown` clicks the checkbox of the
  row. It is a click and not a change of the store, because the grid then also does what Shift means and remembers where the
  next range begins. Only while the checkboxes are scrolled out of sight does it go to the store.
- Documents the user may not change cannot be selected, and a group's checkbox leaves them out.

Enforced by `selection.test.ts`, `useRowGrouping.test.tsx` and "selects with the space bar" in `frontend/e2e/documents.spec.ts`.

## Columns

- **A column's `valueFormatter` is the text it shows, and sorting follows that text.** Pass all
  column definitions through `displayColumns()`. AG Grid alone sorts the raw value, so a column of
  correspondent ids would sort by id. Dates sort by their raw value, blanks come last in both
  directions, and a column's own `comparator` wins (`displayColumns.test.ts`). A long list is the exception: the server
  sorts it (see "Loading").
- **A `cellRenderer` only dresses up the same text.** A label that exists only in a renderer cannot
  be sorted.
- Formatters read `value` and nothing else; the comparator calls them without a row.
- Text that can be cut off goes through `TruncatedText`, which adds a tooltip only when it is.
- `Title` cannot be hidden: it is the way into the document.
- A new column of documents needs an entry in `COLUMN_IDS` in `frontend/src/features/documents/prefs.ts`, a
  definition in `frontend/src/features/documents/useColumns.tsx` and a text under `columns` in
  `documents.json`. A stored order that lacks it puts it beside its neighbour by itself, and a column that is
  hidden by default stays hidden then (`prefs.test.ts`).

- **Every column of a document can be resized**, and what is stored is what comes back: `validatePrefs` drops a width
  above `MAX_COLUMN_WIDTH`, so the columns end there too.
- **The default width of the date columns follows the language** (`dateColumnWidth.ts`): 120 px, or more where the longest date
  of the language needs it. `Intl` writes the dates, so no translation can shorten them, and a cut-off "2026年12月1…" does not say which
  day it was. The width is estimated from the characters, because the font may not be loaded yet. It is an ordinary
  default: a width the user has set wins, and the room of the title counts it as any other
  (`dateColumnWidth.test.ts`, `useColumns.test.tsx`).
- **The title needs two minimums, and the grid has one**: at least 260 px while it stretches, 120 px for the user's hand.
  So it stretches (`flex`) only where that gives it 260 px, and else has this width (`useDesktopColumns`).
  While it stretches its minimum is 260 px, and 120 px only once its own edge is pressed (`grabbed`): the edge of a column
  before it would squeeze it below 260 px, and it would spring back. That lasts until the next press, because the grid
  reports the new width after the pointer is up.
- **After a resize the title is held** at the width it has (`useTitleSpace.ts`). If it stretched again at once, the edges of
  all columns after it would jump away from the mouse. The next change of the window, the order, the hidden columns or a
  reset ends that, and so does a reload: the held width is not stored.
- The cell of the file type always contains the name. When it does not fit, it wraps into a second line that is cut
  off; a double click on the edge can still measure it.
- **`file_type` is the first column.** Its value is the MIME type and its text the name of the type
  (`useFileTypeText`), so an icon is never all there is. `completeOrder` puts it in front of the title in an order stored
  before it existed, wherever the title is. What a file is, and its icon, is defined once, in
  `frontend/src/lib/fileType.ts`.

## The inbox column

"Remove from inbox" in each row: `useInboxColumn` in `useColumns.tsx`, `InboxCell` in `cells.tsx`, both in
`frontend/src/features/documents/`.

- **The filter alone decides whether it is there**: `filtersOnInbox()` in `filters.ts`, asked once in `DocumentsPage` together with
  the permission. It is not in `COLUMN_IDS`, so it cannot be stored, hidden, moved, resized or sorted by. Whatever writes
  preferences from a grid event has to pass the column's id through `isColumnId`.
- **Its cell is in the row like all others**, in a part that sticks to the edge while the others scroll below it. A colour on the row is
  seen through both parts, and hovering is painted by each part for itself (`ROW_PARTS`).
- **`lockPinned` is on every column** (`defaultColDef`). Without it, a header that is dragged onto this column, or held at the edge
  of the grid, is pinned too, and nothing in the app takes that back.
- **The room of the title leaves its width out, and nobody has to know it.** No element of the grid is as wide as that room: the
  scroller's own width includes the pinned columns and the scroll bar. So `useTitleSpace` puts an invisible element into the scroller whose
  width is made of the grid's own variables (`UNPINNED_WIDTH`), and measures that. A scroll bar or the column
  that comes or goes changes it, which no event of the grid reports (`useTitleSpace.test.ts`, "stays at the right edge" in
  `frontend/e2e/documents.spec.ts`).
- Which rows have a button is asked with `canLeaveInbox()` (`inbox.ts`), as is which document comes next after an open one.
- The button is not a toggle: no `aria-pressed`, see "Preview panel". While its document is on its way it stays the same element, so
  that it keeps the focus. A held Enter counts once, or it would empty the inbox.
- **After a key, `useInboxColumnFocus.ts` moves the focus on when the button leaves**, with its row or because the row has no inbox tag any
  more: to the next one, else the one before, else the first of the list, else the list's surface. If that row was out of sight, its
  button is there a few frames later, and the hook waits for it. If the user has moved the focus meanwhile, it stays there.
- **After a click with the mouse it goes to a cell, never to the next button**: there it would have no ring, and a stray Enter or Space
  would take out a document that nobody has looked at. It must not end on `<body>` either.
- The grid moves it by itself as well, to what is in the old place now: the header of a group perhaps, or a cell of another column that
  it believes to have the focus. What tells the two apart is whether the row was still in the grid's model.

What a click sends: "Remove from inbox in the list" in `frontend-patterns.md`.

Enforced by `DocumentsPage.inboxColumn.test.tsx`, `useInboxColumnFocus.test.tsx`, `useColumns.test.tsx`, `cells.test.tsx`,
`DocumentGrid.test.tsx` and `frontend/e2e/documents.spec.ts`.

## Texts of the grid itself

AG Grid brings English texts of its own, here only for screen readers. `useGridLocaleText.ts` in
`frontend/src/components/grid/` puts ours in their place. A grid feature that is turned on may need more
of them; `useRowGrouping.test.tsx` fails for a text the grid asked for and we do not have.

Two are no texts but how the grid puts them together: `labelWithState` and `hintSeparator`. The grid fills `${label}` and `${state}`
in itself, so they are handed over as they are, in the place of our own placeholders.

## No column filters

`filter: false` for every column. Filters belong to the server and to the URL:

- The grid may hold only the first part of the result. Filtering what is loaded would silently
  answer a different question than filtering the archive.
- One place shows what is active. A second, hidden set of filters in the column headers would make
  an empty list impossible to explain.

A new filter goes into `frontend/src/features/documents/filters.ts` (URL name, parsing, the
`matchesFilters` rule), the filter panel and `frontend/src/features/documents/ActiveFilters.tsx`.
The URL uses the gateway's parameter names.

**`added_days` ("Recently added") is the one name that is ours.** It means another day tomorrow, so:

- **`requestParams()` turns it into `added_from` when a page is requested**, in `fetchPage` and nowhere earlier: a list stays
  open past midnight. It never reaches the gateway, which would not know it. `params`, with `added_days` in it, stays what
  identifies the list, or a refresh the next day would be taken for other filters ("a period" in `useDocuments.test.ts`).
- **One limit on "added" at a time.** In an address with both, the period wins (`filters.test.ts`); in the panel, each takes
  the place of the other. Emptying a date field that never held a date sets none, and leaves the period alone
  (`FilterSidebar.test.tsx`).
- **It is never part of a view.** Paperless-ngx has no rule for it, and its own "within 1 week" is a full-text search, which would
  turn the list into one by relevance. `toViewFilters` leaves it out, so `useViewActions` refuses to create or update before
  anything is sent: saved without a word, the view would show all documents (`savedViews.test.tsx`).

A folder of storage paths is never a filter of its own: `storage_paths` holds the ids below it.
**What is ticked is what is seen**: in a search result a folder stands for the storage paths shown in it, for its
ids, count and tick alike (`searchTree` in `frontend/src/lib/storagePathTree.ts`, `StoragePathFilter.test.tsx`).

**A tag in a tree is a filter of its own**, with a tick that says nothing about the tags above or below it: a document
has the parents of its tags too, so a parent finds what is below it anyway (`TagFilter.test.tsx`). Both trees are drawn
by `OptionTree.tsx`; `StoragePathTree.tsx` and `TagTree.tsx` only say what a row and a tick mean.

## Saved views

`frontend/src/features/documents/views/`. `useViewActions.ts` has everything that can be done with one.

- **Compare the list with what the gateway returned, never with what was sent.** A view saved with `inbox` comes
  back with `tags_any`; compared with the request, it would be "changed" as soon as it is saved. After saving,
  the filters of the answer go into the address for the same reason.
- **Send the order with every view that is created or updated**, the default included. The web interface of
  Paperless-ngx expects one. The only exception is an update of a view whose `ordering` is `null`, an order this app has
  no name for, while the user has not chosen another: sending one would destroy it.
- **`unsupported` is no reason to forbid anything.** The gateway keeps the rules it cannot show when the filters are
  updated. The page says that the list shows more than the view.
- **An `ordering` that cannot be saved is said, not replaced in silence** (`toOrdering` returns `null`).
- Grouping and columns do not make a view "changed": they are this user's, not part of the view, and people switch them
  while they look around. The menu of the open view offers the update all the same, which stores them.
- **The look goes to the user's settings in Paperless-ngx**, after the view itself has been saved. `apply` takes the one of
  the server before the one of this browser, except while a newer one is on its way. Nothing is uploaded by itself.
- **`useListOrder` gives the same `sort` object for the same order.** The columns are made from it and the grid takes its
  order from them, so with a new object a render at the wrong moment undoes a click on a header (`useListOrder.test.ts`).
- **Every change of a view goes through `inTurn`.** All looks are in one object that is read and written back as a whole,
  and the server may write to it itself when a view is saved. Two at a time would undo each other.
- `create` and `update` are done when the view is saved, and do not wait for the look: the view can be used, and a slow
  server would hold the dialog for nothing. The next change waits instead, for 15 s at most (`STORE_TIMEOUT_MS`): after
  that the look counts as not stored.
- **The entry in the browser is written first and stays, also when the server has it.** A tab of Paperless-ngx that was
  opened earlier writes back all the settings it knows, and with them erases every look that was stored since.
- **When a look cannot be stored, a message says so.** Only `permission_denied` for a view without a look on the server is
  silent: this browser goes on as if there were no such place. Where the server has an older look, that one is shown from then
  on, and silence would hide it. Nothing more is sent to a server that refused, until the page is loaded anew. The client does
  not look for a permission's name.
- **`savedViewsChanged` with a view without `display` says nothing about its look**, and `useSavedViews` keeps the one it has:
  the answers to creating, updating and renaming never name it (`useSavedViews.test.tsx`).
- **All this is in `useViewDisplays`, a hook of the documents page**, which stays mounted below an open document, and not in
  a provider above the pages: that would bring the preferences and filters into the first bundle. Going to
  Manage therefore drops the queue and the refusal. What is on its way finishes without a message or an event.
- **The default view is the one in the user's settings in Paperless-ngx** (`setDefault`, through `inTurn` like a look: it is in
  the same object). It is the user's setting and no change of the view, so the menu offers it to everyone who sees the view, and
  a refusal is said, with the permission that is missing (`savedViews.test.tsx`). Nothing is kept in the browser instead: it would differ from device to device.
- **The mark comes from the list (`is_default`), the start from the bootstrap (`default_view`).** The bootstrap is loaded once and
  is out of date after the first change. But it is there before the first request, so that only who has a default waits. The answers
  to a change of a view do not name the default, so `useSavedViews` takes it from the list alone (`useSavedViews.test.tsx`).
- **`useDefaultView` alone decides when it opens**: once per start, with `AppStartContext`, and only at the bare list. Always
  would make the list of all documents unreachable.
  - **Until then the documents are held** (`hold` in `useDocuments`): nothing is asked by any way, or the whole archive would flash up
    first ("a list that is held" in `useDocuments.test.ts`).
  - **The start is over when the view is in the address, not when it was opened.** The router takes a moment to get there, and a
    list that is let go before would ask for all documents.
  - A default that is gone, views that cannot be loaded and a user who may not see any end it as well, without a word.
    Every new condition has to reach `done()`, or the list never loads.
  - It replaces the history entry (`start`), or Back would lead to the bare list.

  Enforced by `DocumentsPage.defaultView.test.tsx`.
- The id of a view is only taken out of the address when the list has been loaded. A list that failed to load says
  nothing about what exists; the same goes for dropping stored entries.

Enforced by `savedViews.test.tsx` ("the look in Paperless-ngx" for where it is kept), `viewOrder.test.ts` and
`viewDisplay.test.ts` in that folder, and
`frontend/e2e/saved-views.spec.ts`.

## Where state lives

| State | Place | Why |
| --- | --- | --- |
| Search and filters | URL | Can be shared, bookmarked, and undone with Back |
| Group, folders, nested tags, sort, columns, widths, collapsed groups, open sections, sidebar tab, folded preview details | `usePrefs("documents")` | A habit of this person on this device |
| Sort chosen during a search | Component state | A search starts by relevance; it must not overwrite the usual sort |
| Open saved view | URL (`view`) | A reload and Back keep it |
| Grouping and columns of a saved view | The user's settings in Paperless-ngx; `usePrefs("documentViews")` as well, for when they are not there | They follow the user to other devices |
| Which view opens at the start | The user's settings in Paperless-ngx | The same on every device; the browser keeps no copy |
| Whether the start is over | State of `AppLayout` (`AppStartContext`) | Outlives the page, and ends with the session |
| Sort chosen in a saved view | Component state | It must not overwrite the usual sort, nor the view before Update |
| Selection | Selection store | Ends with the visit |

Everything read from the URL or from storage is validated, and what is not valid is dropped
(`filters.test.ts`, `prefs.test.ts`).

## Loading

`frontend/src/features/documents/useDocuments.ts` shows the first page at once. What follows depends on how many
documents match (`count`), on the limit (`limits.max_documents`) and on the grouping. Every page and every refresh brings
a `count` and decides again, since the list may have grown or shrunk meanwhile:

| List | Loading | Sorted by |
| --- | --- | --- |
| Up to the limit | All other pages at once, in the background | The browser |
| Longer, not grouped (`long`) | The next page when the end of the grid comes near, without an upper bound | Paperless-ngx |
| Longer, grouped | Up to the limit, in the background (`capped`) | The browser |

A page has `min(500, max)` documents, so that a low limit also means small pages.

**Up to the limit** a sort never asks the server again once the first page has answered: everything is there, or comes
by itself. Before that nobody knows how long the list is, so another sort sends the request again.

**Long:**

- **The order goes with the request** (`ordering`, from `toOrdering` in `views/viewOrder.ts`), and another sort loads the
  list again from the top. Sorting in the browser would put each new page all over the rows already read.
- **The grid must not sort it again.** Its collation and its place for blanks differ from the server's, so rows near
  the border of a page would jump. The sorted column keeps its arrow, but its comparator calls every pair equal, and
  the grid then leaves the rows where they are. Blanks stand where Paperless-ngx puts them.
- **Tags, storage path and file name cannot be sorted by**, since the gateway has no `ordering` for them. Their columns
  are not sortable while the list is long, and the sort sheet of the phone leaves them out.
- **A stored sort that cannot be applied is said in a notice, not replaced in silence.** The list comes in the server's
  default order without an arrow, and the preference stays as it is for the next shorter list.
- **A refresh fetches as many pages as were loaded** and replaces them together, so the scroll position holds.
- **A row that is deleted or drops out while the server has more starts a refresh.** The rows after it move to other
  pages, and the next page would leave some of them out.
- **So does an edit of what the list is sorted by** (`movesRow` in `views/viewOrder.ts`). It moves the row on the server,
  and the rows after its old place with it: patched in place only, the next page would leave a document out.
  `modified` changes with every edit, so a list sorted by it is refreshed after each.
- **`loadMore` does nothing while a run is in flight**, which a ref knows at once. The state knows it only after the next
  render, and a scroll in between would cancel a refresh that has just started.
- **An error while loading more is not retried by scrolling**, only by "Try again". Otherwise each movement would send
  another request to a server that is in trouble.

**Longer, grouped:** groups need the whole list in the browser, so it stops at the limit and a notice says so. It is asked
for without `ordering`: without a search it then holds the newest documents, whatever the sort.

- **A capped list is never taken for a whole one** (`serves`), whatever `total` says. That is an estimate, which edits
  count down, also below the limit; without the grouping, the list would then stay cut off without a word.
- **A row that is deleted or drops out starts a refresh**, since another one moves up from beyond the limit.

For every list:

- While new filters load, the old rows stay and are marked stale. An empty grid between two filters
  flickers.
- After a change to a few documents (up to 20) only those are fetched, and `matchesFilters` decides
  whether they still belong. For more, or when only the server can tell, the list is refreshed.
- **While `hold` is set nothing is asked**, and the list looks as before its first load. See the default view in "Saved views".
- **A change outlives the refresh it falls into.** Pages may have been put together on the server
  before the change, so the reducer remembers in `changes` what was patched or removed since the run
  started, and applies it again to every result. A listed row that drops out starts the run over,
  since the rows after it move to other pages.

Enforced by `useDocuments.test.ts`, `DocumentsPage.test.tsx`, `DocumentGrid.test.tsx` and `useColumns.test.tsx` in
`frontend/src/features/documents/`, and by `frontend/e2e/long-list.spec.ts`.

## Phone

- Below 600 px the grid has one column with a composite row (`PhoneRow.tsx`) and no header. It is
  the same grid with the same grouping, sorting and selection, not a second list.
- **Row heights are computed, not measured from the DOM**, because the grid needs them before it
  draws. The sizes are in `PHONE_ROW` in `frontend/src/features/documents/phoneRowHeight.ts`, and
  `PhoneRow.tsx` draws with the same constants. Change them only there.
- A long press (450 ms) starts selection mode, in which a tap selects. The round marks on the thumbnails are not shown
  otherwise. Empty and filled are one element of one size, so that nothing jumps at a tap (`PhoneRow.test.tsx`).
- The grid is mounted anew when the layout changes between phone and desktop (`key`).

## Performance

The aim is a grid that scrolls and collapses without a visible pause at `MAX_DOCUMENTS` (10,000)
rows. No test measures this. A long list that is not grouped grows as far as the user scrolls, and nothing bounds it,
so there can be more rows than that. When you change grouping, selection or cell renderers:

- Walk over the rows once, with sets and maps. Nothing quadratic.
- Keep `animateRows` off, and row and column objects stable between renders.
- Cell renderers do not request data. Names come from the reference data already loaded.
- Try it with a large list. The fake server's archive has a few hundred documents; that is not
  large.
