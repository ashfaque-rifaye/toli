"""Gemini Embedding and Google Search grounding: free AI Studio key first, then Vertex AI on Google Cloud credits (capped daily).

* match(text): what a buyer typed in their own words ("vengayam", "cooking oil tin", "family SUV")
  is embedded with Gemini Embedding and compared with the Toli catalogue, so it lands on the right pool.
* market_check(good): Gemini with the Google Search tool reads today's public prices for an item
  and returns a short answer with its sources, so a buyer can check a pool price against the web.

In mock mode (tests, no key) both fall back to labelled, model-free answers.
"""

from __future__ import annotations

import asyncio
import math
import os
import re

from google import genai
from google.genai import types
from pydantic import BaseModel

from . import config, gemini
from .desk.goods import GOODS

EMBED_MODEL = os.environ.get("TOLI_EMBED_MODEL", "gemini-embedding-001")
EMBED_DIM = 768
_ALIASES = {
    "onion": "onion vengayam big onion red onion kanda pyaz sambar onion",
    "tomato": "tomato thakkali hybrid tomato country tomato",
    "oil": "sunflower oil cooking oil refined oil 15 litre tin ennai",
    "rice": "ponni rice raw rice boiled rice 26 kg bag arisi",
    "purifier": "RO water purifier drinking water filter society purifier",
    "suv": "SUV car Hyundai Creta family car automatic petrol car",
}


class Match(BaseModel):
    key: str
    name: str
    score: float


class MatchResult(BaseModel):
    text: str
    matches: list[Match]
    model: str  # the embedding model, or "lexical (mock)"


class Source(BaseModel):
    title: str
    url: str


class MarketCheck(BaseModel):
    good: str
    answer: str
    sources: list[Source]
    queries: list[str]
    model: str
    grounded: bool


def _doc(key: str) -> str:
    g = GOODS[key]
    return f"{g.name}. {g.name_ta}. {_ALIASES.get(key, '')}. Sold per {g.unit}. Category {g.category}."


_catalog_vecs: dict[str, list[float]] = {}
_lock = asyncio.Lock()


def _cos(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a)) or 1.0
    nb = math.sqrt(sum(y * y for y in b)) or 1.0
    return dot / (na * nb)


async def _embed(texts: list[str], task: str) -> list[list[float]]:
    async def run(c: genai.Client, m: str, vertex: bool):
        return await asyncio.wait_for(
            c.aio.models.embed_content(model=m, contents=texts, config=types.EmbedContentConfig(task_type=task, output_dimensionality=EMBED_DIM)),
            timeout=20,
        )

    resp = await gemini.route("semantic_match", [EMBED_MODEL], call=run)
    return [list(e.values or []) for e in resp.embeddings or []]


def _lexical(text: str) -> list[Match]:
    words = set(re.findall(r"[a-z஀-௿]+", text.lower()))
    out = []
    for k, g in GOODS.items():
        vocab = set(re.findall(r"[a-z஀-௿]+", _doc(k).lower()))
        hit = len(words & vocab)
        out.append(Match(key=k, name=g.name, score=round(hit / (len(words) or 1), 3)))
    return sorted(out, key=lambda m: -m.score)


async def match(text: str, top: int = 3) -> MatchResult:
    text = text.strip()[:300]
    if gemini.mock_mode():
        return MatchResult(text=text, matches=_lexical(text)[:top], model="lexical (mock)")
    async with _lock:
        if not _catalog_vecs:
            keys = list(GOODS)
            vecs = await _embed([_doc(k) for k in keys], "RETRIEVAL_DOCUMENT")
            _catalog_vecs.update(zip(keys, vecs))
    [q] = await _embed([text], "RETRIEVAL_QUERY")
    ms = [Match(key=k, name=GOODS[k].name, score=round(_cos(q, v), 3)) for k, v in _catalog_vecs.items()]
    ms.sort(key=lambda m: -m.score)
    return MatchResult(text=text, matches=ms[:top], model=EMBED_MODEL)


async def market_check(key: str, city: str = "Chennai") -> MarketCheck:
    g = GOODS[key]
    if gemini.mock_mode():
        return MarketCheck(good=key, answer=f"Sample answer (no live search in this copy): {g.name} lists near ₹{g.list_price:,.0f} per {g.unit}.",
                           sources=[], queries=[], model="mock", grounded=False)
    prompt = (f"What is today's typical wholesale or dealer price in {city}, India for: {g.name} (per {g.unit})? "
              "Answer in two short sentences with a rupee range and the date of the newest source. No preamble.")

    async def run(c: genai.Client, m: str, vertex: bool):
        cfg = types.GenerateContentConfig(tools=[types.Tool(google_search=types.GoogleSearch())], temperature=0.2, max_output_tokens=2048, thinking_config=types.ThinkingConfig(thinking_level="low"))
        return await asyncio.wait_for(c.aio.models.generate_content(model=m, contents=prompt, config=cfg), timeout=30)

    resp = await gemini.route("market_check", [config.MODEL_REASONING, config.MODEL_FAST], call=run)
    meta = resp.candidates[0].grounding_metadata if resp.candidates else None
    sources, seen = [], set()
    for ch in (getattr(meta, "grounding_chunks", None) or []):
        w = getattr(ch, "web", None)
        if w and w.uri and w.uri not in seen:
            seen.add(w.uri)
            sources.append(Source(title=w.title or w.domain or "Source", url=w.uri))
    return MarketCheck(good=key, answer=(resp.text or "").strip(), sources=sources[:5],
                       queries=list(getattr(meta, "web_search_queries", None) or []), model=getattr(resp, "model_version", None) or config.MODEL_REASONING,
                       grounded=bool(sources))
