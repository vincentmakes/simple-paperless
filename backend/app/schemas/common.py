"""Types shared by the request models."""

from __future__ import annotations

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

# Paperless-ngx keys are 32-bit; a larger number would be a database error upstream.
MAX_ID = 2_147_483_647

Id = Annotated[int, Field(ge=1, le=MAX_ID)]
# 128 characters is the length of these columns in Paperless-ngx.
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)]
# Comma-separated ids, passed on as they are once they match.
MAX_ID_LIST_LENGTH = 4000
IdList = Annotated[
    str, Field(max_length=MAX_ID_LIST_LENGTH, pattern=r"^[0-9]{1,10}(,[0-9]{1,10})*$")
]
MAX_QUERY_LENGTH = 500

# What the document list can be sorted by; a leading "-" means descending.
SORT_FIELDS = (
    "created", "added", "modified", "title", "archive_serial_number",
    "correspondent__name", "document_type__name", "page_count",
)  # fmt: skip
Ordering = Annotated[str, Field(pattern=rf"^-?({'|'.join(SORT_FIELDS)})$")]


class RequestModel(BaseModel):
    """Base of every request body: a field the gateway does not know is an error."""

    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
