---
description: The way of a paper from the scanner through Paperless-ngx and an AI tool to your inbox, and how to work through it.
---

# From the scanner to the archive

A common way to work with Paperless-ngx, and the place of this app in it:

![Five steps from left to right. Without you: 1, the scanner saves the paper as a file in a network folder; 2, Paperless-ngx takes it in, reads the text and adds the inbox tag and the tag the AI tool waits for; 3, Paperless-AI fills in title, correspondent, type and tags and takes its own tag off. You, in Simple Paperless: 4, check and correct the document, or send it back with Analyse again; 5, remove it from the inbox. Below each step the same document as it is in Paperless-ngx then: first without details and with both tags, at the end with its details and without the inbox tag](../workflow.png)

The first three steps happen without you. They are set up in Paperless-ngx, which watches the folder and gives new
documents their tags, and in the AI tool, here [Paperless-AI](https://github.com/clusterzx/paperless-ai). The tools do not
talk to each other: a tag on the document hands it from one to the next, and the document stays in Paperless-ngx all the time.

This app is for the last two: [working through the inbox](#working-through-the-inbox), and
[Analyse again](../configuration/ai-tool.md) for a document the AI tool got wrong. It works the same without an AI tool;
there is then more to fill in by hand.

## Working through the inbox

Paperless-ngx puts its inbox tags on new documents. Filter the list by *Inbox*, open the first document, correct what is
wrong and *Save*, then press **Remove from inbox**: that opens the next document of the list that is in the inbox and that you may change. After the last one it goes on with
the first from the top, and when the list shows no other, it returns to the list. So it works without the filter too. While there
are unsaved changes, only *Save* is offered; it keeps the document in the inbox. The quick preview has the same as a round green button:
it goes on to the next document as well, stays on the last one, and *Undo* puts back the one you have just removed.
On a larger screen, each row of a list filtered on the inbox has such a button at its right edge as well, for documents that need no more than a look at the row.
With the keyboard, Enter goes from one button to the next.
For selected documents, *Out of inbox* in the bar does the same without opening any. Tags inside an inbox tag are removed with it, and the app names them.

![Preview of an invoice in a panel on the right, with its title, tags and details to edit above the file, beside the document list](../screenshots/quick-preview.png)
