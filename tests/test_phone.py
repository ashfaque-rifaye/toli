"""Phone line: audio path, allowlist, rupee guard, webhooks and fallbacks (no real call is placed)."""

import base64
import array
import json
import math

from fastapi.testclient import TestClient

from app import phone
from app.desk import engine
from app.main import app

client = TestClient(app)
FAKE = {"PLIVO_AUTH_ID": "MAxx", "PLIVO_AUTH_TOKEN": "tok", "PLIVO_FROM": "+918000000000", "TELEPHONY_PROVIDER": "plivo",
        "CALL_ONLY_TO": "98400 12345, +91 98400 54321", "API_KEY_EXOTEL": "k", "API_TOKEN_PASSWORD": "p", "EXOTEL_SID": "s",
        "EXOTEL_FROM": "08000000000", "EXOTEL_APP_ID": "1"}


def tone(n: int, amp: int, hz: float = 300, rate: int = 8000) -> bytes:
    return array.array("h", (int(amp * math.sin(2 * math.pi * hz * i / rate)) for i in range(n))).tobytes()


def test_resampling_lengths():
    pcm = tone(160, 3000)  # 20 ms at 8 kHz
    assert len(phone.up_8k_to_16k(pcm)) == 640
    down = phone.Down24kTo8k()
    assert len(down(tone(480, 3000, rate=24000))) == 320
    assert len(down(b"\x00\x00" * 4)) == 2 and len(down.rest) == 1  # remainder carried to the next chunk


def test_noise_gate_quiets_noise_and_keeps_speech():
    f = phone.LineFilter()
    for _ in range(50):
        _, lvl, sp = f(tone(160, 200, 900))  # market hum
    assert not sp and f.floor < 400
    out, lvl, sp = f(tone(160, 6000))  # someone talking
    assert sp and phone.rms(out) > 3000


def test_allowlist_and_masking(monkeypatch):
    monkeypatch.setenv("TOLI_TELEPHONY", json.dumps(FAKE))
    assert phone.allowlist() == ["+919840012345", "+919840054321"]
    assert phone.masked("+919840012345") == "+91 ••••• •••45"
    assert phone.providers_in_order() == ["plivo", "exotel"]
    assert phone.normalise("12345") is None


def test_phone_quote_rupee_guard():
    engine.reset()
    pid = engine.run("find_or_create_pool", {"buyer_id": "annapoorna", "good": "onion", "qty": 200})[0]["pool"]["id"]
    _, summary, ok = engine.run("record_phone_quote", {"pool_id": pid, "seller_id": "murugan", "price": 3260})
    assert not ok and "not a believable price" in summary
    r, _, ok = engine.run("record_phone_quote", {"pool_id": pid, "seller_id": "murugan", "price": 32.6, "transcript": [{"who": "Toli", "text": "hi"}], "call_id": "c1"})
    assert ok and r["quote"]["outcome"] == "opening" and r["asked"] < 32.6
    r, _, ok = engine.run("record_phone_quote", {"pool_id": pid, "seller_id": "murugan", "price": r["asked"], "agreed": True, "call_id": "c1"})
    assert ok and r["quote"]["outcome"] == "accepted"
    assert "transcript" not in engine.snapshot()["log"][-1]["args"]


def test_call_needs_keys_and_https(monkeypatch):
    monkeypatch.delenv("TOLI_TELEPHONY", raising=False)
    r = client.post("/api/phone/call", json={"pool_id": "pool-onion-chennai-w49", "seller_id": "murugan"})
    assert r.status_code == 503 and "phone line is off" in r.json()["detail"]
    monkeypatch.setenv("TOLI_TELEPHONY", json.dumps(FAKE))
    try:
        phone.place_call("pool-onion-chennai-w49", "murugan", "http://example.com")
        raise AssertionError("should refuse plain http")
    except phone.PhoneError as e:
        assert e.code == 503


def test_provider_fallback(monkeypatch):
    monkeypatch.setenv("TOLI_TELEPHONY", json.dumps(FAKE))
    engine.reset()
    monkeypatch.setattr(phone, "_dial_plivo", lambda *a: (_ for _ in ()).throw(RuntimeError("plivo down")))
    monkeypatch.setattr(phone, "_dial_exotel", lambda *a: "EX123")
    c = phone.place_call("pool-onion-chennai-w49", "murugan", "https://toli.example")
    assert c["provider"] == "exotel" and c["fallbacks"][0]["kind"] == "provider" and c["to"].endswith("45")


def test_no_answer_rings_next_seller(monkeypatch):
    monkeypatch.setenv("TOLI_TELEPHONY", json.dumps(FAKE))
    engine.reset()
    monkeypatch.setattr(phone, "_dial_plivo", lambda *a: "PL1")
    c = phone.place_call("pool-onion-chennai-w49", "murugan", "https://toli.example")
    ended = phone.call_ended(c["id"], "no-answer", "https://toli.example")
    assert ended["fallbacks"][-1]["kind"] == "no_answer"
    nxt = phone.get_call(ended["next"])
    assert nxt["seller"] != "murugan" and nxt["phoneIndex"] == 1


def test_webhooks_need_the_key(monkeypatch):
    monkeypatch.setenv("TOLI_TELEPHONY", json.dumps(FAKE))
    assert client.post("/api/phone/plivo/answer?key=nope&call=x").status_code == 403
    r = client.post(f"/api/phone/plivo/answer?key={phone.webhook_key()}&call=call-1")
    assert r.status_code == 200 and "<Stream bidirectional=\"true\"" in r.text and "&amp;call=call-1" in r.text


def test_metrics_endpoint():
    m = client.get("/api/metrics").json()
    assert m["measured"] and "voiceTurnMs" in m and "toolMs" in m


# ---- Twilio voice --------------------------------------------------------------------------------------------
def test_ulaw_round_trip_and_silence():
    import array
    import math
    pcm = array.array("h", [int(8000 * math.sin(i / 5)) for i in range(160)]).tobytes()
    u = phone.pcm_to_ulaw(pcm)
    assert len(u) == 160
    back = array.array("h")
    back.frombytes(phone.ulaw_to_pcm(u))
    orig = array.array("h")
    orig.frombytes(pcm)
    assert max(abs(a - b) for a, b in zip(orig, back)) < 400  # mu-law step at 8000 is ~256
    assert phone.ULAW_ENC[0] == 0xFF and phone.ULAW_DEC[0xFF] == 0


def test_twilio_framing_and_order(monkeypatch):
    monkeypatch.setenv("TWILIO_ACCOUNT_SID", "ACx")
    monkeypatch.setenv("TWILIO_AUTH_TOKEN", "t")
    monkeypatch.setenv("TWILIO_VOICE_FROM", "+19787888433")
    assert "twilio" in phone.providers_in_order()
    assert phone.providers_in_order(first="twilio")[0] == "twilio"
    fr = phone.Framing("twilio")
    kind, val = fr.parse(json.dumps({"event": "start", "streamSid": "MZ1", "start": {"streamSid": "MZ1", "callSid": "CA1",
                                     "customParameters": {"call": "call-9", "key": "k"}}}))
    assert kind == "start" and val["call"] == "call-9" and fr.custom["key"] == "k"
    kind, pcm = fr.parse(json.dumps({"event": "media", "media": {"payload": base64.b64encode(b"\xff" * 160).decode()}}))
    assert kind == "media" and len(pcm) == 320
    out = json.loads(fr.media(b"\x00\x00" * 160))
    assert out["streamSid"] == "MZ1" and len(base64.b64decode(out["media"]["payload"])) == 160
    assert json.loads(fr.clear()) == {"event": "clear", "streamSid": "MZ1"}
    xml = phone.twilio_answer_xml("https://toli.example", "call-9")
    assert "wss://toli.example/api/phone/twilio/stream" in xml and 'value="call-9"' in xml and "<Connect>" in xml
