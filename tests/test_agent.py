from fastapi.testclient import TestClient

from app.main import app

c = TestClient(app)


def ask(text: str) -> dict:
    r = c.post("/api/agent", json={"messages": [{"role": "user", "text": text}]})
    assert r.status_code == 200, r.text
    return r.json()


def test_agent_finds_tolis():
    body = ask("What Tolis are live?")
    assert body["steps"][0]["tool"] == "find_tolis"
    assert body["cards"][0]["kind"] == "pools"


def test_agent_never_joins_by_itself():
    body = ask("Mujhe Creta automatic chahiye Pune mein 20 lakh tak")
    assert body["steps"][0]["tool"] == "draft_want"
    assert body["proposal"]["action"] == "join_toli"  # the UI asks the person to confirm


def test_agent_explains_offers():
    body = ask("Which dealer has the best offer?")
    assert body["cards"][0]["kind"] == "offers"
