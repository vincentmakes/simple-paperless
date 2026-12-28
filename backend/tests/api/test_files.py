from __future__ import annotations

import httpx
import pytest

from tests.conftest import assert_error

PDF, PHOTO = "application/pdf", "image/jpeg"


def _first(store, mime_type, *, archived_scan=False):
    return next(
        d
        for d in store.documents.values()
        if d.mime_type == mime_type and d.archived_scan == archived_scan
    )


async def test_preview_of_a_pdf(client, store, upstream):
    document = _first(store, PDF)
    response = await client.get(f"/api/v1/documents/{document.id}/preview")
    assert response.status_code == 200
    assert response.content.startswith(b"%PDF-")
    assert response.headers["content-type"] == PDF
    assert int(response.headers["content-length"]) == len(response.content)
    assert response.headers["content-disposition"].startswith("inline; ")
    assert response.headers["content-security-policy"] == "sandbox"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["cache-control"].startswith("private, max-age=")
    assert response.headers["vary"] == "Cookie"
    assert upstream.last.headers["accept-encoding"] == "identity"


async def test_thumb_is_cached_longer_than_a_preview(client):
    thumb = await client.get("/api/v1/documents/1/thumb")
    preview = await client.get("/api/v1/documents/1/preview")
    assert thumb.headers["content-type"] == "image/webp"
    assert thumb.content[8:12] == b"WEBP"

    def max_age(response):
        return int(response.headers["cache-control"].rpartition("=")[2])

    assert max_age(thumb) > max_age(preview) > 0


async def test_download_is_an_attachment(client, store, upstream):
    document = _first(store, PDF)
    response = await client.get(f"/api/v1/documents/{document.id}/download")
    header = response.headers["content-disposition"]
    assert header.startswith("attachment; ") and document.title.split()[0] in header
    assert "original" not in upstream.last.url.params
    await client.get(f"/api/v1/documents/{document.id}/download", params={"original": "true"})
    assert upstream.last.url.params["original"] == "true"


async def test_photo_may_be_shown(client, store):
    response = await client.get(f"/api/v1/documents/{_first(store, PHOTO).id}/preview")
    assert response.headers["content-type"] == PHOTO
    assert response.headers["content-disposition"].startswith("inline; ")


async def test_scan_with_an_archived_version_is_previewed_as_pdf(client, store):
    url = f"/api/v1/documents/{_first(store, PHOTO, archived_scan=True).id}"
    preview = await client.get(f"{url}/preview")
    assert preview.headers["content-type"] == PDF and preview.content.startswith(b"%PDF-")
    original = await client.get(f"{url}/download", params={"original": "true"})
    assert original.headers["content-type"] == PHOTO


@pytest.mark.parametrize(
    "content_type",
    ["text/html", "TEXT/HTML; charset=utf-8", "image/svg+xml", "text/plain", "application/xml", ""],
)
@pytest.mark.parametrize("variant", ["thumb", "preview", "download"])
async def test_any_other_type_is_a_download(client, upstream, content_type, variant):
    upstream.respond(
        200,
        content=b"<script>alert(1)</script>",
        headers={"Content-Type": content_type, "Content-Disposition": 'inline; filename="x.html"'},
    )
    response = await client.get(f"/api/v1/documents/1/{variant}")
    assert response.headers["content-type"] == "application/octet-stream"
    assert response.headers["content-disposition"].startswith("attachment; ")


async def test_nasty_file_name(client, upstream):
    name = "..%2F..%2Fa%22b%0D%0ASet-Cookie%3A%20x%3D1%20M%C3%A4rz.pdf"
    upstream.respond(
        200,
        content=b"%PDF-",
        headers={
            "Content-Type": PDF,
            "Content-Disposition": f"inline; filename=\"x\"; filename*=utf-8''{name}",
            "Set-Cookie": "sessionid=1",
        },
    )
    response = await client.get("/api/v1/documents/1/preview")
    assert "set-cookie" not in response.headers
    assert response.headers["content-disposition"] == (
        'inline; filename="_.._a_bSet-Cookie_ x=1 Marz.pdf"; '
        "filename*=UTF-8''_.._a_bSet-Cookie_%20x%3D1%20M%C3%A4rz.pdf"
    )


async def test_missing_file_name_gets_a_fallback(client, upstream):
    upstream.respond(200, content=b"%PDF-", headers={"Content-Type": PDF})
    response = await client.get("/api/v1/documents/7/preview")
    assert 'filename="document-7.pdf"' in response.headers["content-disposition"]


async def test_range(client):
    url = "/api/v1/documents/1/preview"
    whole = (await client.get(url)).content
    part = await client.get(url, headers={"Range": "bytes=5-14"})
    assert part.status_code == 206
    assert part.content == whole[5:15]
    assert part.headers["content-range"] == f"bytes 5-14/{len(whole)}"
    assert part.headers["content-length"] == "10"
    assert part.headers["accept-ranges"] == "bytes"
    beyond = await client.get(url, headers={"Range": f"bytes={len(whole)}-"})
    assert beyond.status_code == 416 and beyond.content == b""
    assert beyond.headers["content-range"] == f"bytes */{len(whole)}"


async def test_revalidation(client):
    url = "/api/v1/documents/1/thumb"
    etag = (await client.get(url)).headers["etag"]
    response = await client.get(url, headers={"If-None-Match": etag})
    assert response.status_code == 304 and response.content == b""
    assert response.headers["etag"] == etag
    assert response.headers["cache-control"].startswith("private")


async def test_only_listed_request_headers_go_upstream(client, upstream):
    headers = {"X-Forwarded-For": "1.2.3.4", "Authorization": "Basic x", "Referer": "https://a/"}
    await client.get("/api/v1/documents/1/thumb", headers=headers)
    sent = upstream.last.headers
    assert sent["authorization"].startswith("Token ")
    assert not {"cookie", "x-forwarded-for", "referer", "origin"} & set(sent)


async def test_encoded_upstream_body_is_sent_decoded_without_a_wrong_length(client, upstream):
    import gzip

    data = gzip.compress(b"%PDF-" + b"x" * 500)
    upstream.respond(200, content=data, headers={"Content-Type": PDF, "Content-Encoding": "gzip"})
    response = await client.get("/api/v1/documents/1/preview")
    assert response.content == b"%PDF-" + b"x" * 500
    assert "content-length" not in response.headers
    assert "content-encoding" not in response.headers


async def test_upstream_errors_become_json(client, upstream, store):
    closed = []

    class Stream(httpx.AsyncByteStream):
        async def __aiter__(self):
            yield b"Insufficient permissions"

        async def aclose(self):
            closed.append(True)

    upstream.override = lambda _: httpx.Response(403, stream=Stream())
    assert_error(await client.get("/api/v1/documents/1/preview"), 403, "permission_denied")
    assert closed
    upstream.override = None
    store.trouble = "revoked"
    response = await client.get("/api/v1/documents/1/thumb")
    assert_error(response, 401, "not_authenticated")
    assert "max-age=0" in response.headers["set-cookie"].lower()
