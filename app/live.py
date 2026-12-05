"""Live voice call with Toli: a WebSocket bridge between the browser and the Gemini Live API.

    browser mic (PCM16 16 kHz) ──ws──▶ FastAPI ──▶ Gemini Live (native audio, tools)
    browser speaker ◀── PCM16 24 kHz ──┘ ◀── audio + transcripts + tool calls

* The key stays on the server; the browser never sees it.
* Free AI Studio key ONLY. A live call never falls back to billed Vertex (founder's rule); if the free
  tier is unavailable the browser switches to the turn-based voice agent instead.
* Tools are the same ones the chat agent uses (find Tolis, offers, fair price, X-ray, negotiate, draft a want).
  Joining or paying is never done by voice: a join comes back as a proposal the person confirms on screen.
* Each call is capped (CALL_MAX_S) so an open tab can't burn quota.
"""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import os
import time

from fastapi import WebSocket, WebSocketDisconnect
from google.genai import types

from . import gemini
from .agent import SYSTEM, TOOLS, run_tool
from .voice import LANGUAGES
from .desk import agent as desk_agent

log = logging.getLogger(__name__)

LIVE_MODELS = [m for m in os.environ.get("TOLI_LIVE_MODELS", "gemini-3.1-flash-live-preview,gemini-2.5-flash-native-audio-latest").split(",") if m]
CALL_MAX_S = int(os.environ.get("TOLI_CALL_MAX_S", "300"))
VOICE = "Kore"


def _system(lang: str) -> str:
    pref = f" The caller chose {LANGUAGES[lang]}: speak {LANGUAGES[lang]} unless they switch." if lang in LANGUAGES and lang != "en" else ""
    return (
        SYSTEM
        + "\n\nThis is a live VOICE call. Speak naturally and briefly: one or two sentences, then stop and let the caller talk. "
        "Say prices the Indian way, e.g. 'nineteen point seven five lakh'. Never read out ids, symbols or lists. "
        "Answer in the language the caller is speaking (any Indian language or English)."
        + pref
        + " Start by greeting the caller in one short sentence and asking which car and city they have in mind."
    )


async def _send(ws: WebSocket, msg: dict) -> None:
    await ws.send_text(json.dumps(msg, ensure_ascii=False, default=str))


async def call(ws: WebSocket) -> None:
    await ws.accept()
    lang = ws.query_params.get("lang", "auto")
    mode = ws.query_params.get("mode", "cars")  # "desk" = collective buying desk (any goods)
    buyer = ws.query_params.get("buyer", "annapoorna")
    client = gemini.studio_client()
    if gemini.mock_mode() or client is None:
        await _send(ws, {"type": "unavailable", "reason": "Live voice needs the AI Studio key; using the standard voice agent."})
        await ws.close()
        return

    cfg = types.LiveConnectConfig(
        response_modalities=["AUDIO"],
        system_instruction=desk_agent.system_prompt(buyer, voice=True) if mode == "desk" else _system(lang),
        tools=desk_agent.TOOLS if mode == "desk" else TOOLS,
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
        speech_config=types.SpeechConfig(voice_config=types.VoiceConfig(prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=VOICE))),
    )
    started = time.perf_counter()
    last_err: Exception | None = None
    connected = False
    for model in LIVE_MODELS:
        try:
            async with client.aio.live.connect(model=model, config=cfg) as session:
                connected = True
                await _send(ws, {"type": "ready", "model": "Gemini Live", "maxSeconds": CALL_MAX_S})
                gemini._record("studio", model, "live_call", started, True, None)
                if mode == "desk":
                    async def tool_fn(name, args):
                        return await desk_agent.run_tool(name, args, buyer)
                else:
                    tool_fn = run_tool
                await _bridge(ws, session, tool_fn)
                return
        except WebSocketDisconnect:
            return
        except Exception as e:  # noqa: BLE001 - try the next live model, then tell the browser to fall back
            last_err = e
            gemini._record("studio", model, "live_call", started, False, None, note=type(e).__name__)
            log.warning("live model %s failed: %s", model, str(e)[:200])
            if connected:  # failed mid-call: don't silently restart with another model
                break
    try:
        await _send(ws, {"type": "unavailable", "reason": f"Live voice is busy ({type(last_err).__name__}); using the standard voice agent."})
        await ws.close()
    except Exception:  # noqa: BLE001
        pass


async def _bridge(ws: WebSocket, session, tool_fn=run_tool) -> None:
    deadline = time.monotonic() + CALL_MAX_S
    # Ask the model to greet first so the call feels like a call.
    await session.send_realtime_input(text="(The caller has just connected.)")

    async def upstream() -> None:
        while True:
            msg = await ws.receive()
            if msg.get("type") == "websocket.disconnect":
                raise WebSocketDisconnect()
            if msg.get("bytes"):
                await session.send_realtime_input(audio=types.Blob(data=msg["bytes"], mime_type="audio/pcm;rate=16000"))
            elif msg.get("text"):
                data = json.loads(msg["text"])
                if data.get("type") == "text" and data.get("text"):
                    await session.send_realtime_input(text=str(data["text"])[:1000])
                elif data.get("type") == "image" and data.get("data"):  # one camera frame (JPEG, base64) for Vision Proof
                    raw = base64.b64decode(data["data"])
                    if len(raw) <= 600_000:
                        await session.send_realtime_input(video=types.Blob(data=raw, mime_type="image/jpeg"))
                elif data.get("type") == "end":
                    return

    async def downstream() -> None:
        while True:
            async for m in session.receive():
                if m.tool_call:
                    responses = []
                    for fc in m.tool_call.function_calls or []:
                        args = dict(fc.args or {})
                        await _send(ws, {"type": "step", "tool": fc.name, "args": args, "summary": "working…"})
                        t0 = time.perf_counter()
                        result, summary, card, prop = await tool_fn(fc.name, args)
                        await _send(ws, {"type": "step", "tool": fc.name, "args": args, "summary": summary, "done": True,
                                         "ok": "error" not in result, "ms": round((time.perf_counter() - t0) * 1000, 1)})
                        if card:
                            await _send(ws, {"type": "card", "card": card if isinstance(card, dict) else card.model_dump()})
                        if prop:
                            await _send(ws, {"type": "proposal", "proposal": prop})
                        responses.append(types.FunctionResponse(id=fc.id, name=fc.name, response={"result": json.loads(json.dumps(result, default=str))}))
                    await session.send_tool_response(function_responses=responses)
                um = getattr(m, "usage_metadata", None)
                if um:  # real token counts -> the console's live cost meter
                    det = lambda xs: {str(getattr(d.modality, "value", d.modality)).lower(): d.token_count for d in (xs or [])}  # noqa: E731
                    await _send(ws, {"type": "usage", "prompt": um.prompt_token_count, "response": um.response_token_count,
                                     "total": um.total_token_count, "in": det(um.prompt_tokens_details), "out": det(um.response_tokens_details)})
                sc = m.server_content
                if not sc:
                    continue
                if sc.model_turn:
                    for p in sc.model_turn.parts or []:
                        if p.inline_data and p.inline_data.data:
                            await ws.send_bytes(p.inline_data.data)
                if sc.input_transcription and sc.input_transcription.text:
                    await _send(ws, {"type": "user", "text": sc.input_transcription.text})
                if sc.output_transcription and sc.output_transcription.text:
                    await _send(ws, {"type": "agent", "text": sc.output_transcription.text})
                if sc.interrupted:
                    await _send(ws, {"type": "interrupted"})
                if sc.turn_complete:
                    await _send(ws, {"type": "turn_complete"})

    async def timer() -> None:
        await asyncio.sleep(max(0.0, deadline - time.monotonic()))
        await _send(ws, {"type": "ended", "reason": "time_limit"})

    tasks = [asyncio.create_task(t()) for t in (upstream, downstream, timer)]
    try:
        done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for t in pending:
            t.cancel()
        for t in done:
            if t.exception() and not isinstance(t.exception(), WebSocketDisconnect):
                raise t.exception()  # type: ignore[misc]
    finally:
        try:
            await ws.close()
        except Exception:  # noqa: BLE001
            pass
