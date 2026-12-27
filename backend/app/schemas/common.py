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
IdList = Annotated[str, Field(max_length=4000, pattern=r"^[0-9]{1,10}(,[0-9]{1,10})*$")]


class RequestModel(BaseModel):
    """Base of every request body: a field the gateway does not know is an error."""

    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
