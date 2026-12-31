---
description: How Simple Paperless shows tags inside their parents, and what a change of the hierarchy does to your documents.
---

# Nested tags

In Paperless-ngx a tag can have a parent, up to five levels deep: *Bank* and *Taxes* in *Money*. This app shows them that
way in the list when you choose *Group by → Tags*, in the tag filter, wherever you pick a tag, and in *Manage*, where you
also choose the parent of a tag.

![Documents grouped by nested tags, four levels deep: Tax 2025, which is in Taxes in Money, is open, with its own documents and those of Deductions inside it; the filter beside it shows the same tree](../screenshots/documents-nested-tags.png)

- **A document is listed under the deepest tags it has.** One with *Money* and *Bank* is in *Bank*, inside *Money*, and is
  counted once in *Money*. One with only *Money* is directly in *Money*. If you prefer every tag side by side, turn off
  *Show nested* under *Group by*, or with the button in the header of the filter.
- **Parents come along.** Paperless-ngx gives a document the parents of each of its tags, and takes the tags below away
  when you remove a parent. The app shows this at once and says so; in the quick preview, *Undo* takes all of it back.
- **Giving a tag a parent changes its documents**: all of them get the parent too. **Deleting a tag deletes the tags
  below it.** *Manage* says how many documents and which tags before you confirm.
