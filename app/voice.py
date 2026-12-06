"""Voice for the agent, via Gemini (free AI Studio key first, Vertex fallback):
  * transcribe(): any major Indian language or English -> text + detected language;
  * speak(): reply text -> natural speech (WAV) in the same language.
Works in every browser because the browser only records audio; recognition happens in Gemini."""

from __future__ import annotations

import io
import os
import re
import wave
from typing import Optional

from google.genai import types
from pydantic import BaseModel, Field

from . import config, gemini

# Major languages spoken across India, plus English.
LANGUAGES: dict[str, str] = {
    "en": "English", "hi": "Hindi", "bn": "Bengali", "te": "Telugu", "mr": "Marathi", "ta": "Tamil", "ur": "Urdu",
    "gu": "Gujarati", "kn": "Kannada", "ml": "Malayalam", "or": "Odia", "pa": "Punjabi", "as": "Assamese",
}
TTS_MODEL = os.environ.get("TOLI_TTS_MODEL", "gemini-3.8-flash-tts")


class Transcript(BaseModel):
    transcript: str = Field(description="Exactly what was said, in the original script (Devanagari, Tamil, Bengali...). Hinglish stays in Latin script.")
    language: str = Field(description="ISO 639-1 code of the spoken language, e.g. hi, ta, bn, te, mr, en")


async def transcribe(audio: bytes, mime_type: str, hint: Optional[str] = None, context: str = "") -> Transcript:
    if gemini.mock_mode():
        return Transcript(transcript="Mujhe Pune mein Creta automatic chahiye, 20 lakh tak", language="hi")
    # The hint is soft: it is only the language they used last time. Always trust what you actually hear.
    hint_txt = (f" Their previous message was in {LANGUAGES.get(hint, hint)}, but people switch languages: transcribe the language you actually hear." if hint and hint != "auto" else
                " Do not assume a language from the city: many people here speak plain English.")
    ctx_txt = f' Toli had just asked: "{context[:300]}". Use it only to spell names, goods and numbers correctly; never put words in their mouth.' if context.strip() else ""
    system = (
        "You transcribe short voice messages from Indian buyers and sellers (kitchens, shops, housing societies, traders, "
        "farmers, agents, car buyers) talking to Toli, a buying assistant. Tamil speakers often mix English: when they "
        "speak Tamil, write Tamil script; English words they use stay in Latin letters. Languages: "
        + ", ".join(LANGUAGES.values())
        + ". First identify the spoken language carefully (Bengali is not Hindi; Punjabi is not Hindi; Urdu is not Hindi), "
        "then write exactly what was said in THAT language's native script: Hindi/Marathi = Devanagari, Bengali/Assamese = "
        "Bengali-Assamese script, Telugu = Telugu script, Tamil = Tamil script, Kannada = Kannada script, Malayalam = Malayalam "
        "script, Gujarati = Gujarati script, Punjabi = Gurmukhi, Odia = Odia script, Urdu = Perso-Arabic. Only Hinglish or "
        "English speech is written in Latin script. Car and brand names stay in Latin letters (Creta, Nexon EV, XUV 3XO)."
        + hint_txt + ctx_txt
        + " Write numbers, prices and quantities as digits (200 kg, Rs 31). Keep every word they said, including fillers that carry meaning; "
        "do not translate, summarise or correct grammar. Transcribe ONLY the main speaker's clear words. Never guess or fill in words "
        "you cannot hear, never complete a sentence from the context, and ignore background voices, TV, traffic and Toli's own voice "
        "echoing back. If it is silence, noise or unclear, return an empty transcript."
    )
    # Recognition is the core of Toli, so it runs on the full Flash model (better with accents, code-mixing and noise),
    # falling back to Flash-Lite only if Flash fails.
    return await gemini.generate_structured(
        Transcript,
        [types.Part.from_bytes(data=audio, mime_type=mime_type), "Transcribe this voice message."],
        purpose="voice_transcribe",
        system=system,
    )


def _wav(pcm: bytes, rate: int = 24000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    return buf.getvalue()


def speakable(text: str) -> str:
    t = re.sub(r"\*\*(.+?)\*\*", r"\1", text)
    t = re.sub(r"[*_`#>]", "", t)
    return t.strip()[:600]


async def speak(text: str, language: str = "en") -> Optional[bytes]:
    """Returns WAV bytes, or None if speech isn't available (the browser then uses its own voice)."""
    if gemini.mock_mode() or not text.strip():
        return None
    lang = LANGUAGES.get(language, "its own language")
    # Verbatim only: the voice must say exactly what the agent decided, never improvise.
    # Send ONLY the text: any instruction wrapper makes the speech model improvise or read the
    # instruction aloud. The voice must say exactly what the agent decided.
    del lang
    prompt = speakable(text)

    async def run(c, m, vertex):
        cfg = types.GenerateContentConfig(
            response_modalities=["AUDIO"],
            speech_config=types.SpeechConfig(voice_config=types.VoiceConfig(prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name="Kore"))),
            **({"labels": gemini.labels("voice_tts")} if vertex else {}),
        )
        return await c.aio.models.generate_content(model=m, contents=prompt, config=cfg)

    try:
        # The free AI Studio key has no speech model, so Gemini TTS runs on Vertex (Google Cloud credits, daily cap).
        resp = await gemini.route("voice_tts", [TTS_MODEL], call=run, vertex_only=True)
    except Exception:  # noqa: BLE001
        return None
    part = resp.candidates[0].content.parts[0].inline_data if resp.candidates else None
    if not part or not part.data:
        return None
    mime = part.mime_type or ""
    if "wav" in mime:
        return part.data
    rate = int(mime.split("rate=")[1].split(";")[0]) if "rate=" in mime else 24000
    return _wav(part.data, rate)
