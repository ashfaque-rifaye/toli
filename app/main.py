"""Toli API (FastAPI) + static web app. One container on Cloud Run, same shape as Project Tesselle."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import time

from fastapi import FastAPI, File, HTTPException, Request, UploadFile, WebSocket
from fastapi import Form
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import audit, config, gemini, store
from .agent import AgentReply, ChatMsg
from .agent import respond as agent_respond
from .intake import parse_want
from .models import Offer, OfferInput, Want, WantDraft
from .pools import DealerView, Pool, RankedOffer, dealer_view, rank_offers
from .xray import SAMPLE_QUOTE, XrayReport, analyse, xray_quote
from . import voice as voice_mod
from .catalog import CARS, CITIES
from .fairprice import FairPrice, estimate
from . import live as live_mod
from .negotiate import Negotiation, latest as latest_negotiation, negotiate as run_negotiation
from .desk import agent as desk_agent, engine as desk

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("toli")
app = FastAPI(title="Toli", version="0.2.0")

ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp", "application/pdf"}


def _ai_error(e: Exception) -> HTTPException:
    if isinstance(e, gemini.BudgetExceeded):
        return HTTPException(429, str(e))
    logging.exception("model call failed")
    return HTTPException(502, "Gemini could not process this right now. Please try again.")


@app.get("/api/health")
def health() -> dict:
    return {"ok": True}


@app.get("/api/architecture")
def architecture_info() -> dict:
    from . import architecture

    return architecture.architecture()


@app.get("/api/usage")
def usage() -> dict:
    return gemini.usage()


# ---- Quote X-Ray -------------------------------------------------------------------------------


@app.get("/api/xray/sample", response_model=XrayReport)
def xray_sample() -> XrayReport:
    return analyse(SAMPLE_QUOTE, "sample")


@app.post("/api/xray", response_model=XrayReport)
async def xray(quote: UploadFile = File(...)) -> XrayReport:
    if quote.content_type not in ALLOWED_TYPES:
        raise HTTPException(415, f"Unsupported file type {quote.content_type}. Use a photo (JPG, PNG, WebP) or a PDF.")
    data = await quote.read()
    if len(data) > config.MAX_UPLOAD_BYTES:
        raise HTTPException(413, "File is larger than 6 MB.")
    try:
        return await xray_quote(data, quote.content_type)
    except Exception as e:  # noqa: BLE001
        raise _ai_error(e) from e


# ---- Wants -------------------------------------------------------------------------------------


class ParseIn(BaseModel):
    text: str = Field(min_length=5, max_length=1000)


class ParseOut(BaseModel):
    draft: WantDraft
    source: str


class SaveIn(BaseModel):
    draft: WantDraft
    buyerName: str = Field(min_length=1, max_length=60)
    commit: bool  # stands in for the refundable ₹10,000 UPI Reserve Pay block (simulated in dev)


@app.post("/api/wants/parse", response_model=ParseOut)
async def wants_parse(body: ParseIn) -> ParseOut:
    try:
        draft, source = await parse_want(body.text)
    except Exception as e:  # noqa: BLE001
        raise _ai_error(e) from e
    return ParseOut(draft=draft, source=source)


@app.post("/api/wants", response_model=Want)
def wants_save(body: SaveIn) -> Want:
    return store.add_want(body.draft, body.buyerName, body.commit)


# ---- Pools & offers ----------------------------------------------------------------------------


@app.get("/api/pools", response_model=list[Pool])
def pools() -> list[Pool]:
    return store.list_pools()


class PoolDetail(BaseModel):
    pool: Pool
    ranked: list[RankedOffer]


@app.get("/api/pools/{pool_id}", response_model=PoolDetail)
def pool_detail(pool_id: str) -> PoolDetail:
    pool, members = store.pool_with_members(pool_id)
    if not pool:
        raise HTTPException(404, "Pool not found")
    return PoolDetail(pool=pool, ranked=rank_offers(store.list_offers(pool_id), pool, members))


class NegotiateIn(BaseModel):
    language: str = Field(default="en", max_length=5)


@app.post("/api/pools/{pool_id}/negotiate", response_model=Negotiation)
async def pool_negotiate(pool_id: str, body: NegotiateIn) -> Negotiation:
    """Agentic dealer calls: one negotiation round per Toli (repeat requests return the same result)."""
    try:
        return await run_negotiation(pool_id, language=body.language)
    except KeyError:
        raise HTTPException(404, "Pool not found")
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.get("/api/pools/{pool_id}/negotiation", response_model=Negotiation | None)
def pool_negotiation(pool_id: str) -> Negotiation | None:
    return latest_negotiation(pool_id)


@app.websocket("/api/live")
async def live_call(ws: WebSocket) -> None:
    await live_mod.call(ws)


@app.get("/api/dealer/pools/{pool_id}", response_model=DealerView)
def pool_for_dealer(pool_id: str) -> DealerView:
    pool, _ = store.pool_with_members(pool_id)
    if not pool:
        raise HTTPException(404, "Pool not found")
    return dealer_view(pool)


@app.post("/api/offers", response_model=Offer)
def offers_add(body: OfferInput) -> Offer:
    if not any(p.id == body.poolId for p in store.list_pools()):
        raise HTTPException(404, "Unknown pool")
    return store.add_offer(body)


class AgentIn(BaseModel):
    messages: list[ChatMsg] = Field(min_length=1, max_length=40)


@app.post("/api/agent", response_model=AgentReply)
async def agent_chat(body: AgentIn) -> AgentReply:
    for m in body.messages:
        if len(m.text) > 2000:
            raise HTTPException(413, "Message too long")
    try:
        return await agent_respond(body.messages)
    except Exception as e:  # noqa: BLE001
        raise _ai_error(e) from e


# ---- Voice-first onboarding: Toli chats and fills the buyer's profile --------------------------------
from . import onboard as onboard_mod  # noqa: E402


@app.post("/api/onboard/turn", response_model=onboard_mod.TurnOut)
async def onboard_turn(body: onboard_mod.TurnIn) -> onboard_mod.TurnOut:
    try:
        return await onboard_mod.turn(body)
    except Exception as e:  # noqa: BLE001
        log.warning("onboarding turn failed, using the scripted interviewer: %s", e)
        return onboard_mod._scripted(body)


@app.post("/api/onboard/seller-turn", response_model=onboard_mod.SellerTurnOut)
async def onboard_seller_turn(body: onboard_mod.TurnIn) -> onboard_mod.SellerTurnOut:
    try:
        return await onboard_mod.seller_turn(body)
    except Exception as e:  # noqa: BLE001
        log.warning("seller onboarding turn failed, using the scripted interviewer: %s", e)
        return onboard_mod._seller_scripted(body.messages, body.profile)


# ---- Gemini Embedding match and Google Search grounded price check --------------------------------
from . import semantic  # noqa: E402


class MatchIn(BaseModel):
    text: str = Field(min_length=1, max_length=300)


@app.post("/api/ai/match", response_model=semantic.MatchResult)
async def ai_match(body: MatchIn) -> semantic.MatchResult:
    try:
        return await semantic.match(body.text)
    except Exception as e:  # noqa: BLE001
        log.warning("semantic match failed: %s", e)
        return semantic.MatchResult(text=body.text, matches=semantic._lexical(body.text)[:3], model="lexical (fallback)")


@app.get("/api/ai/market/{good}", response_model=semantic.MarketCheck)
async def ai_market(good: str, city: str = "Chennai") -> semantic.MarketCheck:
    if good not in semantic.GOODS:
        raise HTTPException(404, "Unknown item")
    try:
        return await semantic.market_check(good, city)
    except Exception as e:  # noqa: BLE001
        log.warning("market check failed: %s", e)
        raise HTTPException(503, "Google Search is busy. Try again in a minute.") from e


# ---- Catalogue & fair price (no upload, no model calls) ------------------------------------------


@app.get("/api/catalog")
def catalog() -> dict:
    return {
        "cars": [{"key": c.key, "brand": c.brand, "model": c.model, "variant": c.variant, "fuel": c.fuel, "segment": c.segment, "exShowroom": c.ex_showroom, "art": c.art} for c in CARS],
        "cities": list(CITIES),
        "languages": voice_mod.LANGUAGES,
    }


@app.get("/api/fairprice", response_model=FairPrice)
def fairprice(car: str, city: str) -> FairPrice:
    try:
        return estimate(car, city)
    except KeyError as e:
        raise HTTPException(404, f"Unknown car or city: {e}") from e


# ---- Voice (Gemini transcription + speech, every major Indian language) ---------------------------

AUDIO_TYPES = ("audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "audio/x-wav", "audio/aac")


@app.post("/api/voice/transcribe", response_model=voice_mod.Transcript)
async def voice_transcribe(audio: UploadFile = File(...), hint: str = Form("auto"), context: str = Form("")) -> voice_mod.Transcript:
    mime = (audio.content_type or "").split(";")[0]
    if mime not in AUDIO_TYPES:
        raise HTTPException(415, f"Unsupported audio type {audio.content_type}")
    data = await audio.read()
    if len(data) > 4 * 1024 * 1024:
        raise HTTPException(413, "Recording is too long (max ~60 s).")
    if len(data) < 1200:
        return voice_mod.Transcript(transcript="", language=hint if hint != "auto" else "en")
    try:
        return await voice_mod.transcribe(data, mime, hint, context)
    except Exception as e:  # noqa: BLE001
        raise _ai_error(e) from e


class TtsIn(BaseModel):
    text: str = Field(min_length=1, max_length=1200)
    language: str = "en"


@app.post("/api/tts")
async def tts(body: TtsIn) -> Response:
    wav = await voice_mod.speak(body.text, body.language)
    if wav is None:
        return Response(status_code=204)  # browser falls back to its own voice
    return Response(content=wav, media_type="audio/wav")


# ---- Google Pay (TEST environment) -------------------------------------------------------------

BLOCK_AMOUNT = 10000


class GooglePayIn(BaseModel):
    draft: WantDraft
    buyerName: str = Field(min_length=1, max_length=60)
    amount: int
    paymentData: dict  # Google Pay PaymentData (TEST token)


@app.post("/api/payments/googlepay")
def googlepay(body: GooglePayIn) -> dict:
    """Records the refundable ₹10,000 commitment made through Google Pay (TEST environment).
    Production: forward paymentMethodData.tokenizationData.token to the PSP (e.g. Razorpay/Stripe)
    as an authorisation hold, or use UPI Reserve Pay, and capture only when the buyer accepts a deal."""
    if body.amount != BLOCK_AMOUNT:
        raise HTTPException(400, "The commitment block is always ₹10,000")
    pm = body.paymentData.get("paymentMethodData") or {}
    token = (pm.get("tokenizationData") or {}).get("token")
    if not token:
        raise HTTPException(400, "Google Pay did not return a payment token")
    want = store.add_want(body.draft, body.buyerName, True)
    block = store.add_block({
        "wantId": want.id, "amount": BLOCK_AMOUNT, "currency": "INR", "method": "google_pay", "environment": "TEST",
        "cardNetwork": (pm.get("info") or {}).get("cardNetwork"), "cardDetails": (pm.get("info") or {}).get("cardDetails"),
        "status": "authorized_test",
    })
    return {"ok": True, "want": want.model_dump(), "block": block}


@app.get("/api/dealer/pools", response_model=list[DealerView])
def dealer_pools() -> list[DealerView]:
    return [dealer_view(p) for p in store.list_pools()]


@app.post("/api/demo/reset")
def demo_reset() -> dict:
    if os.environ.get("K_SERVICE"):  # running on Cloud Run
        raise HTTPException(403, "Disabled in production")
    store.reset()
    return {"ok": True}


# ---- Toli Desk: collective buying of any goods ---------------------------------------------------


class DeskToolIn(BaseModel):
    args: dict = Field(default_factory=dict)


class DeskAgentIn(BaseModel):
    buyer: str = "annapoorna"
    messages: list[desk_agent.DeskMsg]
    profile: dict = Field(default_factory=dict)  # what the buyer told Toli at sign-up (delivery place, time, limits)


class DecideIn(BaseModel):
    approve: bool
    by: str = "buyer"


@app.get("/api/desk")
def desk_state() -> dict:
    return desk.snapshot()


@app.post("/api/desk/tools/{name}")
def desk_tool(name: str, body: DeskToolIn) -> dict:
    """Run one desk tool directly (the console's manual buttons, and tests). Same rules as the agent."""
    if name not in desk.TOOLS:
        raise HTTPException(404, "Unknown tool")
    result, summary, ok = desk.run(name, body.args, actor="console")
    return {"ok": ok, "summary": summary, "result": result}


class DeskGPayIn(BaseModel):
    order_id: str
    paymentData: dict  # Google Pay PaymentData from the TEST environment


@app.post("/api/desk/pay/googlepay")
def desk_googlepay(body: DeskGPayIn) -> dict:
    """The buyer paid their share through Google Pay (TEST): check a token came back, then hold every share."""
    pm = body.paymentData.get("paymentMethodData") or {}
    if not (pm.get("tokenizationData") or {}).get("token"):
        raise HTTPException(400, "Google Pay did not return a payment token")
    info = pm.get("info") or {}
    try:
        r = desk.secure_payment_googlepay(body.order_id, str(info.get("cardNetwork") or ""), str(info.get("cardDetails") or ""))
    except desk.ToolError as e:
        raise HTTPException(409, str(e)) from e
    return {"ok": True, "summary": "Held with Google Pay (TEST)", "result": r}


@app.post("/api/desk/approvals/{approval_id}")
def desk_decide(approval_id: str, body: DecideIn) -> dict:
    """The human approval button. Not exposed to the model."""
    try:
        return desk.decide_approval(approval_id, body.approve, body.by)
    except desk.ToolError as e:
        raise HTTPException(409, str(e)) from e


@app.post("/api/desk/agent", response_model=desk_agent.DeskReply)
async def desk_chat(body: DeskAgentIn) -> desk_agent.DeskReply:
    try:
        return await desk_agent.respond(body.messages, body.buyer, body.profile)
    except Exception as e:  # noqa: BLE001
        raise _ai_error(e) from e


@app.post("/api/desk/proof")
async def desk_proof(order_id: str = Form(...), photo: UploadFile = File(...), observed_qty: float = Form(0), vin: str = Form(""), odometer_km: float = Form(-1)) -> dict:
    """Vision Proof from a photo: Gemini describes it, then code runs verify_delivery."""
    from .desk import proof as proof_mod

    order = desk.snapshot_order(order_id)
    if not order:
        raise HTTPException(404, "No such order")
    if photo.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(415, "Send a JPEG, PNG or WebP photo")
    data = await photo.read()
    if len(data) > config.MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Photo too large")
    try:
        reading, source = await proof_mod.read_photo(data, photo.content_type, order["goodName"])
    except Exception as e:  # noqa: BLE001
        raise _ai_error(e) from e
    grade = reading.grade if reading.grade != "unclear" else ""
    args = {"order_id": order_id, "observed_qty": observed_qty or order["qty"], "grade": grade,
            "vin": vin or (reading.vin or ""), "odometer_km": odometer_km if odometer_km >= 0 else (reading.odometer_km if reading.odometer_km is not None else -1),
            "notes": reading.what + (" Defects: " + ", ".join(reading.defects) if reading.defects else "")}
    result, summary, ok = desk.run("verify_delivery", args, actor="vision")
    from .desk import photos

    uri = await asyncio.to_thread(photos.save, order_id, data, photo.content_type)
    if uri:
        desk.attach_photo(order_id, uri)
    return {"ok": ok, "summary": summary, "reading": reading.model_dump(), "source": source, "result": result, "photo": uri}


@app.post("/api/desk/reset")
def desk_reset() -> dict:
    # The demo desk can be reset on Cloud Run only when TOLI_ALLOW_RESET=1 (fictional demo data, no real money).
    if os.environ.get("K_SERVICE") and os.environ.get("TOLI_ALLOW_RESET") != "1":
        raise HTTPException(403, "Disabled in production")
    desk.reset()
    return {"ok": True}


# ---- Phone line: Plivo / Exotel into Gemini Live (app/phone.py) --------------------------------------------


def _base(request: Request) -> str:
    """The public address the phone provider calls back on: the Cloud Run URL in production."""
    if os.environ.get("TOLI_PUBLIC_URL"):
        return os.environ["TOLI_PUBLIC_URL"].rstrip("/")
    host = request.headers.get("x-forwarded-host") or request.headers.get("host", "")
    proto = "https" if os.environ.get("K_SERVICE") else request.headers.get("x-forwarded-proto", request.url.scheme)
    return f"{proto}://{host}"


@app.get("/api/phone/status")
def phone_status() -> dict:
    from . import phone

    return phone.status()


class PhoneCallBody(BaseModel):
    pool_id: str
    seller_id: str
    phone: int = 0
    provider: str = ""  # plivo | twilio | exotel; empty = the default order


@app.post("/api/phone/call")
def phone_call(body: PhoneCallBody, request: Request) -> dict:
    from . import phone

    try:
        prov = body.provider if body.provider in phone.PROVIDERS else ""
        return phone.place_call(body.pool_id, body.seller_id, _base(request), body.phone, provider=prov)
    except phone.PhoneError as e:
        raise HTTPException(e.code, str(e)) from e
    except desk.ToolError as e:
        raise HTTPException(400, str(e)) from e


@app.get("/api/phone/calls")
def phone_calls(limit: int = 20) -> list[dict]:
    from . import phone

    return phone.recent_calls(min(limit, 50))


@app.get("/api/phone/calls/{call_id}")
def phone_call_get(call_id: str) -> dict:
    from . import phone

    c = phone.get_call(call_id)
    if not c:
        raise HTTPException(404, "No such call")
    return c


# ---- WhatsApp: buyers talk to the desk agent by text or voice note (app/whatsapp.py) ----------------------


@app.get("/api/whatsapp/status")
def whatsapp_status() -> dict:
    from . import whatsapp

    return whatsapp.status()


@app.get("/api/whatsapp/webhook")
def whatsapp_verify(request: Request) -> Response:
    from . import whatsapp

    q = request.query_params
    ch = whatsapp.verify(q.get("hub.mode"), q.get("hub.verify_token"), q.get("hub.challenge"))
    return Response(ch, media_type="text/plain") if ch is not None else Response(status_code=403)


@app.post("/api/whatsapp/webhook")
async def whatsapp_webhook(request: Request) -> Response:
    from . import whatsapp

    raw = await request.body()
    if not whatsapp.signature_ok(raw, request.headers.get("x-hub-signature-256")):
        return Response(status_code=401)
    try:
        body = json.loads(raw or b"{}")
    except ValueError:
        return Response(status_code=400)
    # Answered before returning 200: Cloud Run may pause the CPU after the response. Duplicates from Meta's
    # retries are dropped by message id.
    for m in whatsapp.messages_in(body):
        try:
            log.info("whatsapp: %s", await whatsapp.handle(m, _base(request)))
        except Exception as e:  # noqa: BLE001 - one bad message must not make Meta retry the whole batch
            log.warning("whatsapp message failed: %s", e)
    return Response(status_code=200)


@app.post("/api/whatsapp/twilio")
async def whatsapp_twilio(request: Request) -> Response:
    """Twilio WhatsApp (sandbox or own sender): signed form posts. The reply goes out through Twilio's REST API,
    so the webhook answers with empty TwiML."""
    from . import whatsapp

    form = {k: str(v) for k, v in (await request.form()).items()}
    url = _base(request) + request.url.path
    if not whatsapp.twilio_signature_ok(url, form, request.headers.get("x-twilio-signature")):
        return Response(status_code=401)
    m = whatsapp.twilio_message(form)
    if m:
        try:
            log.info("whatsapp(twilio): %s", await whatsapp.handle(m, _base(request)))
        except Exception as e:  # noqa: BLE001
            log.warning("whatsapp(twilio) message failed: %s", e)
    return Response('<?xml version="1.0" encoding="UTF-8"?><Response></Response>', media_type="text/xml")


class WhatsAppSendBody(BaseModel):
    text: str
    phone: int = 0


@app.post("/api/whatsapp/send")
async def whatsapp_send(body: WhatsAppSendBody) -> dict:
    from . import phone, whatsapp

    nums = whatsapp.allowlist()
    if not nums:
        raise HTTPException(503, "No demo phones set (WHATSAPP_ONLY_TO / CALL_ONLY_TO)")
    try:
        return {"ok": True, "id": await whatsapp.send_text(nums[body.phone % len(nums)], body.text[:1000])}
    except whatsapp.WhatsAppError as e:
        raise HTTPException(e.status, str(e)) from e


@app.get("/api/metrics")
def metrics() -> dict:
    """Measured numbers only: voice turn latency (p50/p95), tool latency, fallbacks used."""
    from . import phone

    return phone.metrics()


@app.post("/api/phone/plivo/answer")
async def plivo_answer(request: Request, key: str = "", call: str = "") -> Response:
    from . import phone

    if not phone.key_ok(key):
        raise HTTPException(403)
    phone.mark_ringing(call)
    return Response(phone.plivo_answer_xml(_base(request), call), media_type="application/xml")


@app.post("/api/phone/plivo/hangup")
async def plivo_hangup(request: Request, key: str = "", call: str = "") -> dict:
    from . import phone

    if not phone.key_ok(key):
        raise HTTPException(403)
    form = await request.form()
    status_text = str(form.get("CallStatus") or form.get("HangupCause") or "")
    await asyncio.to_thread(phone.call_ended, call, status_text, _base(request))
    return {"ok": True}


@app.post("/api/phone/twilio/answer")
async def twilio_answer(request: Request, key: str = "", call: str = "") -> Response:
    from . import phone

    if not phone.key_ok(key):
        raise HTTPException(403)
    phone.mark_ringing(call)
    return Response(phone.twilio_answer_xml(_base(request), call), media_type="text/xml")


@app.post("/api/phone/twilio/status")
async def twilio_status(request: Request, key: str = "", call: str = "") -> dict:
    from . import phone

    if not phone.key_ok(key):
        raise HTTPException(403)
    form = await request.form()
    await asyncio.to_thread(phone.call_ended, call, str(form.get("CallStatus") or ""), _base(request))
    return {"ok": True}


@app.websocket("/api/phone/twilio/stream")
async def twilio_stream(ws: WebSocket) -> None:
    from . import phone

    await phone.stream(ws, "twilio")  # key checked from the start frame's custom parameters


@app.post("/api/phone/exotel/status")
async def exotel_status(request: Request, key: str = "", call: str = "") -> dict:
    from . import phone

    if not phone.key_ok(key):
        raise HTTPException(403)
    try:
        body = await request.json()
    except Exception:  # noqa: BLE001
        body = dict(await request.form())
    status_text = str(body.get("Status") or body.get("status") or "")
    await asyncio.to_thread(phone.call_ended, call or str(body.get("CustomField") or ""), status_text, _base(request))
    return {"ok": True}


@app.websocket("/api/phone/plivo/stream")
async def plivo_stream(ws: WebSocket) -> None:
    from . import phone

    if not phone.key_ok(ws.query_params.get("key")):
        await ws.close(code=4403)
        return
    await phone.stream(ws, "plivo")


@app.websocket("/api/phone/exotel/stream")
async def exotel_stream(ws: WebSocket) -> None:
    # Exotel's address is typed into its flow once, so it carries no key: a stream is admitted only for a
    # call Toli placed in the last few minutes (see phone.stream).
    from . import phone

    await phone.stream(ws, "exotel")


# ---- Audit trail and visitor analytics -----------------------------------------------------------
# The browser sends a "view" when a screen opens and a "leave" when it closes; the middleware records every
# change made through the API. Stored in Firestore (audit_events, audit_visitors); see app/audit.py.


def _who(request: Request) -> dict:
    h = request.headers
    return {"vid": h.get("x-toli-visitor", ""), "sid": h.get("x-toli-session", ""), "ua": h.get("user-agent", ""),
            "ip": h.get("x-forwarded-for") or (request.client.host if request.client else "")}


@app.middleware("http")
async def audit_actions(request: Request, call_next):
    if not audit.tracked(request.method, request.url.path):
        return await call_next(request)
    t0 = time.perf_counter()
    status = 500
    try:
        resp = await call_next(request)
        status = resp.status_code
        return resp
    finally:
        ms = round((time.perf_counter() - t0) * 1000)
        w = _who(request)
        asyncio.get_running_loop().run_in_executor(None, lambda: audit.record(
            "action", vid=w["vid"], sid=w["sid"], ua=w["ua"], ip=w["ip"], path=request.url.path,
            detail=audit.action_label(request.url.path), extra={"status": status, "ms": ms, "method": request.method}))


class AuditIn(BaseModel):
    kind: str = Field(pattern="^(view|leave|identify)$")
    vid: str = Field(min_length=4, max_length=40)
    sid: str = Field(default="", max_length=40)
    path: str = Field(default="", max_length=160)
    ref: str = Field(default="", max_length=300)
    ms: float | None = None
    lang: str = Field(default="", max_length=20)
    tz: str = Field(default="", max_length=40)
    screen: str = Field(default="", max_length=20)
    theme: str = Field(default="", max_length=10)
    phone: str = Field(default="", max_length=20)
    role: str = Field(default="", max_length=40)
    business: str = Field(default="", max_length=80)


@app.post("/api/audit/event", status_code=204)
async def audit_event(body: AuditIn, request: Request) -> Response:
    w = _who(request)
    extra = {"ref": body.ref, "lang": body.lang, "tz": body.tz, "screen": body.screen, "theme": body.theme,
             "phone": audit.mask_phone(body.phone), "role": body.role, "business": body.business}
    if body.ms is not None:
        extra["ms"] = round(max(0.0, min(body.ms, 6 * 3600 * 1000)))
    detail = {"view": "Opened", "leave": "Left", "identify": "Signed in / onboarded"}[body.kind]
    await asyncio.to_thread(audit.record, body.kind, vid=body.vid, sid=body.sid, path=body.path, ua=w["ua"], ip=w["ip"], detail=detail, extra=extra)
    return Response(status_code=204)


@app.get("/api/audit/summary")
def audit_summary(days: int = 14, bots: bool = False) -> dict:
    return audit.summary(days, bots)


@app.get("/api/audit/events")
def audit_events(limit: int = 200, kind: str = "", vid: str = "", bots: bool = False, before: str = "") -> list[dict]:
    return audit.events(max(1, min(limit, 1000)), kind, vid, bots, before)


@app.get("/api/audit/export.csv", include_in_schema=False)
def audit_export(days: int = 30) -> Response:
    return Response(audit.csv_text(days), media_type="text/csv", headers={"Content-Disposition": "attachment; filename=toli-audit.csv"})


# ---- ADK agent team (Google Agent Development Kit) -----------------------------------------------
# Orchestrator + Fusion, Caller, Deal, Human, Credit (A2A), Pay, Vision (A2A). See app/adk/team.py.
from .adk import team as adk_team  # noqa: E402

adk_team.mount_a2a(app)  # A2A JSON-RPC + agent cards at /a2a/credit and /a2a/vision (before the web catch-all)


class AdkRunIn(BaseModel):
    buyer_id: str = Field(default="annapoorna", max_length=40)
    good: str = Field(default="onion", max_length=40)
    qty: float = Field(default=150, gt=0, le=100000)
    needed_by: str = Field(default="", max_length=20)


@app.get("/api/adk/team")
def adk_team_info() -> dict:
    return adk_team.team()


@app.post("/api/adk/runs")
async def adk_run(body: AdkRunIn) -> dict:
    try:
        return await adk_team.start(body.buyer_id, body.good, body.qty, body.needed_by)
    except RuntimeError as e:
        raise HTTPException(409, str(e)) from e
    except ValueError as e:
        raise HTTPException(400, str(e)) from e


@app.get("/api/adk/runs")
async def adk_runs(limit: int = 10) -> list[dict]:
    return await adk_team.recent(max(1, min(limit, 50)))


@app.get("/api/adk/runs/{run_id}")
async def adk_run_get(run_id: str) -> dict:
    r = await adk_team.get(run_id)
    if not r:
        raise HTTPException(404, "No such run")
    return r


@app.post("/api/adk/runs/{run_id}/resume")
async def adk_run_resume(run_id: str) -> dict:
    try:
        return await adk_team.resume(run_id)
    except KeyError as e:
        raise HTTPException(404, "No such run") from e
    except RuntimeError as e:
        raise HTTPException(409, str(e)) from e
    except ValueError as e:
        raise HTTPException(400, str(e)) from e


# ---- Web app (built PWA) -----------------------------------------------------------------------

if os.path.isdir(config.STATIC_DIR):
    app.mount("/assets", StaticFiles(directory=os.path.join(config.STATIC_DIR, "assets")), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        candidate = os.path.join(config.STATIC_DIR, path)
        if path and os.path.isfile(candidate):
            return FileResponse(candidate)
        return FileResponse(os.path.join(config.STATIC_DIR, "index.html"))
