import os
import tempfile

os.environ["TOLI_AI_MODE"] = "mock"
os.environ["TOLI_STORE"] = "json"
os.environ["TOLI_DESK_STORE"] = "json"
os.environ["TOLI_PROOF_BUCKET"] = ""
os.environ["TOLI_DATA_DIR"] = tempfile.mkdtemp(prefix="toli-test-")
os.environ["TOLI_A2A_TRANSPORT"] = "asgi"  # A2A calls go through the app in-process during tests

# Real provider keys from a developer's .env must never reach tests (tests would dial or message for real).
import pytest  # noqa: E402


@pytest.fixture(autouse=True)
def _no_real_provider_keys(monkeypatch):
    for k in list(os.environ):
        if k.startswith(("TWILIO_", "WHATSAPP_", "PLIVO_", "EXOTEL_")) or k in ("TOLI_WHATSAPP", "TOLI_TELEPHONY", "CALL_ONLY_TO"):
            monkeypatch.delenv(k, raising=False)
