"""Google Cloud identity for every client (Vertex AI, Firestore).

On Cloud Run this is the attached service account via the metadata server. Locally it is your gcloud
ADC login, or, with TOLI_IMPERSONATE set, the production service account. No API keys, ever.
"""

from __future__ import annotations

import functools

from . import config


@functools.lru_cache(maxsize=1)
def credentials():
    if not config.IMPERSONATE:
        return None  # Application Default Credentials
    import google.auth
    from google.auth import impersonated_credentials

    source, _ = google.auth.default()
    return impersonated_credentials.Credentials(
        source_credentials=source,
        target_principal=config.IMPERSONATE,
        target_scopes=["https://www.googleapis.com/auth/cloud-platform"],
    )
