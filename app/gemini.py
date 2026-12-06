"""Single entry point to Gemini.

Routing (founder's rule): the free-tier AI Studio key goes FIRST. Only when it is missing,
rate-limited (429 / RESOURCE_EXHAUSTED) or rejected does a call fall through to Vertex AI
(billed, labelled app=toli). Everything else follows Project Tesselle's pattern:
  * a daily cost guard, counted only for Vertex calls (the billed ones);
  * a trace of model, backend, tokens and latency at /api/usage.
"""

from __future__ import annotations

import asyncio
import contextvars
import functools
import logging
import time
from collections import Counter, deque
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, TypeVar

from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel

from . import config, identity

log = logging.getLogger(__name__)
T = TypeVar("T", bound=BaseModel)
R = TypeVar("R")


class BudgetExceeded(RuntimeError):
    """Raised when the daily cost guard refuses a (billed) Vertex call."""


class MockMode(RuntimeError):
    """Raised when TOLI_AI_MODE=mock: callers return labelled sample data instead."""


def mock_mode() -> bool:
    return config.AI_MODE == "mock"


# ---- Clients -----------------------------------------------------------------------------------


@functools.lru_cache(maxsize=1)
def studio_client() -> genai.Client | None:
    if not config.STUDIO_API_KEY:
        return None
    # No retries on 429: a free-tier limit should hand over to Vertex at once, not wait.
    return genai.Client(
        api_key=config.STUDIO_API_KEY,
        http_options=types.HttpOptions(
            timeout=60_000,
            retry_options=types.HttpRetryOptions(attempts=2, initial_delay=1.0, max_delay=4.0, http_status_codes=[500, 503, 504]),
        ),
    )


def _vertex_client(location: str, timeout_ms: int, attempts: int) -> genai.Client:
    c = genai.Client(
        vertexai=True,
        project=config.PROJECT,
        location=location,
        credentials=identity.credentials(),
        http_options=types.HttpOptions(
            timeout=timeout_ms,
            retry_options=types.HttpRetryOptions(
                attempts=attempts, initial_delay=1.5, max_delay=12.0, http_status_codes=[429, 500, 503, 504]
            ),
        ),
    )
    api = c._api_client
    base_url = (api._http_options.base_url or "") if api._http_options else ""
    if not api.vertexai or "aiplatform.googleapis.com" not in base_url:
        raise RuntimeError(f"Vertex client is not on aiplatform.googleapis.com (base_url={base_url!r}).")
    return c


@functools.lru_cache(maxsize=1)
def client() -> genai.Client:
    """Vertex AI client (billed fallback)."""
    return _vertex_client(config.GEMINI_LOCATION, 90_000, 4)


@functools.lru_cache(maxsize=1)
def fast_client() -> genai.Client:
    return _vertex_client(config.FAST_LOCATION, 60_000, 3)


def labels(purpose: str) -> dict[str, str]:
    return {"app": "toli", "purpose": purpose.replace("_", "-")[:63]}


# ---- Cost guard + trace ------------------------------------------------------------------------


@dataclass
class CallStats:
    at: str
    backend: str  # "studio" (free key) or "vertex" (billed)
    model: str
    purpose: str
    ok: bool
    latency_ms: int = 0
    prompt_tokens: int = 0
    output_tokens: int = 0
    note: str = ""


_vertex_today = {"day": "", "count": 0}
_backend_counts: Counter[str] = Counter()
_trace: deque[CallStats] = deque(maxlen=200)


def _guard_vertex() -> None:
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    if _vertex_today["day"] != day:
        _vertex_today.update(day=day, count=0)
    if _vertex_today["count"] >= config.DAILY_LLM_CALL_CAP:
        raise BudgetExceeded(f"Today's billed Vertex call limit ({config.DAILY_LLM_CALL_CAP}) was reached. This guard protects credits.")
    _vertex_today["count"] += 1


def usage() -> dict[str, Any]:
    return {
        "mode": "mock" if mock_mode() else "live",
        "project": config.PROJECT,
        "location": config.GEMINI_LOCATION,
        "models": {"reasoning": config.MODEL_REASONING, "fast": config.MODEL_FAST},
        "callsByBackend": dict(_backend_counts),
        "vertexCallsToday": _vertex_today["count"],
        "vertexDailyCap": config.DAILY_LLM_CALL_CAP,
        "recent": [asdict(s) for s in list(_trace)[-20:]],
    }


def _record(backend: str, model: str, purpose: str, started: float, ok: bool, usage_md: Any, note: str = "") -> None:
    s = CallStats(
        at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        backend=backend,
        model=model,
        purpose=purpose,
        ok=ok,
        latency_ms=int((time.perf_counter() - started) * 1000),
        note=note,
    )
    if usage_md is not None:
        s.prompt_tokens = usage_md.prompt_token_count or 0
        s.output_tokens = usage_md.candidates_token_count or 0
    _backend_counts[backend] += 1
    _trace.append(s)


def _is_limit(e: Exception) -> bool:
    """Limits, auth problems and 'model overloaded' all mean: try the next option."""
    if isinstance(e, (asyncio.TimeoutError, TimeoutError)):
        return True
    if isinstance(e, genai_errors.APIError):
        if e.code in (401, 403, 429, 500, 503, 504):
            return True
        text = str(e).upper()
        return "RESOURCE_EXHAUSTED" in text or "QUOTA" in text or "API_KEY_INVALID" in text
    return False


STUDIO_COOLDOWN_S = 300
STUDIO_DAILY_COOLDOWN_S = 3600  # a per-day quota won't come back in minutes: stop paying the wait for an hour
_studio_cooldown: dict[str, float] = {}
# Channels with a hard reply deadline (Twilio waits 15 s for a webhook) lower the free primary's patience.
primary_timeout_s: contextvars.ContextVar[float] = contextvars.ContextVar("primary_timeout_s", default=20.0)


def _daily_quota(e: Exception) -> bool:
    t = str(e).lower()
    return "perday" in t or "per day" in t or "per_day" in t


async def route(
    purpose: str,
    models: list[str],
    *,
    call: Callable[[genai.Client, str, bool], Awaitable[Any]],
    vertex_client: Callable[[], genai.Client] = client,
    studio_only: bool = False,
    vertex_only: bool = False,
) -> Any:
    """Free AI Studio key first (each model in `models`), then billed Vertex with models[0]
    (unless studio_only: then nothing billed is ever tried). vertex_only is for models the free
    key does not offer at all (Gemini TTS): those go straight to Vertex on the Google Cloud credits."""
    sc = None if vertex_only else studio_client()
    if sc is not None:
        for m in dict.fromkeys(models):
            if _studio_cooldown.get(m, 0) > time.monotonic():
                continue  # this free-tier model failed recently; don't make the user wait on it again
            started = time.perf_counter()
            try:
                resp = await call(sc, m, False)
                _record("studio", m, purpose, started, True, getattr(resp, "usage_metadata", None))
                return resp
            except Exception as e:  # noqa: BLE001
                _record("studio", m, purpose, started, False, None, note=f"{type(e).__name__} {getattr(e, 'code', '')}".strip())
                if not _is_limit(e):
                    raise
                _studio_cooldown[m] = time.monotonic() + (STUDIO_DAILY_COOLDOWN_S if _daily_quota(e) else STUDIO_COOLDOWN_S)
                log.warning("%s: AI Studio %s unavailable (%s); trying next", purpose, m, getattr(e, "code", e))
    if studio_only:
        raise RuntimeError(f"{purpose}: free-tier models unavailable (billed fallback disabled for this call)")
    _guard_vertex()
    m = models[0]
    started = time.perf_counter()
    resp = None
    try:
        resp = await call(vertex_client(), m, True)
        _record("vertex", m, purpose, started, True, getattr(resp, "usage_metadata", None))
        return resp
    except Exception:
        _record("vertex", m, purpose, started, False, getattr(resp, "usage_metadata", None))
        raise


def _timeout(model: str, vertex: bool) -> float:
    """Free-tier primary gets 20 s before we try the next option; everything else 45 s."""
    return primary_timeout_s.get() if (not vertex and model == config.MODEL_REASONING) else 45


# ---- Structured generation -----------------------------------------------------------------------


def _config(schema: type[BaseModel] | None, system: str | None, purpose: str, fast: bool, vertex: bool, **extra: Any) -> types.GenerateContentConfig:
    kw: dict[str, Any] = dict(
        system_instruction=system,
        temperature=0.1,
        max_output_tokens=4096,
        thinking_config=types.ThinkingConfig(thinking_level="minimal" if fast else "low"),
        **extra,
    )
    if schema is not None:
        kw.update(response_mime_type="application/json", response_schema=schema)
    if vertex:
        kw["labels"] = labels(purpose)  # labels exist on Vertex only
    return types.GenerateContentConfig(**kw)


async def generate_structured(
    schema: type[T],
    contents: Any,
    *,
    purpose: str,
    system: str | None = None,
    fast: bool = False,
) -> T:
    """Gemini call with a Pydantic response schema. Free key first, Vertex on limits."""
    if mock_mode():
        raise MockMode()
    models = [config.MODEL_FAST] if fast else [config.MODEL_REASONING, config.MODEL_FAST]

    async def run(c: genai.Client, m: str, vertex: bool):
        return await asyncio.wait_for(
            c.aio.models.generate_content(model=m, contents=contents, config=_config(schema, system, purpose, m == config.MODEL_FAST, vertex)),
            timeout=_timeout(m, vertex),
        )

    resp = await route(purpose, models, call=run, vertex_client=fast_client if fast else client)
    return resp.parsed if isinstance(resp.parsed, schema) else schema.model_validate_json(resp.text or "")


async def generate_with_tools(contents: list[types.Content], *, purpose: str, system: str, tools: list[types.Tool]) -> types.GenerateContentResponse:
    """One agent turn with function calling. Free key first, Vertex on limits."""
    if mock_mode():
        raise MockMode()
    async def run(c: genai.Client, m: str, vertex: bool):
        cfg = _config(
            None, system, purpose, m == config.MODEL_FAST, vertex,
            tools=tools,
            automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
        )
        return await asyncio.wait_for(c.aio.models.generate_content(model=m, contents=contents, config=cfg), timeout=_timeout(m, vertex))

    return await route(purpose, [config.MODEL_REASONING, config.MODEL_FAST], call=run)
