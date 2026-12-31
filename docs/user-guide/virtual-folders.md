---
description: Name your storage paths with a slash and Simple Paperless shows them as virtual folders inside each other.
---

# Storage paths as virtual folders

In Paperless-ngx, storage paths are a plain list: each has a name, and a template that decides where the
files are kept. This app shows them as virtual folders inside each other. They come from the **names**:

| Storage path | Shown as |
| --- | --- |
| `Finance/Bank`, `Finance/Taxes` | *Bank* and *Taxes* in *Finance* |
| `Home`, `Home/Utilities` | *Utilities* in *Home*, next to the documents that are directly in *Home* |
| `Car` | *Car*, at the top |

![Documents grouped by storage path, shown as virtual folders inside each other: Taxes in Finance is open, with 2024 and 2025 inside it and Receipts inside 2025, each with its documents indented below it; the filter sidebar has the same tree](../screenshots/storage-paths.png)

So name your storage paths with a `/` wherever you want a virtual folder. You find them in the storage path filter, and
in the list when you choose *Group by → Storage path*; on a phone, *Group by* is behind the sliders icon. Ticking a
virtual folder in the filter selects everything in it; while you search there, everything you see in it. If you prefer a
plain list with the full names, turn off *Show as folders* under *Group by*, or with the button in the header of
the filter.

*Manage → Storage paths* has the same virtual folders. There you choose the one a storage path is in, add a new
storage path to one, and rename or move a whole virtual folder. That renames every storage path in it, one after the
other, since Paperless-ngx has nothing of the kind to rename. If one fails, the app stops, and says how many were
renamed and where it stopped; those after it are still in the old place. Storage paths you may not change stay where they are, and the dialog names them
before you save.

Virtual folders are only a view of this app. They say nothing about the folders on the disk of your server, which
follow the template, and turning them on or off moves no file. Paperless-ngx does move files when you give a
document another storage path, or change the template; renaming a virtual folder changes neither.
