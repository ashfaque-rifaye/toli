"""Runtime configuration. Nothing here is secret: identity comes from the Cloud Run service account
(or ADC / impersonation locally), never from API keys. Mirrors Project Tesselle's setup."""

import os


def _load_dotenv() -> None:
    """Load toli/.env (git-ignored) without overriding variables that are already set."""
    path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env")
    if not os.path.isfile(path):
        return
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip())


_load_dotenv()

# Free-tier AI Studio key: tried FIRST for every call. Vertex AI (billed) is used only when the
# key is missing, rate-limited or out of quota.
STUDIO_API_KEY = os.environ.get("GEMINI_API_KEY", "")
# Development default: ai-pro-developer (Vertex AI enabled, credit coverage verified in Tesselle's
# GCP_SETUP.md). Override with a dedicated Toli project before deploying.
PROJECT = os.environ.get("GOOGLE_CLOUD_PROJECT", "ai-pro-developer")
# Cloud Run / Firestore / Storage region. Mumbai, because the users and dealers are in India.
REGION = os.environ.get("TOLI_REGION", "asia-south1")

# Gemini is always reached through Vertex AI (aiplatform.googleapis.com) so usage bills to the
# project's billing account and its credits. AI Studio keys are never used (not covered by credits).
GEMINI_LOCATION = os.environ.get("TOLI_GEMINI_LOCATION", "global")
MODEL_REASONING = os.environ.get("TOLI_MODEL", "gemini-3.8-flash")
# Fast model: structuring and automatic fallback when the primary is slow or rate-limited.
MODEL_FAST = os.environ.get("TOLI_FAST_MODEL", "gemini-3.5-flash-lite")
FAST_LOCATION = os.environ.get("TOLI_FAST_LOCATION", "global")
MODEL_LIVE = os.environ.get("TOLI_LIVE_MODEL", "gemini-live-2.5-flash-native-audio")

# Local development only: impersonate the production service account so local runs use the same
# identity and permissions as Cloud Run.
IMPERSONATE = os.environ.get("TOLI_IMPERSONATE")

# Cost guards for credits.
DAILY_LLM_CALL_CAP = int(os.environ.get("TOLI_DAILY_LLM_CAP", "300"))
MAX_UPLOAD_BYTES = 6 * 1024 * 1024

# "mock" = no model calls at all (UI work, tests, offline demo). "vertex" = real calls.
AI_MODE = os.environ.get("TOLI_AI_MODE", "vertex")
# ADK agents plan with Gemini ("gemini") or with the code planner ("scripted": no model calls).
ADK_PLANNER = os.environ.get("TOLI_ADK_PLANNER", "gemini")

POOL_MIN_MEMBERS = int(os.environ.get("TOLI_POOL_MIN", "5"))
DATA_DIR = os.environ.get("TOLI_DATA_DIR", os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data"))
STATIC_DIR = os.environ.get(
    "TOLI_STATIC_DIR",
    os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web", "dist"),
)
