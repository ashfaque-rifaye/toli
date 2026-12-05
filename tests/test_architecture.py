"""The Architecture screen lists every part, with a live check and no secrets."""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_architecture_lists_every_layer_and_flow():
    a = client.get("/api/architecture").json()
    ids = {c["id"] for c in a["components"]}
    assert {l["id"] for l in a["layers"]} == {c["layer"] for c in a["components"]}
    assert {"cloud_run", "firestore", "storage", "secrets", "vertex", "gemini_live", "orchestrator", "credit", "vision_agent", "engine", "upi", "audit"} <= ids
    assert all(f["from"] in ids and f["to"] in ids for f in a["flow"])
    assert a["count"]["planned"] >= 1 and a["count"]["mocked"] >= 1
    assert a["components"][[c["id"] for c in a["components"]].index("firestore")]["check"]["note"]
    text = str(a)
    assert "key=" not in text and "AIza" not in text
