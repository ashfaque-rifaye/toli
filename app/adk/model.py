"""Models for the ADK agents.

ToliGemini is an ADK `BaseLlm` that sends every agent turn through app/gemini.py's router, so ADK keeps the
founder's rules: the free AI Studio key first, billed Vertex AI only on limits, the daily cost guard, and the
usage trace at /api/usage.

ScriptedPlanner is an ADK `BaseLlm` that plans without a model: it reads the conversation (the task and the tool
results so far) and emits the next function call, the same way the model would. It runs the whole ADK team in
tests and offline, and it takes over a turn when Gemini can't be reached, so the desk never stalls.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from typing import Any, AsyncGenerator, Callable

from google.adk.models.base_llm import BaseLlm
from google.adk.models.llm_request import LlmRequest
from google.adk.models.llm_response import LlmResponse
from google.genai import types

from .. import config, gemini

log = logging.getLogger("toli.adk")

# planner(task, [(tool name, response dict)]) -> ("call", name, args) | ("say", text)
Plan = Callable[[str, list[tuple[str, dict]]], tuple]
PLANS: dict[str, Plan] = {}


def read_request(req: LlmRequest) -> tuple[str, list[tuple[str, dict]]]:
    """The latest task (the last user text) and the tool results since then, from an ADK request.
    Earlier turns in the same session (before a resume) are history, not the task at hand."""
    contents = list(req.contents or [])
    start = 0
    for i, c in enumerate(contents):
        if c.role == "user" and any(p.text for p in c.parts or []):
            start = i
    task = next((p.text for p in contents[start].parts or [] if p.text), "") if contents else ""
    seen = [(p.function_response.name, dict(p.function_response.response or {}))
            for c in contents[start + 1:] for p in c.parts or [] if p.function_response]
    return task, seen


def _response(step: tuple, source: str) -> LlmResponse:
    if step[0] == "call":
        part = types.Part(function_call=types.FunctionCall(name=step[1], args=step[2]))
    else:
        part = types.Part(text=step[1])
    return LlmResponse(content=types.Content(role="model", parts=[part]), custom_metadata={"source": source},
                       usage_metadata=types.GenerateContentResponseUsageMetadata(prompt_token_count=0, candidates_token_count=0))


class ScriptedPlanner(BaseLlm):
    """Plans each agent's next step in code. Used in tests, offline, and as the fallback for a failed model turn."""

    model: str = "scripted-planner"
    agent: str = ""

    async def generate_content_async(self, llm_request: LlmRequest, stream: bool = False) -> AsyncGenerator[LlmResponse, None]:
        task, seen = read_request(llm_request)
        yield _response(PLANS[self.agent](task, seen), "scripted")


class ToliGemini(BaseLlm):
    """Gemini for ADK, routed through the app's single Gemini entry point (free key first, Vertex on limits)."""

    model: str = config.MODEL_REASONING
    agent: str = ""
    backup: str = config.MODEL_FAST

    async def generate_content_async(self, llm_request: LlmRequest, stream: bool = False) -> AsyncGenerator[LlmResponse, None]:
        contents = _portable(llm_request.contents or [])
        if not contents or contents[-1].role != "user":
            contents.append(types.Content(role="user", parts=[types.Part(text="Continue.")]))
        base = llm_request.config or types.GenerateContentConfig()

        async def call(c, m: str, vertex: bool):
            cfg = base.model_copy(deep=True)
            cfg.automatic_function_calling = types.AutomaticFunctionCallingConfig(disable=True)
            cfg.http_options = None
            # ADK labels each request; only Vertex accepts labels (the AI Studio API rejects the field)
            cfg.labels = {**(cfg.labels or {}), "app": "toli", "purpose": f"adk-{self.agent}".replace("_", "-")} if vertex else None
            return await asyncio.wait_for(c.aio.models.generate_content(model=m, contents=contents, config=cfg), timeout=gemini._timeout(m, vertex))

        try:
            resp = await gemini.route(f"adk:{self.agent}", [self.model, self.backup], call=call)
            out = LlmResponse.create(resp)
            out.custom_metadata = {"source": "gemini", "model": self.model}
            if not out.content or not out.content.parts:
                raise RuntimeError("empty model turn")
            yield out
        except Exception as e:  # noqa: BLE001 - the planner keeps the desk moving; the trace shows the fallback
            log.warning("adk %s: Gemini turn failed (%s); scripted planner takes this turn", self.agent, e)
            task, seen = read_request(llm_request)
            r = _response(PLANS[self.agent](task, seen), "scripted-fallback")
            r.custom_metadata["error"] = f"{type(e).__name__}: {str(e)[:160]}"
            yield r


SKIP_SIGNATURE = b"skip_thought_signature_validator"


def _portable(contents: list[types.Content]) -> list[types.Content]:
    """Gemini 3 checks the thought signature on every past function call. A turn may come from another model
    (free-tier fallback) or from the code planner, so past calls carry the documented skip-validator signature
    and other parts drop theirs. A2A metadata on parts is dropped too. The model still sees every call and result."""
    out = []
    for c in contents:
        c = c.model_copy(deep=True)
        for p in c.parts or []:
            if getattr(p, "part_metadata", None) is not None:
                p.part_metadata = None  # set by the A2A converter; Vertex refuses the field
            if p.function_call:
                p.thought_signature = SKIP_SIGNATURE
            elif p.thought_signature:
                p.thought_signature = None
        out.append(c)
    return out


def model_for(agent: str, fast: bool = True) -> BaseLlm:
    if gemini.mock_mode() or config.ADK_PLANNER == "scripted":
        return ScriptedPlanner(agent=agent)
    return ToliGemini(agent=agent, model=config.MODEL_FAST if fast else config.MODEL_REASONING,
                      backup=config.MODEL_REASONING if fast else config.MODEL_FAST)


# ---------------------------------------------------------------- helpers the plans share
KV = re.compile(r"\b([a-z_]+)=([A-Za-z0-9_.\-]+)")


def kv(text: str) -> dict[str, str]:
    return {k: v.rstrip(".,") for k, v in KV.findall(text or "")}


def text_of(resp: Any) -> str:
    r = resp.get("result", resp) if isinstance(resp, dict) else resp
    return r if isinstance(r, str) else json.dumps(r, ensure_ascii=False, default=str)
