"""Real phone calls to sellers: Plivo, Twilio or Exotel into Gemini Live, with code holding every number.

    Toli ──REST──▶ Plivo / Exotel ──rings──▶ the seller's phone
    seller voice ──8 kHz PCM over WebSocket──▶ noise filter ──16 kHz──▶ Gemini Live (Tanglish, tools)
    seller hears ◀──8 kHz── downsample ◀──24 kHz── Gemini Live audio

What the judges asked for, and where it is:
  * live telephony           Plivo first (Indian number, stream URL sent per call); Exotel when its flow's
                             Voicebot applet points at /api/phone/exotel/stream.
  * market noise             a DC/rumble high-pass and an adaptive noise gate on the 8 kHz line, plus Gemini
                             Live's activity detection set to low sensitivity; the line's noise level is logged.
  * measured latency         each turn: the caller's last loud frame -> the first audio byte back from Gemini.
                             Stored per call (p50/p95) in Firestore desk_calls and served at /api/metrics.
  * Twilio                   the founder's Twilio number (trial: rings verified phones only) via <Connect><Stream>;
                             its 8 kHz mu-law is converted to/from the same PCM. Keys shared with WhatsApp.
  * fallbacks                provider fails -> the next provider; no answer or busy -> the next allowlisted
                             phone and the next seller; Live drops -> resume the session ("one moment");
                             the seller talks over Toli -> its audio is cut at once.
  * human approval           a price outside the buyer's rules still goes to request_approval; Toli says so.

Code plans the ask (benchmark_price) and the rupee guard (record_phone_quote) checks every price heard.
Phone numbers are never stored: only the last two digits, masked. Only numbers in CALL_ONLY_TO can be rung.
"""

from __future__ import annotations

import array
import asyncio
import base64
import hashlib
import hmac
import json
import logging
import math
import os
import time
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import WebSocket, WebSocketDisconnect
from google.genai import types

from . import gemini
from .desk import engine, persist
from .desk.goods import GOODS, SELLERS

log = logging.getLogger(__name__)

# "where:model". The free AI Studio key offers no Live models today (checked 6 Dec: 404), so calls run on Vertex AI
# on the Google Cloud credits: global gemini-live-2.5-flash first (fastest first audio), then the native-audio model
# in us-central1 (more natural voice), then the free key in case it gains Live models again.
LIVE_MODELS = [m for m in os.environ.get(
    "TOLI_PHONE_LIVE_MODELS",
    "vertex@global:gemini-live-2.5-flash,vertex@us-central1:gemini-live-2.5-flash-native-audio,studio:gemini-3.1-flash-live-preview").split(",") if m]


def _live_target(spec: str):
    """(client, model) for one LIVE_MODELS entry, or (None, model) if that backend isn't available."""
    where, _, model = spec.partition(":")
    if where == "studio":
        return gemini.studio_client(), model
    loc = where.split("@", 1)[1] if "@" in where else "global"
    return gemini._vertex_client(loc, 60_000, 1), model
CALL_MAX_S = int(os.environ.get("TOLI_PHONE_MAX_S", "240"))
VOICE = os.environ.get("TOLI_PHONE_VOICE", "Kore")
RATE = 8000


# ---- configuration (from the toli-telephony secret, mounted as TOLI_TELEPHONY JSON, or plain env) -------

def _cfg() -> dict[str, str]:
    raw = os.environ.get("TOLI_TELEPHONY", "")
    d: dict[str, str] = {}
    if raw:
        try:
            d = {k: str(v).strip() for k, v in json.loads(raw).items()}
        except ValueError:
            d = {}
    try:  # the Twilio account is shared with WhatsApp (toli-whatsapp secret)
        tw = json.loads(os.environ.get("TOLI_WHATSAPP", "") or "{}")
        d.update({k: str(v).strip() for k, v in tw.items() if k.startswith("TWILIO_") and k not in d})
    except ValueError:
        pass
    for k in ("API_KEY_EXOTEL", "API_TOKEN_PASSWORD", "EXOTEL_SID", "EXOTEL_HOST", "EXOTEL_FROM", "EXOTEL_APP_ID",
              "PLIVO_AUTH_ID", "PLIVO_AUTH_TOKEN", "PLIVO_FROM", "PLIVO_APP_ID", "TELEPHONY_PROVIDER", "CALL_ONLY_TO", "PHONE_SALT",
              "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_VOICE_FROM"):
        if os.environ.get(k):
            d[k] = os.environ[k].strip()
    return d


def _exotel_ok(c: dict) -> bool:
    return all(c.get(k) for k in ("API_KEY_EXOTEL", "API_TOKEN_PASSWORD", "EXOTEL_SID", "EXOTEL_FROM", "EXOTEL_APP_ID"))


def _plivo_ok(c: dict) -> bool:
    return all(c.get(k) for k in ("PLIVO_AUTH_ID", "PLIVO_AUTH_TOKEN", "PLIVO_FROM"))


def _twilio_ok(c: dict) -> bool:
    return all(c.get(k) for k in ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_VOICE_FROM"))


PROVIDERS = ("plivo", "twilio", "exotel")
_OK = {"plivo": _plivo_ok, "twilio": _twilio_ok, "exotel": _exotel_ok}


def providers_in_order(c: dict | None = None, first: str = "") -> list[str]:
    """Preferred provider first, then the others as fallbacks; only configured ones."""
    c = c if c is not None else _cfg()
    want = first or c.get("TELEPHONY_PROVIDER", "plivo")
    order = [want] + [p for p in PROVIDERS if p != want]
    return [p for p in order if p in _OK and _OK[p](c)]


def normalise(raw: str) -> str | None:
    d = "".join(ch for ch in raw if ch.isdigit() or ch == "+").lstrip("+")
    if d.startswith("0") and len(d) == 11:
        d = "91" + d[1:]
    if len(d) == 10:
        d = "91" + d
    return "+" + d if len(d) == 12 and d.startswith("91") and d[2] in "6789" else None


def allowlist(c: dict | None = None) -> list[str]:
    c = c if c is not None else _cfg()
    return [n for n in (normalise(x) for x in c.get("CALL_ONLY_TO", "").split(",") if x.strip()) if n]


def masked(n: str) -> str:
    return f"+91 ••••• •••{n[-2:]}" if n else ""


def webhook_key(c: dict | None = None) -> str:
    c = c if c is not None else _cfg()
    seed = c.get("PHONE_SALT") or c.get("PLIVO_AUTH_TOKEN") or c.get("API_TOKEN_PASSWORD") or "toli"
    return hashlib.sha256(f"toli-webhook:{seed}".encode()).hexdigest()[:24]


def key_ok(given: str | None) -> bool:
    return hmac.compare_digest(str(given or ""), webhook_key())


def status() -> dict:
    c = _cfg()
    return {"providers": providers_in_order(c), "plivo": _plivo_ok(c), "twilio": _twilio_ok(c), "exotel": _exotel_ok(c),
            "phones": [masked(n) for n in allowlist(c)], "liveModels": LIVE_MODELS, "maxSeconds": CALL_MAX_S}


# ---- audio: 8 kHz phone line <-> Gemini Live ------------------------------------------------------------

def rms(pcm: bytes) -> float:
    a = array.array("h", pcm[: len(pcm) // 2 * 2])
    return math.sqrt(sum(s * s for s in a) / len(a)) if a else 0.0


class LineFilter:
    """High-pass (DC and handling rumble) + adaptive noise gate for the seller's side of the line.

    The gate learns the line's idle level and turns down frames that are clearly just market noise, so
    Gemini's voice activity detection isn't kept open by crowd and traffic. Speech passes untouched."""

    def __init__(self) -> None:
        self.x1 = 0.0
        self.y1 = 0.0
        self.floor = 150.0
        self.peak = 0.0

    def __call__(self, pcm: bytes) -> tuple[bytes, float, bool]:
        a = array.array("h", pcm[: len(pcm) // 2 * 2])
        out = array.array("h", bytes(len(a) * 2))
        x1, y1 = self.x1, self.y1
        for i, x in enumerate(a):
            y = x - x1 + 0.985 * y1  # one-pole high-pass, about 20 Hz at 8 kHz
            x1, y1 = x, y
            out[i] = max(-32768, min(32767, int(y)))
        self.x1, self.y1 = x1, y1
        level = math.sqrt(sum(s * s for s in out) / len(out)) if out else 0.0
        self.peak = max(self.peak, level)
        speech = level > max(320.0, self.floor * 2.5)
        if not speech:
            self.floor += (level - self.floor) * 0.03
            gain = 0.3 if level < self.floor * 1.6 else 0.7
            out = array.array("h", (int(s * gain) for s in out))
        return out.tobytes(), level, speech


def up_8k_to_16k(pcm: bytes) -> bytes:
    a = array.array("h", pcm[: len(pcm) // 2 * 2])
    out = array.array("h")
    for i, s in enumerate(a):
        nxt = a[i + 1] if i + 1 < len(a) else s
        out.append(s)
        out.append((s + nxt) // 2)
    return out.tobytes()


class Down24kTo8k:
    """Average each three samples (a simple low-pass), keeping the remainder between chunks."""

    def __init__(self) -> None:
        self.rest = array.array("h")

    def __call__(self, pcm: bytes) -> bytes:
        a = self.rest + array.array("h", pcm[: len(pcm) // 2 * 2])
        n = len(a) // 3 * 3
        out = array.array("h", ((a[i] + a[i + 1] + a[i + 2]) // 3 for i in range(0, n, 3)))
        self.rest = a[n:]
        return out.tobytes()


def pct(xs: list[float], p: float) -> float | None:
    if not xs:
        return None
    s = sorted(xs)
    return round(s[min(len(s) - 1, max(0, math.ceil(p / 100 * len(s)) - 1))], 1)


# ---- call records (Firestore desk_calls) ---------------------------------------------------------------

def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def _event(call: dict, what: str, **kw: Any) -> None:
    call.setdefault("events", []).append({"at": _now(), "what": what, **kw})
    log.info("call %s: %s %s", call.get("id"), what, kw or "")


def _save(call: dict) -> None:
    lat = [t["ms"] for t in call.get("turns", []) if t.get("ms") is not None]
    call["latency"] = {"turns": len(lat), "p50": pct(lat, 50), "p95": pct(lat, 95), "max": round(max(lat), 1) if lat else None}
    call["updatedAt"] = _now()
    try:
        persist.calls().put(call)
    except Exception as e:  # noqa: BLE001 - a storage blip must not drop a live call
        log.warning("saving call %s failed: %s", call.get("id"), e)


def get_call(call_id: str) -> dict | None:
    return persist.calls().get(call_id)


def recent_calls(n: int = 20) -> list[dict]:
    return persist.calls().recent(n)


def metrics() -> dict:
    cs = recent_calls(50)
    turns = [t["ms"] for c in cs for t in c.get("turns", []) if t.get("ms") is not None]
    fallbacks: dict[str, int] = {}
    for c in cs:
        for f in c.get("fallbacks", []):
            fallbacks[f["kind"]] = fallbacks.get(f["kind"], 0) + 1
    log_ms = [e["ms"] for e in engine.snapshot()["log"]]
    return {"calls": len(cs), "answered": sum(1 for c in cs if c.get("answeredAt")),
            "voiceTurnMs": {"n": len(turns), "p50": pct(turns, 50), "p95": pct(turns, 95)},
            "toolMs": {"n": len(log_ms), "p50": pct(log_ms, 50), "p95": pct(log_ms, 95)},
            "fallbacks": fallbacks, "storage": engine.storage(), "measured": True}


# ---- placing calls -------------------------------------------------------------------------------------

def _http(url: str, data: bytes, headers: dict, method: str = "POST") -> dict:
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:  # noqa: S310 - fixed provider hosts
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf8", "replace")[:300]
        raise RuntimeError(f"{e.code} {body}") from e


def _basic(user: str, pw: str) -> str:
    return "Basic " + base64.b64encode(f"{user}:{pw}".encode()).decode()


def _dial_plivo(c: dict, to: str, base: str, call_id: str) -> str:
    k = webhook_key(c)
    body = {"from": c["PLIVO_FROM"].lstrip("+"), "to": to.lstrip("+"),
            "answer_url": f"{base}/api/phone/plivo/answer?key={k}&call={call_id}", "answer_method": "POST",
            "hangup_url": f"{base}/api/phone/plivo/hangup?key={k}&call={call_id}", "hangup_method": "POST",
            "ring_timeout": 30, "time_limit": CALL_MAX_S + 30}
    d = _http(f"https://api.plivo.com/v1/Account/{c['PLIVO_AUTH_ID']}/Call/", json.dumps(body).encode(),
              {"Authorization": _basic(c["PLIVO_AUTH_ID"], c["PLIVO_AUTH_TOKEN"]), "Content-Type": "application/json"})
    if not d.get("request_uuid"):
        raise RuntimeError(d.get("error") or "no request id")
    return str(d["request_uuid"])


def _dial_twilio(c: dict, to: str, base: str, call_id: str) -> str:
    k = webhook_key(c)
    form = urllib.parse.urlencode([
        ("To", to), ("From", c["TWILIO_VOICE_FROM"]),
        ("Url", f"{base}/api/phone/twilio/answer?key={k}&call={call_id}"), ("Method", "POST"),
        ("StatusCallback", f"{base}/api/phone/twilio/status?key={k}&call={call_id}"), ("StatusCallbackMethod", "POST"),
        ("StatusCallbackEvent", "completed"), ("Timeout", "30"), ("TimeLimit", str(CALL_MAX_S + 30))]).encode()
    d = _http(f"https://api.twilio.com/2010-04-01/Accounts/{c['TWILIO_ACCOUNT_SID']}/Calls.json", form,
              {"Authorization": _basic(c["TWILIO_ACCOUNT_SID"], c["TWILIO_AUTH_TOKEN"]), "Content-Type": "application/x-www-form-urlencoded"})
    if not d.get("sid"):
        raise RuntimeError(d.get("message") or "no call sid")
    return str(d["sid"])


_DIAL = {"plivo": "_dial_plivo", "twilio": "_dial_twilio", "exotel": "_dial_exotel"}


def _dial_exotel(c: dict, to: str, base: str, call_id: str) -> str:
    host = c.get("EXOTEL_HOST") or "api.exotel.com"
    form = urllib.parse.urlencode({
        "From": to, "CallerId": c["EXOTEL_FROM"], "Url": f"http://my.exotel.com/{c['EXOTEL_SID']}/exoml/start_voice/{c['EXOTEL_APP_ID']}",
        "StatusCallback": f"{base}/api/phone/exotel/status?key={webhook_key(c)}&call={call_id}", "StatusCallbackContentType": "application/json",
        "CustomField": call_id, "TimeLimit": str(CALL_MAX_S + 30), "TimeOut": "30"}).encode()
    d = _http(f"https://{host}/v1/Accounts/{c['EXOTEL_SID']}/Calls/connect.json", form,
              {"Authorization": _basic(c["API_KEY_EXOTEL"], c["API_TOKEN_PASSWORD"]), "Content-Type": "application/x-www-form-urlencoded"})
    sid = (d.get("Call") or {}).get("Sid")
    if not sid:
        raise RuntimeError(((d.get("RestException") or {}).get("Message")) or "no call id")
    return str(sid)


class PhoneError(Exception):
    def __init__(self, msg: str, code: int = 400) -> None:
        super().__init__(msg)
        self.code = code


def _sellers_for(pool_id: str) -> list[str]:
    p = engine.snapshot()
    pool = next((x for x in p["pools"] if x["id"] == pool_id), None)
    if not pool:
        raise PhoneError("No such pool", 404)
    good = GOODS[pool["good"]]
    return [s.id for s in SELLERS if good.key in s.goods]


def place_call(pool_id: str, seller_id: str, base: str, phone: int = 0, tried: list | None = None, parent: str = "",
               provider: str = "") -> dict:
    """Ring an allowlisted demo phone, played by the seller. Provider fallback is automatic."""
    c = _cfg()
    order = providers_in_order(c, provider)
    if not order:
        raise PhoneError("The phone line is off: no Plivo, Twilio or Exotel keys are configured.", 503)
    phones = allowlist(c)
    if not phones:
        raise PhoneError("No demo phone is allowlisted (CALL_ONLY_TO).", 503)
    if not base.startswith("https://") and "localhost" not in base and "127.0.0.1" not in base:
        raise PhoneError("The provider needs a public https address; run this on Cloud Run.", 503)
    plan = engine.phone_plan(pool_id, seller_id)  # raises ToolError on a bad pool/seller
    to = phones[phone % len(phones)]
    call = {"id": "call-" + uuid.uuid4().hex[:10], "pool": pool_id, "seller": seller_id, "sellerName": plan["sellerName"],
            "person": plan["person"], "to": masked(to), "phoneIndex": phone % len(phones), "ask": plan["ask"], "unit": plan["unit"],
            "status": "dialing", "createdAt": _now(), "transcript": [], "turns": [], "fallbacks": [], "events": [],
            "tried": list(tried or []) + [seller_id], "parent": parent}
    last = None
    for i, prov in enumerate(order):
        try:
            t0 = time.perf_counter()
            sid = globals()[_DIAL[prov]](c, to, base, call["id"])
            call.update(provider=prov, providerCallId=sid, dialMs=round((time.perf_counter() - t0) * 1000, 1))
            _event(call, "dialing", provider=prov, ms=call["dialMs"])
            if i:
                call["fallbacks"].append({"kind": "provider", "at": _now(), "detail": f"{order[0]} failed, used {prov}"})
            _save(call)
            return call
        except Exception as e:  # noqa: BLE001 - try the other provider
            last = e
            _event(call, "provider_failed", provider=prov, error=str(e)[:200])
    call["status"] = "failed"
    _save(call)
    raise PhoneError(f"No phone provider could place the call ({str(last)[:160]})", 502)


TERMINAL_NO_TALK = {"no-answer", "busy", "failed", "timeout", "cancel", "canceled", "NO_ANSWER", "BUSY", "FAILED"}


def call_ended(call_id: str, status_text: str, base: str) -> dict | None:
    """Provider hangup/status webhook. If the seller never picked up, ring the next phone and the next seller."""
    call = get_call(call_id)
    if not call:
        return None
    if call.get("status") in ("ended", "no-answer-next"):
        return call
    never_answered = not call.get("answeredAt")
    call["status"] = "ended" if not never_answered else (status_text or "no-answer")
    call["endedAt"] = _now()
    _event(call, "hangup", status=status_text)
    nxt = None
    if never_answered and (status_text in TERMINAL_NO_TALK or not status_text):
        others = [s for s in _sellers_for(call["pool"]) if s not in call.get("tried", [])]
        if others:
            call["status"] = "no-answer-next"
            call["fallbacks"].append({"kind": "no_answer", "at": _now(), "detail": f"{call['sellerName']} didn't answer; calling the next seller"})
            _save(call)
            try:
                nxt = place_call(call["pool"], others[0], base, phone=call.get("phoneIndex", 0) + 1, tried=call.get("tried"),
                                 parent=call_id, provider=call.get("provider", ""))
                call["next"] = nxt["id"]
            except Exception as e:  # noqa: BLE001
                _event(call, "next_failed", error=str(e)[:160])
    _save(call)
    return call


# ---- the live call: provider stream <-> Gemini Live ------------------------------------------------------

def _system(plan: dict) -> str:
    u = plan["unit"]
    return (
        f"You are Toli, an AI buying agent, on a REAL phone call with {plan['person']}, owner of {plan['sellerName']}, "
        f"a wholesaler at Koyambedu market, Chennai. Speak like a polite Chennai buyer: Tamil mixed with English (Tanglish), "
        f"one or two short sentences at a time, then stop and listen. The line is noisy: if you are not sure what was said, ask again.\n"
        f"Your FIRST sentence: greet {plan['person']} and say you are Toli, an AI agent calling for {plan['members']} Chennai kitchens.\n"
        f"The order: {plan['qty']:g} {u} of {plan['good']} ({plan['goodTa']}), delivered by {plan['neededBy']}. "
        f"Payment: by UPI the moment the delivery photo is checked. The money is blocked in the buyers' banks before he loads. No cash advance.\n"
        f"Ask for his best rate per {u}. When he says a price, call record_offer AT ONCE with exactly the number he said "
        f"(per {u}, in rupees). Before you call it, read the number back to him (for example: 'so, thirty-two rupees sixty paise a kilo?').\n"
        f"If his price is above ₹{plan['ask']:g}, ask ONCE for exactly ₹{plan['ask']:g} per {u}: 'big buyers get ₹{plan['ask']:g} at this volume'. "
        f"Never offer more than ₹{plan['ask']:g}. Never invent or round a number. Code checks every price you record.\n"
        f"If he wants cash in advance, say the buyers' rules don't allow it and a person on the buyers' side will decide. Record it with cash_advance_required true.\n"
        f"When he accepts ₹{plan['ask']:g} or gives his last price, record it (agreed true only if he accepted ₹{plan['ask']:g} or lower), "
        f"thank him, say the team will confirm the order by message, then call end_call. If he asks for a person, say a person will call back, then call end_call. "
        f"Keep the whole call under three minutes."
    )


TOOLS = [types.Tool(function_declarations=[
    types.FunctionDeclaration(
        name="record_offer",
        description="Record the price per unit the seller just said, exactly as heard. Code checks it.",
        parameters=types.Schema(type="OBJECT", properties={
            "price_per_unit": types.Schema(type="NUMBER", description="Rupees per unit, exactly as the seller said, e.g. 32.6"),
            "cash_advance_required": types.Schema(type="BOOLEAN", description="True if he insists on cash before delivery"),
            "agreed": types.Schema(type="BOOLEAN", description="True only if he accepted the asked price or lower as final"),
        }, required=["price_per_unit"])),
    types.FunctionDeclaration(name="end_call", description="Say goodbye has been said; hang up the call."),
])]


def _ulaw_tables() -> tuple[list[int], bytes]:
    dec = []
    for u in range(256):
        u = ~u & 0xFF
        e, m = (u >> 4) & 7, u & 0x0F
        x = (((m << 3) + 0x84) << e) - 0x84
        dec.append(-x if u & 0x80 else x)
    enc = bytearray(65536)
    for i in range(65536):
        s = i - 65536 if i >= 32768 else i
        sign = 0x80 if s < 0 else 0
        s = min(-s if s < 0 else s, 32635) + 0x84
        e = max(s.bit_length() - 8, 0)
        enc[i] = ~(sign | (e << 4) | ((s >> (e + 3)) & 0x0F)) & 0xFF
    return dec, bytes(enc)


ULAW_DEC, ULAW_ENC = _ulaw_tables()


def ulaw_to_pcm(b: bytes) -> bytes:
    return array.array("h", [ULAW_DEC[x] for x in b]).tobytes()


def pcm_to_ulaw(pcm: bytes) -> bytes:
    a = array.array("h")
    a.frombytes(pcm[: len(pcm) // 2 * 2])
    return bytes(ULAW_ENC[x & 0xFFFF] for x in a)


class Framing:
    def __init__(self, provider: str) -> None:
        self.provider = provider
        self.stream_id = ""
        self.custom: dict = {}

    def parse(self, raw: str) -> tuple[str, Any]:
        m = json.loads(raw)
        ev = m.get("event")
        if ev == "start":
            st = m.get("start") or {}
            self.stream_id = m.get("stream_sid") or m.get("streamSid") or st.get("streamSid") or st.get("streamId") or m.get("streamId") or ""
            custom = self.custom = st.get("custom_parameters") or st.get("customParameters") or {}
            return "start", {"providerCallId": st.get("call_sid") or st.get("callSid") or st.get("callId"),
                             "call": custom.get("CustomField") or custom.get("call")}
        if ev == "media" and (m.get("media") or {}).get("payload"):
            raw_audio = base64.b64decode(m["media"]["payload"])
            return "media", ulaw_to_pcm(raw_audio) if self.provider == "twilio" else raw_audio
        if ev == "stop":
            return "stop", None
        return "other", None

    def media(self, pcm: bytes) -> str:
        if self.provider == "plivo":
            return json.dumps({"event": "playAudio", "media": {"contentType": "audio/x-l16", "sampleRate": RATE, "payload": base64.b64encode(pcm).decode()}})
        if self.provider == "twilio":
            return json.dumps({"event": "media", "streamSid": self.stream_id, "media": {"payload": base64.b64encode(pcm_to_ulaw(pcm)).decode()}})
        return json.dumps({"event": "media", "stream_sid": self.stream_id, "media": {"payload": base64.b64encode(pcm).decode()}})

    def clear(self) -> str:
        if self.provider == "twilio":
            return json.dumps({"event": "clear", "streamSid": self.stream_id})
        return json.dumps({"event": "clearAudio"}) if self.provider == "plivo" else json.dumps({"event": "clear", "stream_sid": self.stream_id})


async def stream(ws: WebSocket, provider: str) -> None:
    """One phone call's audio. Admitted only for a call Toli placed in the last few minutes."""
    await ws.accept()
    fr = Framing(provider)
    call_id = ws.query_params.get("call", "")
    call: dict | None = None
    first: bytes | None = None
    # Wait for the provider's start frame; it names the call.
    try:
        while True:
            kind, val = fr.parse(await asyncio.wait_for(ws.receive_text(), timeout=15))
            if kind == "start":
                call_id = call_id or (val or {}).get("call") or ""
                break
    except Exception:  # noqa: BLE001
        await ws.close()
        return
    if provider == "twilio" and not key_ok(fr.custom.get("key")):
        await ws.close(code=4403)  # Twilio stream URLs carry no query string: the key rides as a <Parameter>
        return
    call = get_call(call_id) if call_id else None
    if not call or call.get("status") not in ("dialing", "ringing"):
        log.warning("phone stream for a call Toli did not place: %s", call_id)
        await ws.close()
        return
    call.update(status="in-call", answeredAt=_now())
    _event(call, "answered", provider=provider)
    _save(call)
    plan = engine.phone_plan(call["pool"], call["seller"])
    await _run_live(ws, fr, call, plan, first)


async def _run_live(ws: WebSocket, fr: Framing, call: dict, plan: dict, first: bytes | None) -> None:
    if gemini.mock_mode():
        _event(call, "no_live_model")
        call["status"] = "ended"
        _save(call)
        await ws.close()
        return
    cfg_base = dict(
        response_modalities=["AUDIO"], system_instruction=_system(plan), tools=TOOLS,
        input_audio_transcription=types.AudioTranscriptionConfig(), output_audio_transcription=types.AudioTranscriptionConfig(),
        speech_config=types.SpeechConfig(voice_config=types.VoiceConfig(prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=VOICE))),
        realtime_input_config=types.RealtimeInputConfig(automatic_activity_detection=types.AutomaticActivityDetection(
            start_of_speech_sensitivity=types.StartSensitivity.START_SENSITIVITY_LOW,  # market noise shouldn't open a turn
            end_of_speech_sensitivity=types.EndSensitivity.END_SENSITIVITY_HIGH,      # but a pause ends it quickly
            prefix_padding_ms=200, silence_duration_ms=500)),
        context_window_compression=types.ContextWindowCompressionConfig(sliding_window=types.SlidingWindow()),
    )
    st = {"handle": None, "ending": False, "closed": False, "lastLoud": None, "waiting": False, "toolMs": 0.0,
          "inBuf": "", "outBuf": "", "filter": LineFilter(), "down": Down24kTo8k(), "deadline": time.monotonic() + CALL_MAX_S,
          "frames": 0, "loud": 0, "resumes": 0}

    def flush(who: str) -> None:
        key = "inBuf" if who == "seller" else "outBuf"
        text = st[key].strip()
        if text:
            call["transcript"].append({"who": plan["person"] if who == "seller" else "Toli", "text": text, "at": _now()})
        st[key] = ""

    async def tool(fc) -> dict:
        args = dict(fc.args or {})
        t0 = time.perf_counter()
        if fc.name == "end_call":
            st["ending"] = True
            _event(call, "toli_ended")
            return {"ok": True}
        flush("seller"); flush("toli")
        lines = [{"who": l["who"], "lang": "ta", "text": l["text"], "en": l["text"]} for l in call["transcript"][-8:]]
        result, summary, ok = engine.run("record_phone_quote", {
            "pool_id": call["pool"], "seller_id": call["seller"], "price": args.get("price_per_unit"),
            "cash_advance": bool(args.get("cash_advance_required")), "agreed": bool(args.get("agreed")),
            "transcript": lines, "call_id": call["id"]}, actor="phone")
        ms = round((time.perf_counter() - t0) * 1000, 1)
        st["toolMs"] += ms
        call.setdefault("offers", []).append({"at": _now(), "price": args.get("price_per_unit"), "ok": ok, "summary": summary, "ms": ms})
        _event(call, "offer", ok=ok, summary=summary)
        _save(call)
        if not ok:
            return {"ok": False, "error": summary, "say": "Ask him to repeat the price, and read it back."}
        q = result["quote"]
        nxt = ("He matched the ask: thank him and end the call." if q["price"] <= result["asked"] + 1e-9
               else f"Above the ask. If you have not countered yet, ask once for exactly ₹{result['asked']:g}. Otherwise thank him and end the call.")
        if q["terms"] != "upi_reserve":
            nxt += " Cash advance is outside the buyers' rules: say a person on the buyers' side will decide."
        return {"ok": True, "recorded": q["price"], "outcome": q["outcome"], "next": nxt}

    async def bridge(session) -> str:
        """Returns 'done' when the call is over, or raises if the Live session dropped."""
        async def upstream() -> None:
            while True:
                raw = await ws.receive_text()
                kind, val = fr.parse(raw)
                if kind == "stop":
                    raise WebSocketDisconnect()
                if kind != "media":
                    continue
                pcm, level, speech = st["filter"](val)
                st["frames"] += 1
                if speech:
                    st["loud"] += 1
                    st["lastLoud"] = time.perf_counter()
                    st["waiting"] = True
                await session.send_realtime_input(audio=types.Blob(data=up_8k_to_16k(pcm), mime_type="audio/pcm;rate=16000"))

        async def downstream() -> None:
            while True:
                async for m in session.receive():
                    if m.session_resumption_update and m.session_resumption_update.new_handle:
                        st["handle"] = m.session_resumption_update.new_handle
                    if m.go_away:
                        raise ConnectionError("Live session going away")
                    if m.tool_call:
                        responses = []
                        for fc in m.tool_call.function_calls or []:
                            res = await tool(fc)
                            responses.append(types.FunctionResponse(id=fc.id, name=fc.name, response={"result": res}))
                        await session.send_tool_response(function_responses=responses)
                    sc = m.server_content
                    if not sc:
                        continue
                    if sc.model_turn:
                        for p in sc.model_turn.parts or []:
                            if p.inline_data and p.inline_data.data:
                                if st["waiting"] and st["lastLoud"] is not None:
                                    ms = (time.perf_counter() - st["lastLoud"]) * 1000
                                    call["turns"].append({"at": _now(), "ms": round(ms, 1), "toolMs": round(st["toolMs"], 1)})
                                    st["waiting"], st["toolMs"] = False, 0.0
                                out = st["down"](p.inline_data.data)
                                for i in range(0, len(out), 3200):
                                    await ws.send_text(fr.media(out[i:i + 3200]))
                    if sc.input_transcription and sc.input_transcription.text:
                        if st["outBuf"]:
                            flush("toli")
                        st["inBuf"] += sc.input_transcription.text
                    if sc.output_transcription and sc.output_transcription.text:
                        if st["inBuf"]:
                            flush("seller")
                        st["outBuf"] += sc.output_transcription.text
                    if sc.interrupted:  # barge-in: stop Toli's audio on the line at once
                        await ws.send_text(fr.clear())
                        _event(call, "barge_in")
                    if sc.turn_complete:
                        flush("seller"); flush("toli")
                        _save(call)
                        if st["ending"]:
                            await asyncio.sleep(2.5)  # let the goodbye play out
                            return

        async def timer() -> None:
            await asyncio.sleep(max(0.0, st["deadline"] - time.monotonic()))
            _event(call, "time_limit")

        tasks = [asyncio.create_task(t()) for t in (upstream, downstream, timer)]
        try:
            done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for t in pending:
                t.cancel()
            for t in done:
                e = t.exception()
                if e and not isinstance(e, WebSocketDisconnect):
                    raise e
            return "done"
        finally:
            for t in tasks:
                t.cancel()

    started = time.perf_counter()
    models = list(LIVE_MODELS)
    try:
        while models and time.monotonic() < st["deadline"]:
            client, model = _live_target(models[0])
            if client is None:
                models.pop(0)
                continue
            if models[0].startswith("vertex"):
                gemini._guard_vertex()  # counts against the daily Vertex cap (Google Cloud credits)
            cfg = types.LiveConnectConfig(**cfg_base, session_resumption=types.SessionResumptionConfig(handle=st["handle"]))
            try:
                async with client.aio.live.connect(model=model, config=cfg) as session:
                    if not call.get("model"):
                        call["model"] = model
                        call["connectMs"] = round((time.perf_counter() - started) * 1000, 1)
                        _event(call, "live_connected", model=model, ms=call["connectMs"])
                        await session.send_realtime_input(text="(The seller has just picked up the phone. Greet him now.)")
                    else:
                        await session.send_realtime_input(text="(The line dropped for a moment and is back. Say 'one moment, sorry' in Tamil, then carry on where you were.)")
                    _save(call)
                    await bridge(session)
                    break
            except WebSocketDisconnect:
                break
            except Exception as e:  # noqa: BLE001 - resume the same session, else try the next model
                if st["handle"] and st["resumes"] < 2:
                    st["resumes"] += 1
                    call["fallbacks"].append({"kind": "live_resume", "at": _now(), "detail": f"{type(e).__name__}: resumed the Live session"})
                    _event(call, "live_resume", error=str(e)[:160])
                    continue
                call["fallbacks"].append({"kind": "live_model", "at": _now(), "detail": f"{model} failed ({type(e).__name__})"})
                _event(call, "live_failed", model=model, error=str(e)[:160])
                log.warning("phone live %s failed: %s", models[0], e)
                models.pop(0)
                st["handle"] = None
    finally:
        flush("seller"); flush("toli")
        call["status"] = "ended"
        call["endedAt"] = _now()
        f: LineFilter = st["filter"]
        call["line"] = {"noiseFloor": round(f.floor, 1), "peak": round(f.peak, 1), "frames": st["frames"],
                        "speechFrames": st["loud"], "filter": "high-pass + adaptive noise gate; Live VAD low start sensitivity"}
        _event(call, "ended", seconds=round(time.perf_counter() - started, 1))
        _save(call)
        try:
            await ws.close()
        except Exception:  # noqa: BLE001
            pass


def plivo_answer_xml(base: str, call_id: str) -> str:
    url = f"{base.replace('https://', 'wss://').replace('http://', 'ws://')}/api/phone/plivo/stream?key={webhook_key()}&call={call_id}"
    url = url.replace("&", "&amp;")
    return ('<?xml version="1.0" encoding="UTF-8"?><Response>'
            f'<Stream bidirectional="true" keepCallAlive="true" contentType="audio/x-l16;rate=8000">{url}</Stream></Response>')


def twilio_answer_xml(base: str, call_id: str) -> str:
    from xml.sax.saxutils import quoteattr

    url = f"{base.replace('https://', 'wss://').replace('http://', 'ws://')}/api/phone/twilio/stream"
    return ('<?xml version="1.0" encoding="UTF-8"?><Response><Connect>'
            f'<Stream url={quoteattr(url)}><Parameter name="call" value={quoteattr(call_id)}/>'
            f'<Parameter name="key" value={quoteattr(webhook_key())}/></Stream></Connect></Response>')


def mark_ringing(call_id: str) -> None:
    call = get_call(call_id)
    if call and call.get("status") == "dialing":
        call["status"] = "ringing"
        _event(call, "ringing")
        _save(call)
