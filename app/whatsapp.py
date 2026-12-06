"""WhatsApp for Toli (Meta WhatsApp Cloud API, or the Twilio WhatsApp sandbox): buyers talk to the same desk agent by text or voice note.

    buyer's WhatsApp ──webhook──▶ /api/whatsapp/webhook ──▶ voice note? Gemini transcribes it
                                                          ──▶ desk agent (same tools and rules as the app)
    buyer's WhatsApp ◀──Cloud API text── reply (+ a link to tap Approve when a person must approve)

Credentials come from the toli-whatsapp secret (mounted as TOLI_WHATSAPP JSON) or plain WHATSAPP_* env.
Without a token WhatsApp is simply off; nothing is simulated. On the live site Toli only answers and writes
to the demo phones in CALL_ONLY_TO (the same allowlist as calls), so the public demo can't spend credits.
Twilio (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM) is the second provider: its sandbox needs
no Meta business setup, only "join <code>" from the phone. WHATSAPP_PROVIDER=meta|twilio picks one when both are set.
Numbers are never stored: a chat is keyed by a salted hash and shows only the last two digits.
WhatsApp allows ordinary messages only within 24 hours of the buyer writing; outside that window a send
falls back to the approved template (WHATSAPP_TEMPLATE) when one is set.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import re
import time
from datetime import datetime, timezone
from typing import Any

import asyncio
import base64

import httpx

from . import phone
from .desk import persist

log = logging.getLogger(__name__)
GRAPH = "https://graph.facebook.com"
TWILIO = "https://api.twilio.com/2010-04-01"
SANDBOX_FROM = "whatsapp:+14155238886"
OUTSIDE_WINDOW = {131047, 470}
MAX_TURNS = 16
BUYER = os.environ.get("TOLI_WHATSAPP_BUYER", "annapoorna")


class WhatsAppError(Exception):
    def __init__(self, message: str, status: int = 502, code: int | None = None) -> None:
        super().__init__(message)
        self.status, self.code = status, code


def _cfg() -> dict[str, str]:
    d: dict[str, str] = {}
    raw = os.environ.get("TOLI_WHATSAPP", "")
    if raw:
        try:
            d = {k: str(v).strip() for k, v in json.loads(raw).items()}
        except ValueError:
            d = {}
    for k in ("WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_APP_SECRET",
              "WHATSAPP_TEMPLATE", "WHATSAPP_TEMPLATE_LANG", "WHATSAPP_TEMPLATE_VARS", "WHATSAPP_API_VERSION",
              "WHATSAPP_PROVIDER", "WHATSAPP_ONLY_TO", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_WHATSAPP_FROM"):
        if os.environ.get(k):
            d[k] = os.environ[k].strip()
    return d


def allowlist() -> list[str]:
    """Demo WhatsApp numbers (WHATSAPP_ONLY_TO, first) plus the call phones; a founder's WhatsApp may be another SIM."""
    own = [n for n in (phone.normalise(x) for x in _cfg().get("WHATSAPP_ONLY_TO", "").split(",") if x.strip()) if n]
    return list(dict.fromkeys(own + phone.allowlist()))


def _meta_ok(c: dict) -> bool:
    return bool(c.get("WHATSAPP_TOKEN") and c.get("WHATSAPP_PHONE_NUMBER_ID"))


def _twilio_ok(c: dict) -> bool:
    return bool(c.get("TWILIO_ACCOUNT_SID") and c.get("TWILIO_AUTH_TOKEN"))


def provider(c: dict | None = None) -> str | None:
    c = c if c is not None else _cfg()
    ok = {"meta": _meta_ok(c), "twilio": _twilio_ok(c)}
    want = c.get("WHATSAPP_PROVIDER", "").lower()
    if ok.get(want):
        return want
    return next((p for p in ("meta", "twilio") if ok[p]), None)


def configured(c: dict | None = None) -> bool:
    return provider(c) is not None


def status() -> dict:
    c = _cfg()
    return {"configured": configured(c), "provider": provider(c), "webhook": bool(c.get("WHATSAPP_VERIFY_TOKEN")),
            "signed": bool(c.get("WHATSAPP_APP_SECRET")), "template": c.get("WHATSAPP_TEMPLATE") or None,
            "phones": [phone.masked(n) for n in allowlist()]}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def chat_id(number: str) -> str:
    return "wa-" + hashlib.sha256(f"toli-wa:{phone.webhook_key()}:{number}".encode()).hexdigest()[:16]


async def _graph(path: str, method: str = "GET", **kw: Any) -> dict:
    c = _cfg()
    url = f"{GRAPH}/{c.get('WHATSAPP_API_VERSION') or 'v23.0'}/{path}"
    async with httpx.AsyncClient(timeout=20) as h:
        r = await h.request(method, url, headers={"Authorization": f"Bearer {c['WHATSAPP_TOKEN']}"}, **kw)
    try:
        d = r.json()
    except ValueError:
        d = {}
    if r.status_code >= 400 or "error" in d:
        e = d.get("error") or {}
        raise WhatsAppError(e.get("message") or f"WhatsApp {r.status_code}", 502 if r.status_code >= 500 else 400, e.get("code"))
    return d


def _twilio_auth(c: dict) -> tuple[str, str]:
    return c["TWILIO_ACCOUNT_SID"], c["TWILIO_AUTH_TOKEN"]


async def _twilio(form: dict) -> dict:
    c = _cfg()
    async with httpx.AsyncClient(timeout=20) as h:
        r = await h.post(f"{TWILIO}/Accounts/{c['TWILIO_ACCOUNT_SID']}/Messages.json", data=form, auth=_twilio_auth(c))
    try:
        d = r.json()
    except ValueError:
        d = {}
    if r.status_code >= 400:
        raise WhatsAppError(d.get("message") or f"Twilio {r.status_code}", 502 if r.status_code >= 500 else 400, d.get("code"))
    return d


async def send_text(number: str, text: str) -> str:
    """Send `text` to an allowlisted number. Returns the provider's message id."""
    c = _cfg()
    via = provider(c)
    if not via:
        raise WhatsAppError("WhatsApp is off: set WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID, or TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN.", 503)
    n = phone.normalise(number)
    if not n:
        raise WhatsAppError("Enter an Indian mobile number.", 400)
    if n not in allowlist():
        raise WhatsAppError("On the live site Toli writes on WhatsApp only to the demo phones.", 403)
    if via == "twilio":
        frm = c.get("TWILIO_WHATSAPP_FROM") or SANDBOX_FROM
        frm = frm if frm.startswith("whatsapp:") else "whatsapp:" + frm
        d = await _twilio({"From": frm, "To": "whatsapp:" + n, "Body": text[:1600]})  # Twilio's body limit
        return d.get("sid", "")
    to = n.lstrip("+")
    body = {"messaging_product": "whatsapp", "recipient_type": "individual", "to": to,
            "type": "text", "text": {"body": text[:4096], "preview_url": False}}
    try:
        d = await _graph(f"{c['WHATSAPP_PHONE_NUMBER_ID']}/messages", "POST", json=body)
    except WhatsAppError as e:
        if not (e.code in OUTSIDE_WINDOW and c.get("WHATSAPP_TEMPLATE")):
            raise
        tpl: dict[str, Any] = {"name": c["WHATSAPP_TEMPLATE"], "language": {"code": c.get("WHATSAPP_TEMPLATE_LANG") or "en_US"}}
        if c.get("WHATSAPP_TEMPLATE_VARS", "0") != "0":
            tpl["components"] = [{"type": "body", "parameters": [{"type": "text", "text": text[:1000]}]}]
        d = await _graph(f"{c['WHATSAPP_PHONE_NUMBER_ID']}/messages", "POST",
                         json={"messaging_product": "whatsapp", "to": to, "type": "template", "template": tpl})
    return (d.get("messages") or [{}])[0].get("id", "")


def verify(mode: str | None, token: str | None, challenge: str | None) -> str | None:
    want = _cfg().get("WHATSAPP_VERIFY_TOKEN", "")
    if want and mode == "subscribe" and hmac.compare_digest(str(token or ""), want):
        return re.sub(r"\D", "", str(challenge or ""))
    return None


def signature_ok(raw: bytes, header: str | None) -> bool:
    secret = _cfg().get("WHATSAPP_APP_SECRET", "")
    if not secret:
        return True  # not configured: the verify token and the allowlist still apply
    if not header or not header.startswith("sha256="):
        return False
    want = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return hmac.compare_digest(want, header[7:])


async def _download(media_id: str) -> tuple[bytes, str]:
    if not media_id.isdigit():
        raise WhatsAppError("Not a WhatsApp media id", 400)
    meta = await _graph(media_id)
    host = httpx.URL(meta.get("url", "")).host
    if not re.search(r"(^|\.)(fbsbx|facebook|fbcdn|whatsapp)\.(com|net)$", host):
        raise WhatsAppError("Media is not on a Meta address")  # the token only ever goes to Meta
    async with httpx.AsyncClient(timeout=20) as h:
        r = await h.get(meta["url"], headers={"Authorization": f"Bearer {_cfg()['WHATSAPP_TOKEN']}"})
    r.raise_for_status()
    return r.content, (meta.get("mime_type") or "audio/ogg").split(";")[0]


def twilio_signature_ok(url: str, form: dict[str, str], header: str | None) -> bool:
    """Twilio signs url + every POST field (sorted, key then value) with HMAC-SHA1 of the auth token."""
    token = _cfg().get("TWILIO_AUTH_TOKEN", "")
    if not token or not header:
        return False
    data = url + "".join(k + form[k] for k in sorted(form))
    want = base64.b64encode(hmac.new(token.encode(), data.encode(), hashlib.sha1).digest()).decode()
    return hmac.compare_digest(want, header)


def twilio_message(form: dict[str, str]) -> dict | None:
    """Turn Twilio's form post into the same shape as a Meta message, so handle() serves both."""
    frm = form.get("From", "")
    if not frm.startswith("whatsapp:"):
        return None
    m: dict[str, Any] = {"from": frm.removeprefix("whatsapp:").lstrip("+"), "id": form.get("MessageSid", ""), "via": "twilio"}
    mime = form.get("MediaContentType0", "")
    if form.get("NumMedia", "0") != "0" and mime.startswith("audio/") and form.get("MediaUrl0"):
        m.update(type="audio", audio={"url": form["MediaUrl0"], "mime": mime})
    elif form.get("ButtonText"):
        m.update(type="button", button={"text": form["ButtonText"]})
    else:
        m.update(type="text", text={"body": form.get("Body", "")})
    return m


async def _twilio_media(url: str, mime: str) -> tuple[bytes, str]:
    if httpx.URL(url).host != "api.twilio.com":
        raise WhatsAppError("Media is not on a Twilio address")  # the auth token only ever goes to Twilio
    async with httpx.AsyncClient(timeout=20, follow_redirects=True) as h:
        r = await h.get(url, auth=_twilio_auth(_cfg()))
    r.raise_for_status()
    return r.content, mime.split(";")[0]


def messages_in(body: dict) -> list[dict]:
    return [m for e in body.get("entry") or [] for ch in e.get("changes") or [] for m in (ch.get("value") or {}).get("messages") or []]


_locks: dict[str, asyncio.Lock] = {}


async def handle(m: dict, base: str) -> str:
    """One incoming WhatsApp message -> the desk agent -> a reply. Returns what happened (logged, tested).
    Messages from one chat are answered in order (a quick "yes" waits for the reply to "hi" and sees it)."""
    from . import gemini

    n = phone.normalise("+" + str(m.get("from", "")))
    if not n or n not in allowlist():
        return "ignored: not a demo phone"
    cid = chat_id(n)
    lock = _locks.setdefault(cid, asyncio.Lock())
    token = gemini.primary_timeout_s.set(8.0)  # Twilio gives a webhook 15 s
    try:
        async with lock:
            return await _handle(m, base, n, cid)
    finally:
        gemini.primary_timeout_s.reset(token)


async def _handle(m: dict, base: str, n: str, cid: str) -> str:
    from .desk import agent as desk_agent
    from . import voice

    chat = persist.chats().get(cid) or {"id": cid, "phone": phone.masked(n), "createdAt": _now(), "turns": [], "seen": []}
    mid = str(m.get("id", ""))
    if mid and mid in chat["seen"]:
        return "ignored: already answered"  # Meta retries slow webhooks
    chat["seen"] = (chat["seen"] + [mid])[-40:]

    said, kind = "", m.get("type")
    if kind == "text":
        said = (m.get("text") or {}).get("body", "")
    elif kind == "interactive":
        it = m.get("interactive") or {}
        said = (it.get("button_reply") or it.get("list_reply") or {}).get("title", "")
    elif kind == "button":
        said = (m.get("button") or {}).get("text", "")
    elif kind == "audio" and (m.get("audio") or {}).get("url") and m.get("via") == "twilio":
        audio, mime = await _twilio_media(m["audio"]["url"], m["audio"]["mime"])
        said = (await voice.transcribe(audio, mime)).transcript
    elif kind == "audio" and (m.get("audio") or {}).get("id"):
        audio, mime = await _download(m["audio"]["id"])
        said = (await voice.transcribe(audio, mime)).transcript
    said = said.strip()
    if not said:
        await send_text(n, "Toli reads text and voice notes. Tell me what you need to buy this week.")
        return "asked for text"

    started = time.perf_counter()
    if said.lower() in {"reset", "new", "start over", "restart"}:
        chat["turns"] = []
        text = "Fresh start. What do you need to buy, how much, and where should it arrive?"
        steps: list[dict] = []
    else:
        chat["turns"].append({"role": "user", "text": said, "at": _now(), "voice": kind == "audio"})
        history = [desk_agent.DeskMsg(role=t["role"], text=t["text"]) for t in chat["turns"][-MAX_TURNS:]]
        reply = await desk_agent.respond(history, BUYER, chat.get("profile") or {})
        text, steps = reply.text, reply.steps
        if reply.proposal:
            text += f"\n\nThis one needs your OK. Open Toli to tap Approve: {base}/buy"
    chat["turns"].append({"role": "model", "text": text, "at": _now(), "tools": [s["tool"] for s in steps],
                          "ms": round((time.perf_counter() - started) * 1000)})
    chat["turns"] = chat["turns"][-2 * MAX_TURNS:]
    chat["updatedAt"] = _now()
    persist.chats().put(chat)
    await send_text(n, text)
    return f"replied ({len(steps)} tool steps)"
