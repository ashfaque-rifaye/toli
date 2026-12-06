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


# ---- Twilio WhatsApp (sandbox) ------------------------------------------------------------------------------
import base64  # noqa: E402

TW = {"TWILIO_ACCOUNT_SID": "ACtest", "TWILIO_AUTH_TOKEN": "tw-secret", "CALL_ONLY_TO": "98400 12345"}
TW_URL = "http://testserver/api/whatsapp/twilio"


def tw_setup(monkeypatch):
    for k in ("WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "TOLI_WHATSAPP", "TOLI_TELEPHONY", "TOLI_PUBLIC_URL",
              "K_SERVICE", "WHATSAPP_PROVIDER", "TWILIO_WHATSAPP_FROM"):
        monkeypatch.delenv(k, raising=False)
    for k, v in TW.items():
        monkeypatch.setenv(k, v)
    persist._chats = persist._MemCalls()
    sent: list[dict] = []

    async def fake_twilio(form):
        sent.append(form)
        return {"sid": f"SM{len(sent)}"}

    monkeypatch.setattr(whatsapp, "_twilio", fake_twilio)
    return sent


def tw_post(form: dict, token: str = "tw-secret"):
    data = TW_URL + "".join(k + form[k] for k in sorted(form))
    sig = base64.b64encode(hmac.new(token.encode(), data.encode(), hashlib.sha1).digest()).decode()
    return client.post("/api/whatsapp/twilio", data=form, headers={"x-twilio-signature": sig})


def test_twilio_text_reply_goes_out_via_twilio(monkeypatch):
    sent = tw_setup(monkeypatch)
    assert whatsapp.status()["provider"] == "twilio"
    form = {"From": "whatsapp:+919840012345", "To": "whatsapp:+14155238886", "Body": "reset", "MessageSid": "SMin1", "NumMedia": "0"}
    r = tw_post(form)
    assert r.status_code == 200 and "<Response>" in r.text
    assert len(sent) == 1 and sent[0]["To"] == "whatsapp:+919840012345" and sent[0]["From"] == "whatsapp:+14155238886"
    assert "Fresh start" in sent[0]["Body"]
    tw_post(form)  # Twilio retry of the same message: answered once
    assert len(sent) == 1


def test_twilio_bad_signature_and_unknown_number(monkeypatch):
    sent = tw_setup(monkeypatch)
    form = {"From": "whatsapp:+919840012345", "Body": "hi", "MessageSid": "SMx"}
    assert tw_post(form, token="wrong").status_code == 401
    assert tw_post({"From": "whatsapp:+919999999999", "Body": "hi", "MessageSid": "SMy"}).status_code == 200
    assert sent == []


def test_twilio_voice_note_only_from_twilio(monkeypatch):
    tw_setup(monkeypatch)
    m = whatsapp.twilio_message({"From": "whatsapp:+919840012345", "MessageSid": "SMv", "NumMedia": "1",
                                 "MediaUrl0": "https://api.twilio.com/2010-04-01/Accounts/ACtest/Messages/SMv/Media/ME1",
                                 "MediaContentType0": "audio/ogg"})
    assert m["type"] == "audio" and m["via"] == "twilio"
    import asyncio
    import pytest
    with pytest.raises(whatsapp.WhatsAppError):
        asyncio.run(whatsapp._twilio_media("https://evil.example.com/x", "audio/ogg"))


def test_whatsapp_only_numbers_are_allowed_first(monkeypatch):
    sent = setup(monkeypatch)
    monkeypatch.setenv("WHATSAPP_ONLY_TO", "98400 77777")
    assert whatsapp.allowlist() == ["+919840077777", "+919840012345"]
    client.post("/api/whatsapp/webhook", json=hook({"from": "919840077777", "id": "wamid.w1", "type": "text", "text": {"body": "reset"}}))
    assert sent and sent[-1]["json"]["to"] == "919840077777"


def test_one_chat_answered_in_order(monkeypatch):
    import asyncio
    from app.desk import agent as desk_agent
    sent = setup(monkeypatch)
    seen_history: list[int] = []

    async def slow_respond(history, buyer, profile):
        seen_history.append(len(history))
        await asyncio.sleep(0.05)
        return type("R", (), {"text": "ok", "steps": [], "proposal": None})()

    monkeypatch.setattr(desk_agent, "respond", slow_respond)

    async def both():
        a = {"from": "919840012345", "id": "w-a", "type": "text", "text": {"body": "hi"}}
        b = {"from": "919840012345", "id": "w-b", "type": "text", "text": {"body": "yes"}}
        await asyncio.gather(whatsapp.handle(a, "https://t"), whatsapp.handle(b, "https://t"))

    asyncio.run(both())
    assert seen_history == [1, 3]  # the second message saw the first exchange
