"""WhatsApp channel: webhook handshake, signature, allowlist, desk-agent reply, retries (Meta is faked)."""

import hashlib
import hmac
import json

from fastapi.testclient import TestClient

from app import whatsapp
from app.desk import persist
from app.main import app

client = TestClient(app)
ENV = {"WHATSAPP_TOKEN": "t", "WHATSAPP_PHONE_NUMBER_ID": "123", "WHATSAPP_VERIFY_TOKEN": "open sesame",
       "CALL_ONLY_TO": "98400 12345"}


def setup(monkeypatch, secret: str = ""):
    for k, v in ENV.items():
        monkeypatch.setenv(k, v)
    monkeypatch.delenv("TOLI_WHATSAPP", raising=False)
    monkeypatch.delenv("TOLI_TELEPHONY", raising=False)
    if secret:
        monkeypatch.setenv("WHATSAPP_APP_SECRET", secret)
    else:
        monkeypatch.delenv("WHATSAPP_APP_SECRET", raising=False)
    persist._chats = persist._MemCalls()
    sent: list[dict] = []

    async def fake_graph(path, method="GET", **kw):
        sent.append({"path": path, "method": method, **kw})
        return {"messages": [{"id": f"wamid.{len(sent)}"}]}

    monkeypatch.setattr(whatsapp, "_graph", fake_graph)
    return sent


def hook(msg: dict) -> dict:
    return {"entry": [{"changes": [{"value": {"messages": [msg]}}]}]}


def test_verify_handshake(monkeypatch):
    setup(monkeypatch)
    ok = client.get("/api/whatsapp/webhook", params={"hub.mode": "subscribe", "hub.verify_token": "open sesame", "hub.challenge": "4711"})
    assert ok.status_code == 200 and ok.text == "4711"
    bad = client.get("/api/whatsapp/webhook", params={"hub.mode": "subscribe", "hub.verify_token": "nope", "hub.challenge": "1"})
    assert bad.status_code == 403


def test_status_masks_numbers(monkeypatch):
    setup(monkeypatch)
    s = client.get("/api/whatsapp/status").json()
    assert s["configured"] and s["webhook"] and s["phones"] == ["+91 ••••• •••45"]


def test_text_goes_to_desk_agent_and_reply_is_sent(monkeypatch):
    sent = setup(monkeypatch)
    r = client.post("/api/whatsapp/webhook", json=hook({"from": "919840012345", "id": "wamid.in1", "type": "text", "text": {"body": "onion stock?"}}))
    assert r.status_code == 200
    reply = [s for s in sent if s["method"] == "POST"]
    assert len(reply) == 1 and reply[0]["json"]["to"] == "919840012345" and reply[0]["json"]["text"]["body"]
    chat = persist.chats().get(whatsapp.chat_id("+919840012345"))
    assert chat["phone"].endswith("45") and "9840012345" not in json.dumps(chat)
    assert [t["role"] for t in chat["turns"]] == ["user", "model"]
    # Meta retries the same message: answered once only
    client.post("/api/whatsapp/webhook", json=hook({"from": "919840012345", "id": "wamid.in1", "type": "text", "text": {"body": "onion stock?"}}))
    assert len([s for s in sent if s["method"] == "POST"]) == 1


def test_unknown_numbers_are_ignored(monkeypatch):
    sent = setup(monkeypatch)
    client.post("/api/whatsapp/webhook", json=hook({"from": "919999999999", "id": "x", "type": "text", "text": {"body": "hi"}}))
    assert sent == []


def test_signature_checked_when_secret_set(monkeypatch):
    sent = setup(monkeypatch, secret="s3cret")
    raw = json.dumps(hook({"from": "919840012345", "id": "wamid.s", "type": "text", "text": {"body": "reset"}})).encode()
    assert client.post("/api/whatsapp/webhook", content=raw, headers={"x-hub-signature-256": "sha256=bad"}).status_code == 401
    sig = "sha256=" + hmac.new(b"s3cret", raw, hashlib.sha256).hexdigest()
    assert client.post("/api/whatsapp/webhook", content=raw, headers={"x-hub-signature-256": sig, "content-type": "application/json"}).status_code == 200
    assert "Fresh start" in sent[-1]["json"]["text"]["body"]


def test_send_only_to_demo_phones(monkeypatch):
    setup(monkeypatch)
    assert client.post("/api/whatsapp/send", json={"text": "hello"}).json()["ok"]
    monkeypatch.setenv("CALL_ONLY_TO", "")
    assert client.post("/api/whatsapp/send", json={"text": "hello"}).status_code == 503
