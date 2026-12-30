from __future__ import annotations

import datetime as dt
from typing import Annotated

from fastapi import APIRouter, Query

from app.core.dependencies import PaperlessDep, PathId
from app.schemas.common import MAX_QUERY_LENGTH, IdList, Ordering
from app.schemas.documents import (
    BulkEdit,
    BulkEditAccepted,
    DeleteDocuments,
    DocumentCounts,
    DocumentDetail,
    DocumentPage,
    DocumentPatch,
    ModifyTags,
    RotateDocument,
    SetCorrespondent,
    SetDocumentType,
)

router = APIRouter(prefix="/documents", tags=["documents"])


@router.get("")
async def list_documents(
    paperless: PaperlessDep,
    page: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=500)] = 250,
    ordering: Annotated[Ordering | None, Query()] = None,
    query: Annotated[str | None, Query(max_length=MAX_QUERY_LENGTH)] = None,
    tags_all: Annotated[IdList | None, Query()] = None,
    tags_any: Annotated[IdList | None, Query()] = None,
    tags_none: Annotated[IdList | None, Query()] = None,
    untagged: bool = False,
    correspondents: Annotated[IdList | None, Query()] = None,
    document_types: Annotated[IdList | None, Query()] = None,
    storage_paths: Annotated[IdList | None, Query()] = None,
    storage_paths_none: Annotated[IdList | None, Query()] = None,
    no_correspondent: bool = False,
    no_document_type: bool = False,
    no_storage_path: bool = False,
    created_from: dt.date | None = None,
    created_to: dt.date | None = None,
    added_from: dt.date | None = None,
    added_to: dt.date | None = None,
    inbox: bool = False,
) -> DocumentPage:
    """A page of the archive. This is the whole translation from the gateway's parameters to
    those of Paperless-ngx; anything else in the query string goes nowhere."""
    query = query.strip() if query else None
    filters = {
        "ordering": _upstream_ordering(ordering, has_query=bool(query)),
        "query": query,
        "tags__id__all": tags_all,
        "tags__id__in": tags_any,
        "tags__id__none": tags_none,
        "is_tagged": "false" if untagged else None,
        "correspondent__id__in": correspondents,
        "correspondent__isnull": "true" if no_correspondent else None,
        "document_type__id__in": document_types,
        "document_type__isnull": "true" if no_document_type else None,
        "storage_path__id__in": storage_paths,
        "storage_path__id__none": storage_paths_none,
        "storage_path__isnull": "true" if no_storage_path else None,
        "created__date__gte": created_from,
        "created__date__lte": created_to,
        "added__date__gte": added_from,
        "added__date__lte": added_to,
        "is_in_inbox": "true" if inbox else None,
    }
    return await paperless.list_documents(
        {name: str(value) for name, value in filters.items() if value},
        page=page,
        page_size=page_size,
    )


def _upstream_ordering(ordering: str | None, *, has_query: bool) -> str | None:
    """Full-text results without an explicit order stay ranked by relevance.

    Without a search the id breaks ties. Many documents share a date, and rows that compare
    equal may come back in a different order for every page, so a client that loads all pages
    would see some documents twice and others never. The search index understands only a single
    sort key, so a search gets exactly what was asked for.
    """
    if has_query:
        return ordering
    return f"{ordering or '-created'},-id"


# Before `/{document_id}`, which would take "counts" for an id.
@router.get("/counts")
async def count_documents(paperless: PaperlessDep) -> DocumentCounts:
    """How many documents of the whole archive have each tag, correspondent, document type and
    storage path. The lists of these carry a count as well, but it includes old versions."""
    return await paperless.count_documents()


@router.post("/bulk-edit")
async def bulk_edit(body: BulkEdit, paperless: PaperlessDep) -> BulkEditAccepted:
    """Change many documents. With a task id in the answer, Paperless-ngx has only queued the
    change: until that task is finished, the documents still show their old values."""
    if isinstance(body, ModifyTags):
        method = "modify_tags"
        parameters = {"add_tags": body.add_tags, "remove_tags": body.remove_tags}
    elif isinstance(body, SetCorrespondent):
        method, parameters = "set_correspondent", {"correspondent": body.correspondent}
    elif isinstance(body, DeleteDocuments):
        method, parameters = "delete", {}
    elif isinstance(body, SetDocumentType):
        method, parameters = "set_document_type", {"document_type": body.document_type}
    else:
        method, parameters = "set_storage_path", {"storage_path": body.storage_path}
    return BulkEditAccepted(task_id=await paperless.bulk_edit(body.documents, method, parameters))


@router.get("/{document_id}")
async def get_document(document_id: PathId, paperless: PaperlessDep) -> DocumentDetail:
    return await paperless.get_document(document_id)


@router.patch("/{document_id}")
async def update_document(
    document_id: PathId, body: DocumentPatch, paperless: PaperlessDep
) -> DocumentDetail:
    changes = body.model_dump(mode="json", exclude_unset=True)
    return await paperless.update_document(document_id, changes)


@router.post("/{document_id}/rotate")
async def rotate_document(
    document_id: PathId, body: RotateDocument, paperless: PaperlessDep
) -> BulkEditAccepted:
    """Turn the pages of a PDF, for everybody. When the task has ended, Paperless-ngx is still
    making the new version of the document: it is there once ``file_version`` has changed."""
    return BulkEditAccepted(task_id=await paperless.rotate_document(document_id, body.degrees))


@router.delete("/{document_id}", status_code=204)
async def delete_document(document_id: PathId, paperless: PaperlessDep) -> None:
    """Paperless-ngx moves the document to its trash."""
    await paperless.delete_document(document_id)
