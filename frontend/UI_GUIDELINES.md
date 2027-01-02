# Simple Paperless — UI Guidelines

The design system of the web client: tokens, patterns and the reasons behind them. Every value here
is taken from the code. If the two disagree, the code is what users see, and one of them has to be
corrected in the same change.

- Tokens: `frontend/src/theme/tokens.ts`
- MUI theme built from them: `frontend/src/theme/index.ts`
- Behaviour behind the patterns: `.claude/rules/frontend-patterns.md`, `.claude/rules/frontend-grids.md`

---

## 1. Principles

1. **The documents are the interface.** Chrome is quiet: neutral surfaces, thin borders, one accent.
   Strong colour belongs to the user's own tags.
2. **One accent, used for one thing.** Teal marks what can be acted on or is selected. It is not
   decoration.
3. **Both themes are first class.** A change that was only looked at in one is not finished.
4. **The phone is not a small desktop.** It gets its own rows, sheets and navigation, with the same
   functions.
5. **Nothing jumps.** Old content stays while new content loads, labels do not move, the list is
   where you left it.
6. **Say what happened, and what to do next.** No bare "Error", no empty page without an
   explanation.

---

## 2. Design tokens

Import from `@/theme`. A hex colour outside `frontend/src/theme/` fails
`frontend/src/theme/noRawHex.test.ts`. The other groups are not checked by a test, and some feature
code still has literal sizes; use the token in new code and when you touch such a place.

### 2.1 Brand and surfaces

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| Primary (`brand.primary` / `brand.primaryLight`) | `#0f766e` | `#5fd0c2` | Primary buttons, links, active navigation, selection, focus ring |
| `surface.*.default` | `#f5f8f7` | `#0e1312` | Page background, group headers |
| `surface.*.paper` | `#ffffff` | `#171e1d` | Bars, grid, cards, dialogs, menus |
| `text.*.primary` | `#16211f` | `#e7eeec` | Text |
| `text.*.secondary` | `#52625e` | `#a1b1ad` | Captions, counts, idle icons |
| `divider.*` | `#dfe7e4` | `#2b3634` | Borders and separators |
| `ink.dark` / `ink.light` | `#000000` / `#ffffff` | same | Only through `inkOn()` |

In components use the MUI names (`primary.main`, `background.paper`, `text.secondary`, `divider`),
which follow the theme. Import the raw token only where MUI cannot reach.

### 2.2 Status

`STATUS_COLORS`, also available as `success.main` and so on.

| Status | Light | Dark | Use |
| --- | --- | --- | --- |
| `success` | `#15803d` | `#63c98c` | Upload finished; *Remove from inbox* and *Out of inbox* (4.4) |
| `warning` | `#b45309` | `#f0b454` | Works, but needs attention: list capped or incomplete |
| `error` | `#c0362c` | `#f28b80` | Failed, invalid, destructive action |
| `info` | `#1c6ea4` | `#7dbdea` | Neutral information |
| `neutral` | `#5b6b75` | `#9caab3` | No status |

Colour never stands alone: a status also has an icon or a word.

### 2.3 Categorical colours

`CATEGORICAL_COLORS`, for things without a colour of their own, such as the group labels of
correspondents, types and years. Use `categoricalColor(index)`, which starts over after twelve.
Neighbours are far apart in hue. The same values serve both themes; text on them goes through
`inkOn()`.

| # | Name | Hex | # | Name | Hex |
| --- | --- | --- | --- | --- | --- |
| 0 | teal | `#0f766e` | 6 | blue | `#2b7fb8` |
| 1 | rust | `#c2571a` | 7 | brick | `#c0453f` |
| 2 | indigo | `#4f5fc4` | 8 | violet | `#7a52b3` |
| 3 | ochre | `#b8860b` | 9 | olive | `#6b7a1f` |
| 4 | plum | `#a63d7a` | 10 | cyan | `#0e8aa0` |
| 5 | leaf | `#3f7d3a` | 11 | umber | `#8a5a3c` |

### 2.4 Tag swatches

`TAG_SWATCHES` are the 24 colours offered for a tag: the twelve above, then lighter ones.

| Name | Hex | Name | Hex |
| --- | --- | --- | --- |
| teal | `#99d5ce` | blue | `#a6cee3` |
| rust | `#f4b28f` | brick | `#f5aca8` |
| indigo | `#b3bcf0` | violet | `#cfb8ec` |
| ochre | `#f2d479` | olive | `#d5dd94` |
| plum | `#e9b1d2` | grey | `#d5dbe0` |
| leaf | `#aed8a6` | slate | `#5b6b75` |

A tag may have any colour, since it can be set in Paperless-ngx. Never assume it is one of these.

### 2.5 Spacing

The MUI unit is 8 px. `spacing` has aliases for `sx` spacing props.

| Alias | Units | Pixels | Use |
| --- | --- | --- | --- |
| `xs` | 0.5 | 4 | Icon to text, chip to chip |
| `sm` | 1 | 8 | Inside a control group |
| `md` | 2 | 16 | Page padding on phones, between fields |
| `lg` | 3 | 24 | Page padding on larger screens |
| `xl` | 4 | 32 | Between sections |

### 2.6 Radius

| Token | Pixels | Use |
| --- | --- | --- |
| `radius.chip` | 6 | Chips, tags, group labels |
| `radius.control` | 8 | Buttons, icon buttons, fields, menus |
| `radius.surface` | 12 | Cards, dialogs, the grid's frame, floating panels |
| `radius.pill` | 999 | Preview controls, active item in the bottom navigation, *Remove from inbox*, *Analyse again* |

These are pixels, while a number in `sx` is multiplied by the theme's radius. Write
``borderRadius: `${radius.surface}px` ``.

### 2.7 Shadow

| Token | MUI elevation | Use |
| --- | --- | --- |
| `shadow.low` | 1–2 | Rests on the page |
| `shadow.mid` | 3–12 | Menus, floating bars and panels |
| `shadow.high` | 13–24 | Dialogs |

Surfaces are separated by borders first. In the dark theme a shadow is barely visible, so everything
that floats also has a `divider` border.

### 2.8 Icon sizes

| Token | Pixels | Use |
| --- | --- | --- |
| `iconSize.xs` | 16 | Inside chips and dense rows |
| `iconSize.sm` | 18 | In buttons with text |
| `iconSize.md` | 20 | Icon buttons, the default |
| `iconSize.lg` | 24 | Floating upload button, emphasis |
| `iconSize.xl` | 32 | Large single icon, such as in the upload area |
| `iconSize.hero` | 40 | Empty states |

### 2.9 Typography

The font is Inter (variable, bundled with the app), then the system font. `fontFamilyMono` is for
code-like text: the path template of a storage path.

| Style | Size | Weight | Use |
| --- | --- | --- | --- |
| `h4` | 1.75rem | 600 | Large headings; not used yet |
| `h5` | 1.375rem | 600 | Page title |
| `h6` | 1.0625rem | 600 | Dialog title, bar title on phones |
| `subtitle1`, `subtitle2` | MUI default | 600 | Section headings |
| `body1`, `body2` | MUI default | 400 | Text; `body2` in dense places |
| `button` | MUI default | 600 | Sentence case, never upper case |

- Headings have a tracking of `-0.015em`.
- Numbers that are compared or change (counts, dates, percentages) use
  `fontVariantNumeric: "tabular-nums"`.
- **Input text on a phone is 16 px.** iOS zooms into the page at anything smaller.

### 2.10 Motion

| Token | Milliseconds | Use |
| --- | --- | --- |
| `motion.fast` | 150 | Hover, colour, chevrons |
| `motion.standard` | 200 | Panels and sheets |

See section 8.

### 2.11 Layout

| Token | Pixels | Meaning |
| --- | --- | --- |
| `layout.appBarHeight` | 56 | Top bar |
| `layout.bottomNavHeight` | 60 | Bottom navigation, without the safe area |
| `layout.sidebarWidth` | 288 | Sidebar of the document list |
| `layout.sidebarCollapsedWidth` | 52 | The same as a rail |
| `layout.previewPanelWidth` | 560, 640 from 1200 px | Preview at the right edge of the window |
| `layout.contentMaxWidth` | 760 | Settings and similar reading pages |
| `layout.touchTarget` | 44 | Smallest control on a phone |
| `layout.gridRowHeight` | 44 | Grid row |
| `layout.gridRowHeightPhone` | 76 | Smallest document row on a phone |
| `layout.gridFontSize` | 13.5 | Text in the cells of a grid |
| `layout.gridCellPadding` | 12 | At each side of a cell |
| `layout.gridGroupHeaderHeight` | 40 | Group header on larger screens |
| `layout.treeIndent` | 20, phone 12 | One level of a tree. `max`: from the fifth level on, nothing moves in any further |

### 2.12 Logo

A document drawn as a thick outline with a folded corner, three lines of text on it, and a leaf over
its lower right corner. The outline stops short of the leaf, and the vein is a cut in the leaf. The shapes are in
`frontend/src/components/logo.ts` and nowhere else, on a grid of 48 units; `LogoMark` draws them in the app and
`frontend/scripts/logo-svg.mjs` outside it.

| Ground | Document and "Simple" (`logo.sheet`) | Leaf and "Paperless" (`logo.leaf`) |
| --- | --- | --- |
| Light paper | `brand.primary` | `brand.primaryLight` |
| Dark paper | `text.dark.primary` | `brand.primaryLight` |
| The brand's colour (cut icons, social picture) | `ink.light` | `brand.primaryLight` |
| Unknown (browser tab, `icon-*.png`) | `brand.primary` around a white page | `brand.primaryLight` |

- **Small form**: below 24 px (`LOGO_SMALL_BELOW`) the three lines run together, so `logoForm()` leaves them out and
  thickens the outline. The browser tab always gets this form. It is not a second drawing: do not make one.
- **With the name** beside it, "Simple" over "Paperless" in the two colours of the mark, it heads the sign-in page
  (`LogoWithName`), the README and the social picture. The name is drawn from the outlines in
  `frontend/src/components/wordmark.ts`. The app's bar has room for one line only and writes it as ordinary text.
- The light teal on white paper has a contrast of 1.8:1. That is for the logo alone, never for text.
- After a change to the shapes or colours run `npm run gen:app-icons` and `npm run gen:social-preview`
  (`docs/development/development.md`).

---

## 3. Colour in both themes

**The surface decides the ink.** There are three cases:

| Surface | Text colour |
| --- | --- |
| A theme surface (`background.paper`, `background.default`) | `text.primary`, `text.secondary` |
| A fill the app paints: a tag, a group label, a swatch | `inkOn(fill)` |
| A tint of a colour behind normal text | `washOn(color, mode)` as background, `text.primary` on it |

- `inkOn()` (`frontend/src/lib/color.ts`) gives white where it reaches a contrast of 4.5:1, black
  otherwise. Do not use the text colour Paperless-ngx stores with a tag; it can be unreadable.
- `washOn()` mixes 12 % of the colour into the paper in the light theme and 22 % in the dark one.
  The result is opaque, so its contrast does not depend on what lies below.
- On a primary fill use `primary.contrastText`. It is white in the light theme and black in the dark
  one, because the dark theme's primary is a light teal. The same goes for `success.contrastText`, which the theme takes
  from `inkOn()`: 5.0:1 on the light theme's green, 10.3:1 on the dark one's.
- Never write a condition on the mode in a component to pick between two colours. If a colour needs
  two values, it is a token with two values.

`frontend/src/theme/theme.test.ts` checks primary, status and text colours for AA contrast on
paper, on the page and on washes, in both themes, and the ink of *Remove from inbox* on its green, also while the mouse is on it. A new pair of colours joins that test.

---

## 4. Layout patterns

### 4.1 Shell

`frontend/src/layouts/AppLayout.tsx`. The shell is exactly one screen high (`100dvh`) and does not
scroll; each page scrolls inside itself.

| | From 600 px | Below 600 px |
| --- | --- | --- |
| Top | Logo, app name (from 900 px), Documents, Manage, Upload, theme switch, user menu | Logo, name of the page, user menu |
| Bottom | — | Documents, Manage, Settings |
| Upload | Contained button in the bar | Floating round button, on the document list only |

- The active item has the filled form of its icon, the primary colour and a tinted background: three
  signals, of which only one is colour.
- Bars and floating elements add `env(safe-area-inset-*)`, so nothing sits under a notch or the home
  indicator.
- A skip link is the first thing in the tab order.
- `Upload` is missing for users who may not add documents.

### 4.2 Page

Use `PageBody` for a page that scrolls as a whole: 16 px of padding on phones, 24 px above. Use
`PageHeader` for its title. On phones the title is hidden from sight, because the top bar already
shows it, but stays an `h1` for screen readers.

Settings is limited to 760 px, Manage to 960 px. The document list uses the full width.

### 4.3 Surfaces

- Cards are outlined, with a radius of 12 px and no shadow.
- A border separates; whitespace groups. Do not nest cards.
- Bars, dialogs and menus have a `divider` border in both themes.

### 4.4 Buttons

| Kind | Use |
| --- | --- |
| `contained` | The one main action of a view or dialog |
| `outlined` | An important action beside it, such as Download |
| `text` | Cancel, and actions in a row of several |
| `IconButton` | Frequent, well-known actions; always with an `aria-label` and a tooltip |
| `contained`, `color="error"` | The confirming button of a destructive dialog, never the button that opens it |
| `contained`, `color="success"`, `radius.pill` | *Remove from inbox* on a document in the inbox, and nothing else |
| `IconButton`, `color="success"` | The same action in a row of the document list (5.4) |

One `contained` button per surface. Buttons have no shadow. Their text is a verb or names the
action: "Upload 2 files", not "OK".

**Remove from inbox is the exception in shape and colour**: a green pill on the document page, a round green
button in the preview panel, and in the rows of a list of the inbox a green icon without a fill: a filled one in every row would
be a column of green dots. It is the one action that approves: the document is dealt with, and the next one in the inbox comes.
It is not called "Done", which read as "finished looking at this document", and that is what Back is for. Save is the teal main
action of an edit and keeps the document where it is. The two never stand side by side (6.1). The words or the icon say the same as the
colour. The icon is `outbox` everywhere, in the bulk bar too (5.6): the tray of `inbox` with an arrow out of it. It is not a `check`: a
tick already means selected, saved and OK, so on a button without words it would not say what happens. A second green button would take that meaning away. Tests: "has a bar for each state" in `DocumentDetailPage.test.tsx`, "is the
round green one" in `PreviewPanel.test.tsx`.

**Analyse again** (`wand_stars`) sets the tag of `RESCAN_TAG` for an AI tool. It stands before *Remove from inbox* and is never filled:
it approves nothing and leads nowhere. It is a round button with an outline (`AnalyseAgainButton`) in the preview panel and on the document page alike,
with its words as tooltip and accessible name: there is no room for them beside *Remove from inbox*. While the document has the tag, there is a quiet `hourglass_empty` with "Waiting for analysis" instead, which is no
control. It takes the focus of the button that was pressed, with the usual ring, so that one more Enter does nothing. It is in these two places only, not in the list and not in the bulk bar.

### 4.5 Dialogs

`ResponsiveDialog` for content, `ConfirmDialog` for a question. No bare MUI `Dialog`.

- Title at the top with a close button, actions at the bottom right, the primary one last.
- `ResponsiveDialog` is full screen below 600 px; a question stays a small box. The width is `sm`
  (600 px) by default and `xs` (444 px) for a question or a single field.
- While work is running, the dialog cannot be closed and its button is disabled.
- A destructive dialog says what happens to the data: "The document goes to the trash of
  Paperless-ngx, where it can be restored until the trash is emptied."

### 4.6 Forms

- **Labels are static**: always at the border's top edge, never inside the field and moving up. The
  theme sets this for every field (`shrink`, `notched`). Never set either on a field. A placeholder
  can then be a real hint, and an empty field still shows its name.
- One column. Two short, related fields may share a row from 600 px.
- Help text goes below the field. An error replaces it, in the same place, and says what to enter.
- Optional is the normal case and is not marked. Required fields are checked on submit, not while
  typing.
- Dates use the browser's own date field.
- Tags and entities are picked with `TagPicker` and `EntityPicker`.
- **Nested tags** are listed below their parent and moved in by `layout.treeIndent`. While you type, and below a tag that
  is chosen and so not in the list, a tag has the way to it in front, in the secondary colour: "Finance › Bank".
  Tags that come or go with the one you picked are named below the field.

---

**Saved at once, with Undo.** For small, separate changes beside something else the user is doing, as in the preview
panel. There is no Save button: the new value shows immediately, and a short message names the change ("Correspondent
changed") with *Undo* for the latest one. A refused value goes back to the stored one, with the reason at the field.
Use it only where every single change makes sense by itself and can be taken back by the same means. A form with fields that
belong together, and anything that cannot be undone, keeps its explicit button.

## 5. Document grid

`frontend/src/features/documents/`. The parts from top to bottom: toolbar, active filters, grid; the
sidebar with filters, columns and views stands on the left.

### 5.1 Toolbar

| Element | Details |
| --- | --- |
| Search | 38 px high, up to 420 px wide; `/` puts the focus in it, Escape clears it |
| Count | Loaded or matching documents, announced to screen readers |
| Sort by relevance | Only during a search |
| Expand all, collapse all | Only while grouped |
| Group by | Shows the current grouping: "Group by: Tags" |
| Refresh | Reloads the documents and the names of tags and the like, and keeps the rows until the new ones are there |

When there is little room, the buttons keep only their icons: below 1280 px with the sidebar open,
below 960 px with it closed.

### 5.2 Sidebar

288 px wide, or a rail of 52 px that shows how many filters are active and opens on them. Its header is 60 px
high and holds the tabs **Filters**, **Columns** and **Views** (`filters/PanelTabs.tsx`) and the button that hides it.

- A dot of 6 px marks a tab in which something is set: a filter, or columns other than the usual ones. The tab's name
  says the same to screen readers ("Filters, 3 active filters"). *Views* has no dot; the open view is a chip (5.3).
- The tab is remembered. *Views* is absent for users who may not see any.

**Columns** has a checkbox for each column and a reset button. Their weight does not change when ticked, unlike in the
filters, because most of them are. The order is changed in the grid, by dragging a header, and a line says so.

**Views** starts with "Save current view". Below it, one row per view (40 px, on phones 48 px):

- Bookmark, name on up to two lines, and in a second line what is special: "Opens at start", "Shared" (somebody else's),
  "Partly shown". A click opens it, and the menu at the end has what the user may do. "Open at start" or "Do not open at
  start" is in it for everyone.
- The open view has a filled bookmark, bold text and a tint of the primary colour. What is to be said about it stands
  under its name, not in a dialog: that the list differs, with Update and Reset, and why it is only partly shown,
  with a link to Paperless-ngx.

**Filters** starts with a line with the number of active filters and "Clear all".

Sections in order: Inbox, Recently added, Tags, Correspondent, Document type, Storage path, Created, Added. Each can be collapsed,
and has a button to clear it while it is active.

- A list shows the first 8 entries and everything that is ticked, then "Show all". Longer lists have
  a search field.
- The number beside an entry is the number of documents in the whole archive, not in the current
  result.
- **Storage path is a tree** (`StoragePathTree.tsx`), unless the `account_tree` button in the header of its section
  turns it into a plain list of full names. A folder has an arrow (24 px, on phones 44 px), a checkbox with three states, a
  folder icon and the sum of what is in it. Each level moves in by `layout.treeIndent`. Entries without an
  arrow keep its room, so that the checkboxes of one level are in one line.
  - Ticking a folder ticks all storage paths below it; a click on a half ticked one ticks the rest.
  - A folder that is a storage path itself has a first entry in italics: "Directly in Home".
  - A half ticked folder opens by itself. It stays open when the rest is ticked: nothing vanishes under the
    pointer.
  - A search opens the way to each match. A folder then stands for what the search shows of it: count, tick and
    state are of the matches only. A folder that matches itself is there with everything in it.
- **Tags are a tree too** while one has a parent (`TagTree.tsx`), with the same arrows, indents, button and search. Each has
  a dot in its colour and a tick of its own with two states: ticking a parent finds what is below it anyway. The way to
  a ticked tag opens by itself.
- Tags have three modes: any of, all of, none of. Changing the mode keeps the ticked tags.
- Dates have a From and To field and quick ranges: this month, last 3 months, this year, last year.
- **Recently added** has three periods: 1 day, 7 days, 30 days. A period and a date under Added take each other's place, so
  that there is one limit at a time.
- Quick ranges and periods are the same chip (`ChoiceChip.tsx`): 26 px high, on phones 44 px, and filled in the primary colour
  while it is active. A second tap on it clears it.
- A filter applies at once. There is no Apply button.
- Sections the user may not see are left out.

### 5.3 Active filters

The open view comes first, with a bookmark, its name and "· changed" where the list differs. Its button leaves the
view and keeps the filters.

One chip per filter above the grid, each with a remove button, and "Clear all" at the end, which leaves the view too. A date
range is one chip, and so is a whole folder of storage paths while they are shown as folders. A search is not a chip, because its field shows it. The chip itself is text, not a
control; only its button is one. Chips are 28 px high; on phones they are 36 px high on one line that
scrolls sideways, and the button's touch area reaches out of the chip to 44 × 44 px.

### 5.4 Rows and columns

- Rows are 44 px high, the header 40 px. Text is 13.5 px, header text 12.5 px. Cells have 12 px of
  padding at the sides.
- The frame has a border and a radius of 12 px.
- A row is one line. Text that does not fit ends in "…" and has a tooltip.
- An empty cell is empty: no dash, no "None".
- **File type** is the first column: an icon (PDF, picture, other) under an icon, 44 px wide at first and not
  sortable. Its name is the tooltip and the accessible name. In a wider column it stands beside the icon, but only
  when all of it fits: a cut-off "PDF doc…" says less than the icon.
- `Title` is the widest column and takes the remaining room (at least 260 px). `Modified`,
  `File name` and `Storage path` are hidden by default.
- The columns of dates are 120 px wide at first, and wider in a language whose dates need it, such as Chinese (131 px).
- **Every column can be resized**, up to 2000 px, and a double click on its edge fits it to its content. The title goes
  down to 120 px by its own edge; the edge of another column leaves it at least 260 px. A width is remembered; *Reset columns* forgets them all. After a column was resized, the title does not take
  up the slack at once: the edge stays where it was let go. The checkboxes are not a column in this sense.
- **Tags** are chips in their own colour. As many as fit are shown, then "+2", whose tooltip names the
  rest.
- Pointing at a title or its eye for 450 ms shows a thumbnail, 220 px wide. It is an extra: nothing depends on
  it, and it does not exist on touch screens. From the title it stands beside the mouse. From the eye it is below the
  row, or above it near the end of the window, so that the title can still be read. A click puts it away until
  the mouse has left the cell.
- **The eye** before the title shows the document in the preview panel (5.8), and closes the panel when
  it is the one shown. It is 28 px large with a wider hit area, `text.secondary`, and in the primary colour
  while pressed. Its tooltip is for the keyboard. The mouse gets it only while the panel is open and there are no
  thumbnails: never both. Phone rows have none: a tap there
  opens the document on its preview.
- **Remove from inbox** is a column of its own at the right edge, 44 px wide, with an `inbox` icon as its header. It is there
  while the list is filtered on the inbox: by the switch, or by an inbox tag under "Any of" or "All of", as in a saved view.
  - A green `outbox` button (4.4) of 28 px, without a fill; only the pointer or the keyboard focus gives it a light green ground. A row has none
    when its document is not in the inbox or may not be changed. A small spinner takes its place while the change is on its way.
  - It is pinned: the other columns scroll below it, with a divider between them.
  - The Columns panel does not list it, and it cannot be moved, resized or sorted by. The filter decides, and a column that is
    ticked but not there would need an explanation.
  - The row leaves the list, and a message offers *Undo*. After a key, the focus goes to the button of the row that takes its place,
    so that Enter works through the inbox. After a click it goes to a cell: a button that has the focus without a ring would react to a
    stray key.
  - Phone rows have none. There the button is on the document's page, and *Out of inbox* in the bar for a selection.
- A click on a row opens the document; while the preview panel is open, it shows the document there
  instead. Enter always opens it. A click beside the checkbox selects, since it was most likely
  aimed at the box.

### 5.5 Group headers

A header row has a checkbox, a chevron, the label and the count, in this order. It is 40 px high (44
on phones) on the page background, so that it stands back from the rows.

- The label is a pill in the tag's own colour, or a categorical colour for other groups.
- The group without a value comes first, in italics and without a colour: "No tags". Only among nested groups
  it comes last, like loose files below the folders in a file manager.
- The header of the group you are in stays at the top while scrolling, and the next one pushes it
  out.
- A click anywhere on the header, except on the checkbox, expands or collapses it. With the keyboard, Left
  collapses and Right expands.

**Nested groups** are the storage paths ("Show as folders") and the tags ("Show nested"), both on by default. Folders have
an icon, open or closed, and a neutral bold label in place of the pill: place and icon say what it is, and one colour per
level would mean nothing. Tags keep the pill in their own colour. All else is the same for both.

- The header moves in by `layout.treeIndent` per level, for at most `max` levels. **Its documents stand one step further
  in than the header**, at the last of these levels too: eye and title, on a phone thumbnail and text. The
  checkboxes and all other columns stay in their place. "No storage path" and "No tags" follow the same rule.
- Where the user has made the title too narrow for the step, the step gives way, not the eye.
- Flat groups have no levels, and their documents are not moved in.
- In a folder its own documents come first, then the folders in it. The count is of all documents below.
- Once the pinned header has left its place, it says where you are: "Finance › Bank". On phones it names the
  last two levels, with "…" for those above.
- The switch is in the Group by menu under its axis, with one line on what it does. On phones it is in the
  view options, while grouped by storage path or tags. "Show nested" is only there while a tag has a parent.
- A document is under the deepest tags it has, once in each branch, and not under their parents as well.

### 5.6 Bulk actions

From the first selected document a bar floats 16 px above the lower edge of the grid: number
selected, Out of inbox, Tags, Correspondent, Type, Storage path, Delete, clear selection. Up to 757 px of room its buttons have
icons only, up to 907 px while *Out of inbox* is among them (`bulk/barWidths.ts`). On phones it is docked at the bottom, with actions at least 48 px high and as wide as their words need.

- The list gets extra room at its end, so that the bar never covers the last row for good.
- A message appears 8 px above the bar while the bar is there, on a phone too, so that it never hides the count and the
  actions (`messagesAbove`; `e2e/documents.spec.ts`).
- Actions the user may not perform are missing.
- **Out of inbox** (`outbox`) takes the inbox tags off those of the selected documents that have one. It is there while one of
  them is in the inbox. It is shorter than *Remove from inbox* because six actions share the bar on a phone, and not
  called "Done", which reads as "finish selecting" beside a selection. The message counts only
  the documents that were in the inbox, and names the tags below an inbox tag that went along. These documents leave the
  selection, the others stay in it.
- *Out of inbox* is in `success.main` and *Delete* in `error.main`, icon and label; the others have the text's colour.
- Only Delete asks for confirmation. *Out of inbox* starts at once: there is nothing to choose, and the tag can be given back.
  The others open a dialog anyway, to choose a value. While a change is on its way, the actions are disabled, and *Out of
  inbox* shows its own with a spinner: Paperless-ngx may take up to a minute, and no dialog is there to show it.

### 5.7 States of the list

| State | What is shown |
| --- | --- |
| First load | Skeleton rows in the shape of the real ones |
| Loading more, refreshing | A 2 px progress line at the top edge |
| New filters | The old rows at 55 % opacity until the answer arrives |
| No match | "No documents match", with "Clear search and filters" |
| Empty archive | An invitation to upload, if the user may |
| Failed | What went wrong and "Try again" |
| Broke off in the middle | The rows that arrived, and "The list is not complete" |
| Longer than the limit (10,000 by default), not grouped | The first page, and more as the end comes near, with the 2 px progress line while it loads. The count reads "Loaded 500 of 24,310" |
| Longer than the limit, grouped | The first 10,000 (by default), grouped, and a notice that the others are not in it |
| A sort such a long list cannot have | The order of the server without an arrow in the header, and a notice that says which order it is |

### 5.8 Preview panel

`PreviewPanel.tsx`. A document beside the list it was picked from.

- It slides in from the right over the whole height of the window. There is no backdrop and no focus
  trap; the grid keeps its width and stays in use.
- It lies over the end of the app bar, so Upload, the theme switch and the user menu are out of reach of the mouse
  until it closes. Dialogs, menus, tooltips and messages are above it, and so is the panel with the uploads.
- A left border and the shadow of a modal drawer lift it. The border does the work in the dark theme.
- Header: title on up to two lines; Analyse again, Remove from inbox, Previous, Next, Open, Close; below them the details. The row gives all of it
  at once; what the server says a moment later takes its place, since the list may be hours old.
  Previous and Next follow the order on screen and are disabled at its ends.
- **Remove from inbox** is a round green `outbox` button (4.4), as large as the others, for a document that is in the inbox and
  may be changed. Its tooltip and accessible name are the words of the button on the document page.
  While the document is on its way, a spinner takes the place of the icon, in the same size and colour, and a press does nothing. Then the panel
  shows the next document of the inbox, as the document page does, with the focus still on the button and *Undo* in the message. After the last one it stays
  on that document, and the focus goes to Next, or to Open. The button is the first of the row, so that the others do not move when it goes.
- **Analyse again** (4.4) is before it, if `RESCAN_TAG` is set, with *Undo* in the message. "Waiting for analysis" stands below the title, as
  the row of buttons has no room for words.
- **Details, to be edited in place**: tags as chips, each with its own × and a dashed "Add tag" after the last, then
  correspondent, type, storage path and date as small fields, two in a row. The title has a pencil; a click, Enter or
  F2 turns it into a field. Everything that can be changed looks like it, without pointing at it first.
- The arrow beside the tags folds the details into one line, "correspondent · type · date · storage path", and gives
  the file their height. The choice is remembered. Until there is one, they are open, and folded below `md`,
  where the panel covers most of the list.
- Keep the details below 200 px for a usual document. Beyond four rows the tags scroll.
- Who may not change the document sees that line and plain chips: no ×, no pencil, no arrow.
- Body: the same preview as in the open document.
- **It follows the row** you click or reach with the arrow keys. A double click, Enter and *Open* open the
  document, and closing that leads back to the list with the panel as it was.
- The title changes at once, the file 150 ms later, so that going through the rows does not download each one.
- The row shown has a primary tint and a bar of 3 px at its left edge. The bar tells it from a selected
  row, whose tint is much the same. Under several tags it is marked in each group.
- The bulk bar moves into the part of the grid that is free. With less than 461 px there, or 505 px while it
  has *Out of inbox*, it floats over the panel, which keeps room for it at its lower edge.
- An open document takes its place. Going back shows it again as it was, page and zoom included.
- Escape closes the panel; in a field or an open picker it only closes or restores that. When another filter takes the
  document out of the list, the panel closes too. When an edit in the panel does, it stays. Previous and Next
  then go on from where the document was, also when the edit has only moved its row.

---

## 6. Other pages

### 6.1 Document

| Width of the page | Layout |
| --- | --- |
| From 760 px | Preview on the left; panel with the tabs Details and Text on the right, 340 px wide, 380 px from a screen width of 900 px |
| Below 760 px | One column with the tabs Preview, Details and Text |
| Phone | The same, over the whole screen; the app's bars are covered |

- Header: Back, title with correspondent and date below, Download (outlined; a menu when there is an
  original beside the archived version), Open in Paperless-ngx, Delete. The title has one line, two
  on phones, where the actions move into a menu.
- **The bar below the details** (on a phone, below every tab) is there while something is to be saved, or the document is in
  the inbox. It says which in words:

  | State | Text | Buttons |
  | --- | --- | --- |
  | Something changed, in the inbox or not | "Unsaved changes" | Discard, **Save** |
  | In the inbox, nothing changed | "In the inbox" | **Remove from inbox** |
  | Not in the inbox, nothing changed | — | No bar |

  With `RESCAN_TAG`, *Analyse again* or "Waiting for analysis" (4.4) is before *Remove from inbox* while nothing is changed, and the bar is
  there without the inbox too. It is the round button without words, so that the bar is one row on a phone, also at 360 px,
  and on a desktop. Below `md` (900 px), the column beside the file is narrower, and the text goes above. "Waiting for
  analysis" needs its words, so the text of the bar may go above.

  The button in bold is the `contained` one. There is one at a time: an edit is saved first, and then
  *Remove from inbox* is back. That one (`outbox`, a green pill, see 4.4) takes the document out of the inbox and opens the next
  one that is in the inbox and may be changed: the next below it in the list, else the first from the top, else the list. A document that is still in the inbox afterwards, because of a tag it has, stays open with a message. *Save*
  leaves the document in the inbox and open. The text stands beside the buttons on one line, also at 360 px, and
  the label of a button does not wrap (`e2e/documents.spec.ts`); where there is no room for the whole text, it goes above them. The bar has the padding of the form
  above it, so that their edges are in line.
- Without the permission to change, the same details are shown as text, not as disabled fields.
- Preview: the page fits the width at first, up to 1100 px. The zoom goes from 25 % to 500 %, by
  button, Ctrl + wheel or pinch. The controls float in a pill at the bottom.
- *Rotate left* and *Rotate right* end that pill for a PDF that the user may turn. While Paperless-ngx is at work, the one that was
  pressed has a spinner in place of its icon, both are `aria-disabled`, and the old page stays until the turned one is there. On a phone the pill then says "1 / 12" and leaves out
  the percentage, or it would be wider than the screen.
- A file that cannot be shown gets an explanation and a Download button in place of the preview.

### 6.2 Upload

- Three ways in: the button, dropping files anywhere in the window, and the camera on phones. In the native app, where the
  device can scan, the scanner is a fourth.
- *Scan* (`document_scanner`) stands after *Choose files* and before *Take a photo*, outlined like that one, also on an iPad, where there
  is no *Take a photo*. It has a spinner in place of its icon while the scanner is open. In a browser and on a Mac it is absent, not
  disabled.
- While files are dragged over the window, an overlay covers it all. There is no small target to
  hit.
- The dialog lists the files first and the optional details below. A title can be given for a single
  file only.
- Progress is in a panel, 360 px wide, at the bottom right; at the bottom left while a document is
  open, because the save bar is on the right. On phones it sits above the navigation. It can be
  collapsed, and closed once everything is done.
- Each file has its own state: waiting, uploading with a percentage, processing, done with a link to
  the document, failed with the reason, or taking longer than usual. Where the percentage is not known, in the
  native app, the text has none and the bar has no end.

### 6.3 Manage

- Four tabs: tags, correspondents, document types, storage paths. On phones the row of tabs scrolls.
- From 600 px a table, below that rows of at least 68 px with two lines, three for a storage path, and a menu.
- The number of documents links to the list, filtered by that entry.
- The dialog for a tag has the 24 swatches, 12 in a row or 6 on phones, a free colour, a preview of
  the chip, and the inbox switch.
- **Nested tags** stand below their parent, moved in by `layout.treeIndent`; a sort is among siblings, and a search keeps
  the way to each match. The dialog has a field for the parent, which offers only what Paperless-ngx accepts. When a tag
  with documents gets a parent, the text below the field says how many documents get which tags.
- **Tree lines** (`TreeLines.tsx`) join what is nested to what it is in, for tags and storage paths. They are drawn inside
  the indent, so that nothing moves for them: 1 px, in `text.disabled`, since `divider` is lost among the lines between the
  rows. They turn into a row at the middle of its first line of text and meet from row to row. A screen reader gets
  "in Finance" instead.
- **Storage paths stand in their folders**, with the `folder` icon. A folder that is no storage path itself says "Folder
  only" where the template would be, and counts the documents of all it holds. Row actions keep the full name in their
  label ("Edit Finance/Bank"). Every row offers *New storage path here*, a mere folder *Rename folder*, and no *Delete*.
- Their dialog has *Folder* above *Name*: free text with the folders there are. The text below says what the full name will
  be, how many storage paths inside go along, and which stay because the user may not change them.
- Renaming many can stop halfway. The message then says how many were renamed, where it stopped, and why.
- A storage path shows its template under the name, in `fontFamilyMono` and on one line. Its dialog has a field
  of several lines for the template, with the usual placeholders listed below. What the server says against a
  template stands at the field.
- Deleting says how many documents carry the entry, and that the documents themselves stay. For a storage path
  it adds that their files move to the default location; for a tag it names the tags below, which are deleted too.
  Storage paths inside the one that is deleted are named as well: they are kept.

### 6.4 Settings

Sections in one column of at most 760 px: Appearance (light, dark, system), Language, Install app,
About, Session. *Install app* is there only where installing is possible: a button if the browser offers
it, the two steps in words on iOS.

### 6.5 Sign-in

A card of at most 420 px in the middle of the page. Password or API token; the field for a one-time
code appears only once the server has asked for it.

- **Single sign-on comes last and is `outlined`**, below a `Divider` with "or". The form keeps the one `contained` button, and
  Enter. Both are `large` and as wide as the card. The button is there only when the gateway names a provider; nothing holds
  its place before.
- While one way of signing in is under way, the buttons of both are disabled, and the one that was pressed shows the
  spinner.
- **One message at a time, in an `Alert` above the fields**: the error of this attempt, or else how a single sign-on ended,
  or else that the session has ended. A sign-on that was cancelled is `info`, one that went wrong `error`. Each says what to
  do next, and if somebody else has to do it, who.

---

## 7. Phone

Breakpoints are MUI's: **phone** below 600 px (`useIsPhone`), **compact** below 900 px
(`useIsCompact`). Use these hooks when the structure differs and `sx={{ px: { xs: 2, sm: 3 } }}` when
only a value does. Components that sit in a panel go by their own width.

- **Every control is at least 44 × 44 px** (`layout.touchTarget`). The theme does this for buttons and
  icon buttons. Where a control has to look smaller, extend its touch area with a pseudo-element.
- **Nothing depends on hover.** What a tooltip or thumbnail shows is also available otherwise.
- **Document row**: thumbnail of 46 × 60 px, title in 15 px on up to two lines, correspondent and date
  in the second line, then tags. At least 76 px high.
- **Selection mode** starts with a long press (450 ms) or from the view sheet. A tap then selects, and
  the bulk bar replaces the bottom of the list. Each thumbnail, dimmed, carries a circle of 22 px: a ring, or for a selected
  document the same circle filled in the primary colour, with a check (`PhoneRow.test.tsx`). It ends with the close
  button of the bar or after an action.
- **Bottom sheets** (`frontend/src/features/documents/BottomSheet.tsx`) replace menus and the sidebar:
  up to 88 % of the screen, 16 px radius at the top, a header of 56 px with title and close button.
- The filter sheet applies at once, and its footer button names the result: "Show 27 documents".
- It has the tabs Filters and Views; phone rows have no columns. Each fills half of the width. The sheet has its
  full height in both, so that the tabs stay where they are. The footer belongs to Filters; opening a view closes the sheet.
- Group, sort, select and refresh are in one view sheet behind one button.
- **Pulling down refreshes** the document list and Manage (`PullToRefresh` in `frontend/src/components/`): the shell
  turns the browser's own gesture off, and an installed app has no reload button. A round mark of 40 px comes down with
  the finger, at half its speed, and turns to the primary colour once letting go refreshes (64 px). It stays, spinning,
  until the work is over. Only on the list itself and from its top, and never as the only way: the view sheet has
  Refresh, and Manage loads a list again with every visit of its tab.
- One floating button at most. It disappears where it would cover something.

---

## 8. Motion

- Motion explains where something came from. It never decorates and never delays.
- Use `motion.fast` and `motion.standard`, or `theme.transitions.create()`.
- Rows of the grid are not animated: with thousands of rows, sorting would look like noise.
- `prefers-reduced-motion` turns off animations and transitions globally, in the theme. Do not
  override it, and never make a state visible through motion alone.

---

## 9. Status, loading, empty, error

| Situation | Use |
| --- | --- |
| A page or panel loads for the first time | `LoadingState`, or a skeleton where the shape is known |
| It loads again | Keep the content, show a thin progress line |
| It loads again because it was pulled down | Keep the content; the mark of `PullToRefresh` spins |
| Nothing there | `EmptyState`: icon, title, one sentence, one action |
| Loading failed | `ErrorState` in place of the content, with "Try again" |
| An action failed | `notify.apiError()`; in a form, at the field |
| A change was saved | `notify.success()`, a few words, no dialog |
| The app crashed | `CrashScreen`, by itself |

Texts are short sentences for people, not for developers: what happened, then what to do. No
internal codes, no exclamation marks. Labels are in sentence case.

---

## 10. Icons

- Material Symbols (outlined, weight 400) through `MaterialSymbol`, never as text or
  emoji. The icons are bundled as SVG paths; there is no icon font to load.
- To add one: name in `frontend/scripts/icon-names.json`, `npm run gen:icons`, commit both files.
  `frontend/src/components/icons.test.tsx` fails when they differ.
- Outlined is the normal form. The filled form (`-fill`) means "active" in the navigation.
- One meaning per icon in the whole app. Check the list before you add one.
- Icons are hidden from screen readers. A button that has only an icon needs an `aria-label`.

---

## 11. Accessibility

- **Contrast** of at least 4.5:1 for text in both themes.
- **Keyboard**: everything works without a mouse. Focus is a ring of 2 px in the primary colour, 2 px
  away; never remove it without a replacement. In the grid, Enter opens a document or toggles a
  group, Left and Right collapse and expand it, and the space bar selects.
- **Focus moves with the content**: into a dialog or document when it opens, back to where it came
  from when it closes. What is covered is `inert`.
- **Names**: every control has a visible label or an `aria-label` from the translations. Names in rows
  include the object: "Remove filter Invoice", not "Remove".
- **Structure**: one `h1` per page, landmarks for navigation and content, native elements before
  roles.
- **Announcements**: counts and progress are `role="status"`. Messages are announced by the
  notification itself; do not add a second live region.
- **Zoom**: the page can be zoomed. Do not disable it in the viewport tag.

---

## 12. Do and don't

| Do | Don't |
| --- | --- |
| `color: "text.secondary"` | A hex value or `grey[600]` |
| `inkOn(tag.color)` | White text on every tag |
| `iconSize.md` | `size={19}` |
| `can("change_document") && <Button …>` | A disabled button without a reason |
| Keep old rows while new ones load | A spinner in place of the list |
| "Delete 3 documents?" / "Delete" | "Are you sure?" / "Yes" |
| A sheet on phones | A menu with 30 px rows |
| `t("bulk.selected", { count })` | `count + " selected"` |
| A border between surfaces | A shadow to separate them in the dark theme |
| Look at 390 px and 1280 px, light and dark | Only your own screen |

---

## 13. Adding a token

1. Check that no existing token fits. A value used once is not a token.
2. Add it to its group in `frontend/src/theme/tokens.ts`, with a comment on its use. A colour that
   appears on a theme surface needs a light and a dark value.
3. If MUI components should follow it, wire it up in `frontend/src/theme/index.ts`.
4. For a colour with text on it, or used as text, extend `frontend/src/theme/theme.test.ts`.
5. Add it to the table in section 2.

---

## 14. Related files

| File | Contents |
| --- | --- |
| `frontend/src/theme/tokens.ts` | All tokens |
| `frontend/src/theme/index.ts` | `buildTheme(mode)`, component defaults |
| `frontend/src/lib/color.ts` | `inkOn`, `washOn`, `contrastRatio` |
| `frontend/src/lib/agGridSetup.ts` | Grid themes for light and dark |
| `frontend/src/hooks/useViewport.ts` | `useIsPhone`, `useIsCompact` |
| `frontend/src/hooks/useThemeMode.ts` | Light, dark or system |
| `frontend/src/components/` | `ResponsiveDialog`, `ConfirmDialog`, `EmptyState`, `ErrorState`, `LoadingState`, `PageBody`, `PageHeader`, `PullToRefresh`, `TagChip`, `TagChips`, pickers |
| `frontend/src/layouts/AppLayout.tsx` | Shell |
