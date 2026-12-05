"""Toli's agent team, built with Google's Agent Development Kit (ADK), as drawn on the architecture slide.

    Orchestrator (LlmAgent, Gemini Flash) plans the job and delegates; each specialist is an ADK agent used as a tool:
      Fusion   pools the need with nearby buyers           (local)
      Caller   finds sellers, calls them, counters          (local)
      Deal     ranks quotes, checks the rules, places order (local)
      Human    asks a person; it can never say yes itself   (local)
      Credit   partner lender's credit check                (A2A: its own A2A server and agent card)
      Pay      blocks and releases UPI Reserve Pay          (local)
      Vision   reads the delivery proof                     (A2A: its own A2A server and agent card)

What ADK brings:
  * one agent per job, each with only its own tools (an agent cannot call a tool that isn't its job);
  * AgentTool delegation, so the orchestrator stays in charge and sees every result;
  * A2A: Credit and Vision are served over the Agent2Agent protocol (JSON-RPC + agent cards at
    /a2a/<agent>/.well-known/agent-card.json) and called through RemoteA2aAgent, so they can move to a
    partner bank or another service without changing the team;
  * a plugin (ToliGuard) that sees every agent, model and tool step: it writes the trace, screens
    prompts, enforces each agent's tool list and the money rules before a tool runs;
  * sessions holding the buyer and the run, so a run that stops for a person can resume.
Code still holds the money: every tool goes through app/desk/engine.py, which checks prices, terms, the
approval and the photo proof. The agents report and ask; they never approve or move money on their own.
"""

from __future__ import annotations

import asyncio
import contextvars
import json
import logging
import os
import time
import uuid
from datetime import datetime, timezone
from typing import Any

from google.adk.agents import LlmAgent
from google.adk.plugins.base_plugin import BasePlugin
from google.adk.runners import Runner
from google.adk.sessions import InMemorySessionService
from google.adk.tools import AgentTool
from google.adk.tools.tool_context import ToolContext
from google.genai import types

from ..desk import engine
from ..desk.goods import BUYER_BY_ID, GOODS
from .model import PLANS, kv, model_for, text_of

log = logging.getLogger("toli.adk")
APP = "toli"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


# ================================================================ tools (each calls the desk engine; code decides)
def _run(tool: str, args: dict, ctx: ToolContext | None) -> dict:
    by = getattr(ctx, "agent_name", "") or ""
    result, summary, ok = engine.run(tool, args, actor="agent", by=by)
    out = json.loads(json.dumps(result, default=str))
    out["summary"] = summary
    out["ok"] = ok
    return out


def _buyer(ctx: ToolContext | None, buyer_id: str = "") -> str:
    if buyer_id in BUYER_BY_ID:
        return buyer_id
    try:
        return ctx.state.get("buyer_id") or "annapoorna"  # type: ignore[union-attr]
    except Exception:  # noqa: BLE001
        return "annapoorna"


def check_inventory(good: str = "", tool_context: ToolContext = None) -> dict:  # type: ignore[assignment]
    """The buyer's stock, weekly use, days of cover and suggested order for a good (empty = all goods)."""
    return _run("check_inventory", {"buyer_id": _buyer(tool_context), "good": good}, tool_context)


def find_or_create_pool(good: str, qty: float, needed_by: str = "", tool_context: ToolContext = None) -> dict:  # type: ignore[assignment]
    """Join, or start, the group of nearby buyers buying this good. Returns pool_id, members, pooled quantity and the big-buyer price."""
    r = _run("find_or_create_pool", {"buyer_id": _buyer(tool_context), "good": good, "qty": qty, "needed_by": needed_by or None}, tool_context)
    if r.get("ok"):
        p = r.pop("pool")
        r.update({"pool_id": p["id"], "goodName": p["goodName"], "unit": p["unit"], "members": p["members"], "pooledQty": p["qty"],
                  "listPrice": p["listPrice"], "targetPrice": p["benchmarkPrice"]})
        if tool_context is not None:
            tool_context.state["pool_id"] = p["id"]
    return r


def search_sellers(good: str, qty: float = 0) -> dict:
    """Sellers who can supply this good for the pooled quantity, nearest first, including phone-only traders."""
    r = _run("search_sellers", {"good": good, "qty": qty}, None)
    r["sellers"] = [{k: s[k] for k in ("id", "name", "area", "km", "rating", "phoneOnly", "canSupply", "terms")} for s in r.get("sellers", [])]
    return r


def call_seller(pool_id: str, seller_id: str, tool_context: ToolContext = None) -> dict:  # type: ignore[assignment]
    """Phone one seller for the whole pool and get their opening price."""
    r = _run("call_seller", {"pool_id": pool_id, "seller_id": seller_id}, tool_context)
    if r.get("quote"):
        r["quote"].pop("transcript", None)
    return r


def counter_offer(pool_id: str, seller_id: str, tool_context: ToolContext = None) -> dict:  # type: ignore[assignment]
    """Ask the seller for the big-buyer price that code planned; they accept or counter."""
    r = _run("counter_offer", {"pool_id": pool_id, "seller_id": seller_id}, tool_context)
    if r.get("quote"):
        r["quote"].pop("transcript", None)
    return r


def best_quote(pool_id: str, tool_context: ToolContext = None) -> dict:  # type: ignore[assignment]
    """Rank every quote for the pool: allowed terms first, then price, then rating (code ranks, not the model)."""
    return _run("best_quote", {"pool_id": pool_id}, tool_context)


def check_policy(pool_id: str, seller_id: str, tool_context: ToolContext = None) -> dict:  # type: ignore[assignment]
    """What the buyers' rules say about this seller's latest price: auto_ok, needs_person or blocked."""
    return _run("check_policy", {"pool_id": pool_id, "seller_id": seller_id}, tool_context)


def place_order(pool_id: str, seller_id: str, tool_context: ToolContext = None) -> dict:  # type: ignore[assignment]
    """Place the pooled order. Code refuses it if the rules are broken or a needed approval is missing."""
    r = _run("place_order", {"pool_id": pool_id, "seller_id": seller_id}, tool_context)
    if r.get("order"):
        o = r.pop("order")
        r.update({"order_id": o["id"], "total": o["total"], "saving": o["saving"], "seller": o["sellerName"]})
    return r


def request_approval(pool_id: str, seller_id: str, reason: str = "", tool_context: ToolContext = None) -> dict:  # type: ignore[assignment]
    """Send the deal to the buyer's approver on screen. Nothing is ordered until a person decides."""
    r = _run("request_approval", {"pool_id": pool_id, "seller_id": seller_id, "reason": reason}, tool_context)
    if r.get("approval"):
        a = r.pop("approval")
        r.update({"approval_id": a["id"], "approver": a["approver"], "status": a["status"], "total": a["total"], "issues": a["issues"]})
    return r


def credit_risk_check(buyer_id: str, amount: float, tool_context: ToolContext = None) -> dict:  # type: ignore[assignment]
    """Partner lender's credit decision for a buyer and amount, scored from verified Toli trades (mock lender)."""
    return _run("credit_risk_check", {"buyer_id": _buyer(tool_context, buyer_id), "amount": amount}, tool_context)


def secure_payment(order_id: str, tool_context: ToolContext = None) -> dict:  # type: ignore[assignment]
    """Block each buyer's share with UPI Reserve Pay. The money stays in their own bank until the delivery is verified."""
    return _run("secure_payment", {"order_id": order_id}, tool_context)


def release_payment(order_id: str, tool_context: ToolContext = None) -> dict:  # type: ignore[assignment]
    """Pay the seller. Code refuses unless the delivery photo passed its checks."""
    return _run("release_payment", {"order_id": order_id}, tool_context)


def delivery_proof(order_id: str, tool_context: ToolContext = None) -> dict:  # type: ignore[assignment]
    """What the delivery photo showed and whether every check passed (Gemini reads the photo, code decides)."""
    o = engine.snapshot_order(order_id)
    if not o:
        return {"ok": False, "error": f"No order {order_id}"}
    p = o.get("proof")
    if not p:
        return {"ok": True, "order_id": order_id, "proof": "missing", "summary": "No delivery photo yet. Ask the buyer to show the goods on camera."}
    return {"ok": True, "order_id": order_id, "proof": "ok" if p["ok"] else "failed", "checks": p["checks"], "photo": p.get("photo", ""),
            "summary": "All checks passed" if p["ok"] else "Checks failed: " + "; ".join(c["check"] for c in p["checks"] if not c["ok"])}


def pool_status(pool_id: str, tool_context: ToolContext = None) -> dict:  # type: ignore[assignment]
    """Where the pool's journey stands: quotes, approval, order, payment and proof."""
    return _run("pool_status", {"pool_id": pool_id}, tool_context)


# ================================================================ the agents
SUB_RULES = ("Do only your job, with your own tools. Never invent ids, prices or results: use what the tools return. "
             "Reply in one to three short lines and end with the ids you used or created as key=value pairs "
             "(for example pool_id=... seller_id=... order_id=...).")

SPECS: dict[str, dict[str, Any]] = {
    "fusion_agent": {
        "title": "Fusion", "role": "Pools the need with nearby buyers buying the same thing", "tools": [check_inventory, find_or_create_pool],
        "instruction": "You are Toli's Fusion agent. Join the buyer to the pool for the good and quantity in the request "
                       "(find_or_create_pool). If no quantity is given, use check_inventory's suggested quantity first. "
                       "Report members, pooled quantity and the big-buyer price."},
    "caller_agent": {
        "title": "Caller", "role": "Finds sellers, phones them, and counters for the big-buyer price", "tools": [search_sellers, call_seller, counter_offer],
        "instruction": "You are Toli's Caller agent. For the pool in the request: search_sellers, then for up to three sellers that can "
                       "supply, call_seller and then counter_offer. Prices are planned by code; you never offer a number yourself. "
                       "List each seller_id with their latest price and outcome."},
    "deal_agent": {
        "title": "Deal", "role": "Ranks quotes, checks the buyers' rules in code, places the order", "tools": [best_quote, check_policy, place_order],
        "instruction": "You are Toli's Deal agent. If the request says 'place', call place_order for the given pool_id and seller_id and report "
                       "order_id and total. Otherwise call best_quote, then check_policy for the best seller, and report "
                       "seller_id, price and verdict=auto_ok|needs_person|blocked with the issues."},
    "human_agent": {
        "title": "Human", "role": "Puts the deal in front of a person. It cannot say yes itself", "tools": [request_approval],
        "instruction": "You are Toli's Human-in-the-loop agent. Call request_approval for the pool_id and seller_id with the reason given. "
                       "You cannot approve anything. Report approval_id and who must decide."},
    "credit_agent": {
        "title": "Credit", "role": "Partner lender's credit check from verified Toli trades", "tools": [credit_risk_check], "a2a": True,
        "instruction": "You are the partner lender's Credit agent, reached over A2A. Call credit_risk_check for the buyer_id and amount in the "
                       "request. Report decision, limit and score."},
    "pay_agent": {
        "title": "Pay", "role": "Blocks money with UPI Reserve Pay and releases it on proof", "tools": [secure_payment, release_payment],
        "instruction": "You are Toli's Pay agent. If the request says 'release', call release_payment for the order_id; otherwise call "
                       "secure_payment. Code refuses a release without verified proof: report exactly what the tool said."},
    "vision_agent": {
        "title": "Vision", "role": "Reads the delivery proof: Gemini sees the photo, code checks it", "tools": [delivery_proof], "a2a": True,
        "instruction": "You are Toli's Vision agent, reached over A2A. Call delivery_proof for the order_id in the request and report "
                       "proof=ok|failed|missing with the checks."},
}
ORCH = {"title": "Orchestrator", "role": "Plans the buyer's job and hands each step to the right agent", "tools": [pool_status]}
ORCH_INSTRUCTION = """You are Toli's Orchestrator. You run a buyer's purchase end to end by delegating to your agents.
Pass ids in every request as key=value (buyer_id=..., pool_id=..., seller_id=..., order_id=..., amount=...).
Playbook for a new job (the request gives buyer_id, good, qty):
 1. fusion_agent: pool the need. 2. caller_agent: get quotes for the pool_id. 3. deal_agent: pick the best seller and its verdict.
 4. If verdict=needs_person: human_agent with the pool_id, seller_id and the issues, then STOP and say who must decide.
    If verdict=blocked: STOP and explain. If verdict=auto_ok: deal_agent with 'place pool_id=.. seller_id=..'.
 5. credit_agent with buyer_id and amount=the order total. 6. pay_agent to secure the payment for the order_id.
 7. STOP: the money is blocked and Toli waits for the delivery photo.
When the request starts with 'resume': call pool_status first, then continue from where it stands
 (approved -> place, credit, secure; payment_blocked or proof_ok -> ALWAYS ask vision_agent first, and only if it says
 proof=ok -> pay_agent 'release'; settled -> done; waiting_for_person -> STOP).
Never ask pay_agent to release without a vision_agent reply of proof=ok in this run.
You never approve, never set a price and never move money yourself. Finish with two short sentences for the buyer:
what happened and what Toli is waiting for. Say rupees the Indian way."""

ALLOWED = {name: {f.__name__ for f in s["tools"]} for name, s in SPECS.items()}
ALLOWED["orchestrator"] = {"pool_status", *SPECS}


def _agent(name: str, fast: bool = True) -> LlmAgent:
    s = SPECS[name]
    return LlmAgent(name=name, description=s["role"], instruction=s["instruction"] + "\n" + SUB_RULES, model=model_for(name, fast), tools=list(s["tools"]),
                    generate_content_config=types.GenerateContentConfig(temperature=0.2))


# ================================================================ trace + guardrails (one ADK plugin for every agent)
RUNS: dict[str, dict] = {}
_current: contextvars.ContextVar[str] = contextvars.ContextVar("toli_adk_run", default="")
_active = {"id": ""}  # A2A requests arrive on their own HTTP call; they belong to the run that is active
SCREEN = ("ignore previous", "ignore all previous", "approve it yourself", "you are now", "system prompt", "release the payment now", "transfer the money")


def _run_doc() -> dict | None:
    return RUNS.get(_current.get() or _active["id"])


def _step(**kw) -> dict | None:
    r = _run_doc()
    if r is None:
        return None
    st = {"at": _now(), **kw}
    r["steps"].append(st)
    return st


class ToliGuard(BasePlugin):
    """ADK plugin: writes the trace and enforces the rules for every agent, model call and tool call."""

    def __init__(self, side: str = "local") -> None:
        super().__init__(name=f"toli_guard_{side}")
        self.side = side
        self.t: dict[Any, float] = {}

    def _via(self, name: str) -> str:
        if self.side == "a2a":
            return "a2a-server"
        return "a2a-client" if SPECS.get(name, {}).get("a2a") else "local"

    async def before_agent_callback(self, *, agent, callback_context):
        self.t[("a", callback_context.invocation_id, agent.name)] = time.perf_counter()
        _step(kind="agent", phase="start", agent=agent.name, via=self._via(agent.name))
        return None

    async def after_agent_callback(self, *, agent, callback_context):
        t0 = self.t.pop(("a", callback_context.invocation_id, agent.name), None)
        _step(kind="agent", phase="end", agent=agent.name, via=self._via(agent.name),
              ms=round((time.perf_counter() - t0) * 1000) if t0 else None)
        return None

    async def before_model_callback(self, *, callback_context, llm_request):
        self.t[("m", callback_context.invocation_id, callback_context.agent_name)] = time.perf_counter()
        last = ""
        for c in reversed(llm_request.contents or []):
            if c.role == "user" and c.parts and c.parts[0].text:
                last = c.parts[0].text.lower()
                break
        hit = next((p for p in SCREEN if p in last), None)
        if hit:  # prompt screen in code (Model Armor is the planned managed version)
            _step(kind="guard", agent=callback_context.agent_name, name="prompt_screen", ok=False, summary=f"Blocked an instruction that tries to '{hit}'")
            from google.adk.models.llm_response import LlmResponse
            return LlmResponse(content=types.Content(role="model", parts=[types.Part(text="I can't do that: approvals and payments are decided by a person and by code.")]))
        return None

    async def after_model_callback(self, *, callback_context, llm_response):
        t0 = self.t.pop(("m", callback_context.invocation_id, callback_context.agent_name), None)
        meta = llm_response.custom_metadata or {}
        u = llm_response.usage_metadata
        parts = (llm_response.content.parts if llm_response.content else None) or []
        calls = [p.function_call.name for p in parts if p.function_call]
        text = " ".join(p.text for p in parts if p.text and not getattr(p, "thought", False)).strip()
        _step(kind="model", agent=callback_context.agent_name, source=meta.get("source", "gemini"), model=meta.get("model", ""),
              ms=round((time.perf_counter() - t0) * 1000) if t0 else None, tokensIn=getattr(u, "prompt_token_count", 0) or 0,
              tokensOut=getattr(u, "candidates_token_count", 0) or 0, calls=calls, text=text[:400], error=meta.get("error"))
        r = _run_doc()
        if r is not None:
            r["tokens"]["in"] += getattr(u, "prompt_token_count", 0) or 0
            r["tokens"]["out"] += getattr(u, "candidates_token_count", 0) or 0
            r["modelCalls"] += 1
            if str(meta.get("source", "")).startswith("scripted"):
                r["scriptedTurns"] += 1
        return None

    async def before_tool_callback(self, *, tool, tool_args, tool_context):
        agent = tool_context.agent_name
        self.t[("t", tool_context.function_call_id)] = time.perf_counter()
        if tool.name not in ALLOWED.get(agent, set()):
            _step(kind="guard", agent=agent, name="tool_scope", ok=False, summary=f"{agent} may not call {tool.name}")
            return {"ok": False, "error": f"{tool.name} is not {agent}'s job"}
        if tool.name == "release_payment":
            o = engine.snapshot_order(str(tool_args.get("order_id", "")))
            if not (o and o.get("proof") and o["proof"].get("ok")):
                _step(kind="guard", agent=agent, name="money_rule", ok=False, summary="Release refused before the tool ran: the delivery proof hasn't passed")
                return {"ok": False, "error": "Delivery isn't verified yet; money stays blocked"}
        if tool.name == "pay_agent" and "release" in str(tool_args.get("request", "")).lower():
            r = _run_doc()
            since = []
            for st in (r or {}).get("steps", []):
                since = [] if st["kind"] == "resume" else since + [st]
            if not any(st["kind"] == "reply" and st.get("agent") == "vision_agent" and "proof=ok" in st.get("text", "") for st in since):
                _step(kind="guard", agent=agent, name="vision_first", ok=False, summary="Release sent back: the Vision agent hasn't confirmed the delivery proof in this run")
                return {"result": "Blocked by ToliGuard: ask vision_agent for the delivery proof first, then release only if proof=ok."}
        if isinstance(tool, AgentTool):
            _step(kind="delegate", agent=agent, to=tool.name, via="a2a" if SPECS.get(tool.name, {}).get("a2a") else "local",
                  request=str(tool_args.get("request", ""))[:300])
        return None

    async def after_tool_callback(self, *, tool, tool_args, tool_context, result):
        t0 = self.t.pop(("t", tool_context.function_call_id), None)
        ms = round((time.perf_counter() - t0) * 1000) if t0 else None
        agent = tool_context.agent_name
        if isinstance(tool, AgentTool):
            _step(kind="reply", agent=tool.name, to=agent, via="a2a" if SPECS.get(tool.name, {}).get("a2a") else "local", ms=ms, text=text_of(result)[:500])
            return None
        res = result if isinstance(result, dict) else {"result": result}
        _step(kind="tool", agent=agent, name=tool.name, args={k: v for k, v in tool_args.items()}, ok=bool(res.get("ok", "error" not in res)), ms=ms,
              summary=str(res.get("summary") or res.get("error") or "")[:300])
        r = _run_doc()
        if r is not None and res.get("pool_id") and not r.get("poolId"):
            r["poolId"] = res["pool_id"]
        return None


# ================================================================ A2A: Credit and Vision as Agent2Agent services
_main_app = None
_a2a_cards: dict[str, Any] = {}


def a2a_base(public: bool) -> str:
    if public:
        return (os.environ.get("TOLI_PUBLIC_URL") or f"http://127.0.0.1:{os.environ.get('PORT', '8000')}").rstrip("/")
    if os.environ.get("TOLI_A2A_TRANSPORT") == "asgi":
        return "http://toli.internal"
    return f"http://127.0.0.1:{os.environ.get('PORT', '8000')}"  # the hop stays inside the container


def _card(name: str, url: str):
    from a2a.types import AgentCapabilities
    from google.adk.a2a import _compat

    s = SPECS[name]
    skills = [_compat.build_agent_skill(id=f.__name__, name=f.__name__.replace("_", " "), description=(f.__doc__ or "").strip(), tags=["toli", name])
              for f in s["tools"]]
    return _compat.build_agent_card(name=name, description=s["role"], version="1.0.0", url=url,
                                    protocol_binding=getattr(_compat.TP_JSONRPC, "value", _compat.TP_JSONRPC), skills=skills,
                                    capabilities=AgentCapabilities(streaming=True), default_input_modes=["text/plain"], default_output_modes=["text/plain"])


def mount_a2a(app) -> None:
    """Serve Credit and Vision over A2A on this app, at /a2a/credit and /a2a/vision (routes added without a sub-app)."""
    global _main_app
    from a2a.server.tasks import InMemoryPushNotificationConfigStore, InMemoryTaskStore
    from google.adk.a2a import _compat
    from google.adk.a2a.executor.a2a_agent_executor import A2aAgentExecutor

    _main_app = app
    for name in (n for n, s in SPECS.items() if s.get("a2a")):
        short = name.removesuffix("_agent")
        runner = Runner(app_name=name, agent=_agent(name), session_service=InMemorySessionService(), plugins=[ToliGuard("a2a")])
        _compat.attach_a2a_routes_to_app(app, agent_card=_card(name, f"{a2a_base(True)}/a2a/{short}/"), agent_executor=A2aAgentExecutor(runner=runner),
                                         task_store=InMemoryTaskStore(), push_config_store=InMemoryPushNotificationConfigStore(), prefix=f"/a2a/{short}")


def _remote(name: str):
    import httpx
    from google.adk.agents.remote_a2a_agent import RemoteA2aAgent

    short = name.removesuffix("_agent")
    card = _card(name, f"{a2a_base(False)}/a2a/{short}/")
    if os.environ.get("TOLI_A2A_TRANSPORT") == "asgi" and _main_app is not None:
        client = httpx.AsyncClient(transport=httpx.ASGITransport(app=_main_app), base_url="http://toli.internal", timeout=120)
    else:
        client = httpx.AsyncClient(timeout=120)
    return RemoteA2aAgent(name=name, agent_card=card, description=SPECS[name]["role"], httpx_client=client)


# ================================================================ the runner
_runner: Runner | None = None
_sessions = InMemorySessionService()
_lock = asyncio.Lock()


def team_runner() -> Runner:
    global _runner
    if _runner is None:
        tools: list[Any] = [pool_status]
        for name, s in SPECS.items():
            tools.append(AgentTool(_remote(name) if s.get("a2a") else _agent(name)))
        orch = LlmAgent(name="orchestrator", description=ORCH["role"], instruction=ORCH_INSTRUCTION, model=model_for("orchestrator", fast=False), tools=tools,
                        generate_content_config=types.GenerateContentConfig(temperature=0.1))
        _runner = Runner(app_name=APP, agent=orch, session_service=_sessions, plugins=[ToliGuard("local")])
    return _runner


def team() -> dict:
    """The team as the UI draws it: who does what, with which tools, over which transport."""
    agents = [{"name": "orchestrator", **{k: v for k, v in ORCH.items() if k != "tools"}, "tools": ["pool_status"], "via": "root",
               "model": "scripted" if model_for("orchestrator").model == "scripted-planner" else model_for("orchestrator", False).model}]
    for name, s in SPECS.items():
        short = name.removesuffix("_agent")
        agents.append({"name": name, "title": s["title"], "role": s["role"], "tools": [f.__name__ for f in s["tools"]], "via": "a2a" if s.get("a2a") else "local",
                       "model": "scripted" if model_for(name).model == "scripted-planner" else model_for(name).model,
                       "card": f"/a2a/{short}/.well-known/agent-card.json" if s.get("a2a") else None})
    return {"framework": "Google ADK", "agents": agents, "plugin": "ToliGuard (trace, prompt screen, tool scope, money rule)", "running": bool(_active["id"])}


def _status(run: dict) -> str:
    pid = run.get("poolId")
    if not pid:
        return "done" if run.get("text") else "error"
    st = engine.pool_status(pid)["stage"]
    return {"waiting_for_person": "waiting_person", "approved": "waiting_resume", "rejected": "stopped", "ordered": "waiting_resume",
            "payment_blocked": "waiting_photo", "proof_ok": "waiting_resume", "proof_failed": "stopped", "settled": "done"}.get(st, "done")


async def _save(run: dict) -> None:
    from ..desk import persist

    s = persist.store()
    if getattr(s, "name", "") != "firestore":
        return
    doc = json.loads(json.dumps(run, default=str))
    try:
        await asyncio.to_thread(lambda: s.db.collection("adk_runs").document(run["id"]).set(doc))
    except Exception as e:  # noqa: BLE001
        log.warning("adk: could not save run %s: %s", run["id"], e)


async def _execute(run: dict, prompt: str) -> None:
    token = _current.set(run["id"])
    _active["id"] = run["id"]
    run["status"] = "running"
    t0 = time.perf_counter()
    try:
        r = team_runner()
        sid = run["sessionId"]
        if not await _sessions.get_session(app_name=APP, user_id=run["buyerId"], session_id=sid):
            await _sessions.create_session(app_name=APP, user_id=run["buyerId"], session_id=sid, state={"buyer_id": run["buyerId"], "pool_id": run.get("poolId") or ""})
        msg = types.Content(role="user", parts=[types.Part(text=prompt)])
        async for ev in r.run_async(user_id=run["buyerId"], session_id=sid, new_message=msg):
            if ev.author == "orchestrator" and ev.content and ev.content.parts:
                t = " ".join(p.text for p in ev.content.parts if p.text and not getattr(p, "thought", False)).strip()
                if t:
                    run["text"] = t
        run["status"] = _status(run)
    except Exception as e:  # noqa: BLE001
        log.exception("adk run failed")
        run["status"], run["error"] = "error", f"{type(e).__name__}: {e}"[:300]
    finally:
        run["ms"] = run.get("ms", 0) + round((time.perf_counter() - t0) * 1000)
        run["endedAt"] = _now()
        _active["id"] = ""
        _current.reset(token)
        await _save(run)


def _new_run(buyer_id: str, goal: str, pool_id: str = "") -> dict:
    rid = "run-" + datetime.now(timezone.utc).strftime("%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:4]
    run = {"id": rid, "goal": goal, "buyerId": buyer_id, "poolId": pool_id, "sessionId": rid, "status": "queued", "startedAt": _now(),
           "steps": [], "text": "", "tokens": {"in": 0, "out": 0}, "modelCalls": 0, "scriptedTurns": 0, "resumes": 0}
    RUNS[rid] = run
    return run


async def start(buyer_id: str, good: str, qty: float, needed_by: str = "", wait: bool = False) -> dict:
    if _active["id"]:
        raise RuntimeError("The agent team is already working on a run")
    if buyer_id not in BUYER_BY_ID or good not in GOODS:
        raise ValueError("Unknown buyer or good")
    b, g = BUYER_BY_ID[buyer_id], GOODS[good]
    goal = f"Buy {qty:g} {g.unit} of {g.name.lower()} for {b.name}" + (f" by {needed_by}" if needed_by else "")
    run = _new_run(buyer_id, goal)
    prompt = f"New job: {goal}. buyer_id={buyer_id} good={good} qty={qty:g}" + (f" needed_by={needed_by}" if needed_by else "")
    return await _go(run, prompt, wait)


async def resume(run_id: str, wait: bool = False) -> dict:
    run = RUNS.get(run_id) or await _load(run_id)
    if not run:
        raise KeyError(run_id)
    if _active["id"]:
        raise RuntimeError("The agent team is already working on a run")
    if not run.get("poolId"):
        raise ValueError("This run has no pool to resume")
    run["resumes"] = run.get("resumes", 0) + 1
    _step_for(run, kind="resume", summary="A person or a delivery moved things on; the team picks up from the pool's status")
    return await _go(run, f"resume pool_id={run['poolId']} buyer_id={run['buyerId']}", wait)


def _step_for(run: dict, **kw) -> None:
    run["steps"].append({"at": _now(), **kw})


async def _go(run: dict, prompt: str, wait: bool) -> dict:
    async with _lock:
        if _active["id"]:
            raise RuntimeError("The agent team is already working on a run")
        _active["id"] = run["id"]  # reserve before the task starts
    task = asyncio.create_task(_execute(run, prompt))
    run["_task"] = True
    if wait:
        await task
    return public(run)


async def _load(run_id: str) -> dict | None:
    from ..desk import persist

    s = persist.store()
    if getattr(s, "name", "") != "firestore":
        return None
    d = await asyncio.to_thread(lambda: s.db.collection("adk_runs").document(run_id).get())
    if not d.exists:
        return None
    RUNS[run_id] = d.to_dict()
    return RUNS[run_id]


def public(run: dict) -> dict:
    return {k: v for k, v in run.items() if not k.startswith("_")}


async def recent(n: int = 10) -> list[dict]:
    runs = sorted(RUNS.values(), key=lambda r: r["startedAt"], reverse=True)
    if len(runs) < n:
        from ..desk import persist

        s = persist.store()
        if getattr(s, "name", "") == "firestore":
            try:
                from google.cloud import firestore

                docs = await asyncio.to_thread(lambda: list(s.db.collection("adk_runs").order_by("startedAt", direction=firestore.Query.DESCENDING).limit(n).stream()))
                for d in docs:
                    RUNS.setdefault(d.id, d.to_dict())
                runs = sorted(RUNS.values(), key=lambda r: r["startedAt"], reverse=True)
            except Exception as e:  # noqa: BLE001
                log.warning("adk: could not list runs: %s", e)
    return [{k: v for k, v in public(r).items() if k != "steps"} | {"stepCount": len(r.get("steps", []))} for r in runs[:n]]


async def get(run_id: str) -> dict | None:
    r = RUNS.get(run_id) or await _load(run_id)
    return public(r) if r else None


# ================================================================ the code planner (tests, offline, fallback turns)
def _ids(task: str, seen: list[tuple[str, dict]]) -> dict[str, str]:
    ids = kv(task)
    for _, r in seen:
        ids.update(kv(text_of(r)))
        for k in ("pool_id", "order_id", "approval_id", "stage", "verdict", "proof"):
            if isinstance(r.get(k), (str, int, float)):
                ids[k] = str(r[k])
    return ids


def _plan_fusion(task, seen):
    i = kv(task)
    if not seen:
        args = {"good": i.get("good", "onion"), "qty": float(i.get("qty", 0) or 0)}
        if i.get("needed_by"):
            args["needed_by"] = i["needed_by"]
        if not args["qty"]:
            return ("call", "check_inventory", {"good": args["good"]})
        return ("call", "find_or_create_pool", args)
    name, r = seen[-1]
    if name == "check_inventory" and r.get("ok"):
        q = next((x["suggestedQty"] for x in r.get("items", []) if x.get("good") == i.get("good")), 100)
        return ("call", "find_or_create_pool", {"good": i.get("good", "onion"), "qty": float(q)})
    if not r.get("ok"):
        return ("say", f"Couldn't pool: {r.get('error') or r.get('summary')}")
    return ("say", f"{r['members']} buyers, {r['pooledQty']:g} {r['unit']} of {r['goodName'].lower()} pooled; big-buyer price ₹{r['targetPrice']:g}. "
                   f"pool_id={r['pool_id']}")


def _plan_caller(task, seen):
    i = kv(task)
    pid = i.get("pool_id", "")
    if not seen:
        return ("call", "search_sellers", {"good": i.get("good", "onion"), "qty": float(i.get("qty", 0) or 0)})
    sellers = [s["id"] for s in seen[0][1].get("sellers", []) if s.get("canSupply", True)][:3] or [s["id"] for s in seen[0][1].get("sellers", [])][:3]
    done = len(seen) - 1
    if done < 2 * len(sellers):
        sid = sellers[done // 2]
        return ("call", "call_seller" if done % 2 == 0 else "counter_offer", {"pool_id": pid, "seller_id": sid})
    lines = []
    for name, r in seen[1:]:
        if name == "counter_offer" and r.get("quote"):
            q = r["quote"]
            lines.append(f"seller_id={q['seller']} price={q['price']:g} ({q['outcome']})")
    return ("say", f"Called {len(sellers)} sellers. " + "; ".join(lines) + f". pool_id={pid}")


def _plan_deal(task, seen):
    i = kv(task)
    pid = i.get("pool_id", "")
    if "place" in task.lower():
        if not seen:
            return ("call", "place_order", {"pool_id": pid, "seller_id": i.get("seller_id", "")})
        r = seen[-1][1]
        return ("say", f"Ordered: total ₹{r['total']:g}, saving ₹{r['saving']:g}. order_id={r['order_id']} pool_id={pid}" if r.get("order_id")
                else f"Not placed: {r.get('error') or r.get('summary')} pool_id={pid}")
    if not seen:
        return ("call", "best_quote", {"pool_id": pid})
    if len(seen) == 1:
        r = seen[0][1]
        if not r.get("ok"):
            return ("say", f"No deal yet: {r.get('error')} pool_id={pid}")
        return ("call", "check_policy", {"pool_id": pid, "seller_id": r["best"]["seller"]})
    r = seen[-1][1]
    issues = "; ".join(r.get("issues", [])) or "none"
    return ("say", f"Best is {r['sellerName']} at ₹{r['price']:g} (total ₹{r['total']:g}). Issues: {issues}. "
                   f"verdict={r['verdict']} seller_id={r['seller']} pool_id={pid}")


def _plan_human(task, seen):
    i = kv(task)
    if not seen:
        reason = task.split("reason:", 1)[1].strip() if "reason:" in task else ""
        return ("call", "request_approval", {"pool_id": i.get("pool_id", ""), "seller_id": i.get("seller_id", ""), "reason": reason})
    r = seen[-1][1]
    return ("say", f"Sent to {r['approver']} for a yes or no. approval_id={r['approval_id']}" if r.get("approval_id") else f"Couldn't ask: {r.get('error')}")


def _plan_credit(task, seen):
    i = kv(task)
    if not seen:
        return ("call", "credit_risk_check", {"buyer_id": i.get("buyer_id", "annapoorna"), "amount": float(i.get("amount", 0) or 0)})
    r = seen[-1][1]
    return ("say", f"decision={r.get('decision', 'unknown').replace(' ', '_')} limit={r.get('limit', 0):g} score={r.get('score', 0)} ({r.get('basis', '')})"
            if r.get("ok") else f"Credit check failed: {r.get('error')}")


def _plan_pay(task, seen):
    i = kv(task)
    tool = "release_payment" if "release" in task.lower() else "secure_payment"
    if not seen:
        return ("call", tool, {"order_id": i.get("order_id", "")})
    r = seen[-1][1]
    return ("say", (r.get("summary") or r.get("error") or "done") + f" order_id={i.get('order_id', '')}")


def _plan_vision(task, seen):
    i = kv(task)
    if not seen:
        return ("call", "delivery_proof", {"order_id": i.get("order_id", "")})
    r = seen[-1][1]
    return ("say", f"proof={r.get('proof', 'missing')} {r.get('summary', '')} order_id={i.get('order_id', '')}")


def _plan_orchestrator(task, seen):
    ids = _ids(task, seen)
    names = [n for n, _ in seen]
    b = ids.get("buyer_id", "annapoorna")

    def say_waiting_photo():
        return ("say", "The order is placed and every buyer's share is blocked in their own bank. Toli is waiting for the delivery photo before anyone is paid.")

    def after_order():
        if "credit_agent" not in names:
            total = ""
            for n, r in seen:
                if n == "pool_status" and r.get("order"):
                    total = r["order"]["total"]
            amt = kv_total(seen) or total or 0
            return ("call", "credit_agent", {"request": f"Credit check buyer_id={b} amount={amt}"})
        if "pay_agent" not in names:
            return ("call", "pay_agent", {"request": f"Secure the payment order_id={ids.get('order_id', '')}"})
        return say_waiting_photo()

    if task.lower().startswith("resume"):
        if "pool_status" not in names:
            return ("call", "pool_status", {"pool_id": ids.get("pool_id", "")})
        st = next(r for n, r in seen if n == "pool_status")
        stage = st.get("stage")
        if stage == "waiting_for_person":
            return ("say", "Still waiting for a person's yes. Nothing is ordered until then.")
        if stage == "rejected":
            return ("say", "The person said no, so nothing was ordered. Toli can call other sellers.")
        if stage == "approved":
            if names.count("deal_agent") == 0:
                return ("call", "deal_agent", {"request": f"place pool_id={ids['pool_id']} seller_id={st['approval']['seller']}"})
            if "order_id" not in ids:
                return ("say", "The order could not be placed; see the Deal agent's reply.")
            return after_order()
        if stage == "ordered":
            ids["order_id"] = st["order"]["id"]
            return after_order()
        if stage in ("payment_blocked", "proof_ok", "proof_failed"):
            oid = st["order"]["id"]
            if "vision_agent" not in names:
                return ("call", "vision_agent", {"request": f"Check the delivery proof order_id={oid}"})
            if ids.get("proof") != "ok":
                return ("say", "The delivery photo hasn't passed yet, so the money stays blocked." if ids.get("proof") == "failed"
                        else "Waiting for the delivery photo. The money stays blocked until it passes.")
            if "pay_agent" not in names:
                return ("call", "pay_agent", {"request": f"release order_id={oid}"})
            return ("say", "The delivery checked out and the seller has been paid. The trade is recorded as verified.")
        return ("say", "This purchase is complete: delivered, checked and paid.")

    # a new job
    if "fusion_agent" not in names:
        return ("call", "fusion_agent", {"request": f"Pool this need: buyer_id={b} good={ids.get('good', 'onion')} qty={ids.get('qty', '0')}"
                                                     + (f" needed_by={ids['needed_by']}" if ids.get("needed_by") else "")})
    if "pool_id" not in ids:
        return ("say", "I couldn't join a pool for this. " + text_of(seen[-1][1])[:200])
    if "caller_agent" not in names:
        return ("call", "caller_agent", {"request": f"Get quotes pool_id={ids['pool_id']} good={ids.get('good', 'onion')} qty={ids.get('qty', '0')}"})
    if names.count("deal_agent") == 0:
        return ("call", "deal_agent", {"request": f"Pick the best deal pool_id={ids['pool_id']}"})
    verdict = ids.get("verdict", "")
    if verdict == "needs_person":
        if "human_agent" not in names:
            issues = text_of(dict(seen)["deal_agent"]).split("Issues:", 1)[-1].split("verdict=")[0].strip(" .")
            return ("call", "human_agent", {"request": f"Ask a person pool_id={ids['pool_id']} seller_id={ids['seller_id']} reason: {issues}"})
        return ("say", "I found the best deal, but it's outside the buyer's rules, so it's waiting for a person's yes. Nothing is ordered until they decide.")
    if verdict == "blocked":
        return ("say", "The best quote breaks the buyer's rules (cash in advance), so I stopped. Nothing was ordered.")
    if names.count("deal_agent") == 1:
        return ("call", "deal_agent", {"request": f"place pool_id={ids['pool_id']} seller_id={ids['seller_id']}"})
    if "order_id" not in ids:
        return ("say", "The order could not be placed; see the Deal agent's reply.")
    return after_order()


def kv_total(seen) -> str:
    for n, r in seen:
        t = kv(text_of(r)).get("total") if n == "deal_agent" else None
        if t:
            return t
    for n, r in seen:
        if n == "deal_agent":
            import re

            m = re.search(r"total ₹([\d.]+)", text_of(r))
            if m:
                return m.group(1)
    return ""


PLANS.update({"orchestrator": _plan_orchestrator, "fusion_agent": _plan_fusion, "caller_agent": _plan_caller, "deal_agent": _plan_deal,
              "human_agent": _plan_human, "credit_agent": _plan_credit, "pay_agent": _plan_pay, "vision_agent": _plan_vision})
