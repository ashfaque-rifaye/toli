"""Delivery photos go to Cloud Storage (private bucket, asia-south1), as in the solution architecture.

Uses the Cloud Storage JSON API through google-auth (already a dependency), so no extra client library.
Set TOLI_PROOF_BUCKET to turn it on; empty means photos are checked but not kept (tests, offline)."""

from __future__ import annotations

import os
import time
import urllib.parse

from .. import config


def bucket() -> str:
    return os.environ.get("TOLI_PROOF_BUCKET", "")


def save(order_id: str, data: bytes, content_type: str) -> str | None:
    """Upload the photo; return its gs:// URI, or None when storage is off or the upload fails."""
    b = bucket()
    if not b:
        return None
    from google.auth.transport.requests import AuthorizedSession

    from .. import identity

    ext = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}.get(content_type, "bin")
    name = f"proof/{order_id}/{time.strftime('%Y%m%dT%H%M%S')}.{ext}"
    creds = identity.credentials()
    if creds is None:
        import google.auth

        creds, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/devstorage.read_write"])
    url = f"https://storage.googleapis.com/upload/storage/v1/b/{b}/o?uploadType=media&name={urllib.parse.quote(name, safe='')}"
    try:
        r = AuthorizedSession(creds).post(url, data=data, headers={"Content-Type": content_type,
                                                                     "x-goog-user-project": config.PROJECT}, timeout=30)
        r.raise_for_status()
    except Exception:  # noqa: BLE001 - keeping the photo must never block the proof check
        return None
    return f"gs://{b}/{name}"
