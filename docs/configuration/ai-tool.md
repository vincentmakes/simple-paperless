---
description: Set up the button that has an AI tool such as Paperless-AI analyse a document again.
---

# Analyse again with an AI tool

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
