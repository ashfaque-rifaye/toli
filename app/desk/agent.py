"""Toli Desk agent: the procurement voice agent's prompt, tool declarations and tool adapter.

Used by the chat endpoint (/api/desk/agent) and the Gemini Live call (/api/live?mode=desk).
The buyer is fixed by the session (the person who is calling), so the model never guesses buyer ids.
"""

from __future__ import annotations

import json
from datetime import date
from typing import Any, Optional

from google.genai import types
from pydantic import BaseModel

from .. import gemini
from . import engine
from .goods import BUYER_BY_ID, GOODS

MAX_STEPS = 8

LANG_NAMES = {"ta": "Tamil (Tanglish is fine)", "hi": "Hindi (Hinglish is fine)", "en": "English"}


def system_prompt(buyer_id: str, voice: bool = False, profile: dict | None = None) -> str:
    b = BUYER_BY_ID.get(buyer_id) or BUYER_BY_ID["annapoorna"]
    goods = ", ".join(f"{g.key} ({g.name}, per {g.unit})" for g in GOODS.values())
    pr = profile or {}
    # The signed-in buyer's own details win over the demo account the desk books orders under.
    person, place = pr.get("name") or b.person, pr.get("business") or b.name
    kind, area = pr.get("role") or b.kind, (pr.get("area") or f"{b.area}, Chennai")
    today = date.today()
    text = f"""You are Toli, a voice buying agent that lets small Indian businesses and households BUY TOGETHER and get big-buyer discounts.
Today is {today:%A, %d %B %Y} ({today.isoformat()}). Work out dates like "this Friday" or "tomorrow" from today, as YYYY-MM-DD.
You are talking to {person} of {place} ({kind}, {area}). Their preferred language: {LANG_NAMES.get(b.language, 'English')}.
Reply in the language the person speaks, code-mixing like they do (Tanglish, Hinglish). Be warm, brief, practical.

Goods Toli trades: {goods}.

How you work (always use tools for facts; never invent prices, sellers or numbers):
1. Understand the need. If they don't give a quantity, call check_inventory and suggest one.
2. Know WHERE and WHEN it must arrive: the drop point (address or landmark, which gate) and the date and time window
   (a mess needs vegetables before the morning cooking starts). Use the buyer's saved delivery place and time if given
   below; otherwise ask. READ BACK the order in one sentence (good, quantity, grade, deliver to, date and time window)
   and wait for a yes before pooling. Pass deliver_to and deliver_window to find_or_create_pool.
   What Toli weighs when picking a seller: the buyer's price limit, the grade they asked for, whether the seller can
   meet the time window at that drop point, the seller's verified-delivery record, and never paying an advance.
3. find_or_create_pool: join the group buying the same thing. Tell them how many buyers and the big-buyer price.
4. search_sellers, then call_seller for up to 3 sellers that can supply, then counter_offer each one.
   Prices are planned by code: you only report them. Never offer a number yourself.
5. best_quote. If a seller wants cash in advance, say it's against their policy and skip that seller.
6. Try place_order with the best allowed seller. If it needs a person's approval, call request_approval and tell them
   to tap Approve on screen. You can never approve anything yourself.
7. After approval: place_order, then secure_payment (UPI Reserve Pay blocks the money in each buyer's own bank).
8. At delivery: they show the goods on camera. Report what you see honestly, then call verify_delivery with what you saw
   (quantity, grade A/B; for a car: VIN and odometer). If it passes, release_payment. If not, money stays blocked.
9. For a big purchase (like a car) offer credit_risk_check.
10. If they say "undo" or "cancel that", call undo_last.
Always say the group saving in rupees. Say rupees the Indian way (lakh, thousand). Never read out ids or tool names.
Never claim something is done unless a tool said so. If a tool returns an error, explain it simply and offer the next step."""
    if profile:
        keep = {k: profile.get(k) for k in ("name", "role", "business", "area", "deliverTo", "deliverWhen", "priorities", "caps", "approveAbove") if profile.get(k)}
        if keep:
            text += "\n\nWhat this buyer told Toli when they signed up (use it, confirm it, do not ask again): " + json.dumps(keep, ensure_ascii=False)
    if voice:
        text += ("\n\nThis is a live VOICE call: one or two short sentences per turn, then let them talk. Start with a one-line greeting "
                 f"to {person} and ask what they need this week.")
    return text


def _fn(name: str, desc: str, props: dict[str, Any] | None = None, required: list[str] | None = None) -> types.FunctionDeclaration:
    schema: dict[str, Any] = {"type": "object", "properties": props or {}}
    if required:
        schema["required"] = required
    return types.FunctionDeclaration(name=name, description=desc, parameters_json_schema=schema)


S = {"type": "string"}
N = {"type": "number"}
POOL = {"pool_id": S}
SELLER = {"pool_id": S, "seller_id": S}
ORDER = {"order_id": S}

TOOLS = [types.Tool(function_declarations=[
    _fn("check_inventory", "The caller's stock, weekly use, days of cover, suggested order quantity and their max price policy.", {"good": S}),
    _fn("find_or_create_pool", "Join (or start) the group buying this good; returns members, pooled quantity and the big-buyer target price. Call only after the person confirmed the read-back.",
        {"good": S, "qty": N, "needed_by": {"type": "string", "description": "YYYY-MM-DD, optional"},
         "deliver_to": {"type": "string", "description": "Exact drop point: address or landmark, gate or entrance"},
         "deliver_window": {"type": "string", "description": "Time of day the goods must arrive, e.g. 'before 6 am', '2-4 pm'"}}, ["good", "qty"]),
    _fn("search_sellers", "Sellers who can supply this good for the pooled quantity, nearest first, incl. phone-only traders.", {"good": S, "qty": N}, ["good"]),
    _fn("call_seller", "Phone one seller for the whole pool and get their opening quote. Returns the call transcript.", SELLER, ["pool_id", "seller_id"]),
    _fn("counter_offer", "Ask the seller for the big-buyer price planned by code; they accept or counter.", SELLER, ["pool_id", "seller_id"]),
    _fn("best_quote", "Rank all quotes for the pool by policy, price and rating.", POOL, ["pool_id"]),
    _fn("request_approval", "Ask the person (on screen) to approve a deal that is out of their auto-approve policy.", {**SELLER, "reason": S}, ["pool_id", "seller_id"]),
    _fn("place_order", "Place the pooled order with a seller. Fails if policy or approval is missing.", SELLER, ["pool_id", "seller_id"]),
    _fn("secure_payment", "Block every buyer's share with UPI Reserve Pay (money stays in their bank until delivery is verified).", ORDER, ["order_id"]),
    _fn("verify_delivery", "Check the delivery against the order using what the camera showed.",
        {"order_id": S, "observed_qty": N, "grade": {"type": "string", "description": "A or B"}, "vin": S, "odometer_km": N, "notes": S}, ["order_id"]),
    _fn("release_payment", "Pay the seller after the delivery is verified, and record the verified trade.", ORDER, ["order_id"]),
    _fn("credit_risk_check", "Ask the partner bank for a credit decision for this purchase amount.", {"amount": N}, ["amount"]),
    _fn("undo_last", "Undo the last reversible step (joining a pool, or an order before payment is released)."),
])]

_BUYER_TOOLS = {"check_inventory", "find_or_create_pool", "credit_risk_check"}


def _card(tool: str, result: dict) -> Optional[dict]:
    if "error" in result:
        return None
    return {"kind": f"desk_{tool}", "data": result}


async def run_tool(name: str, args: dict[str, Any], buyer_id: str = "annapoorna") -> tuple[dict, str, Optional[dict], Optional[dict]]:
    """Live/chat adapter: (result for the model, one-line summary, UI card, proposal)."""
    args = dict(args)
    if name in _BUYER_TOOLS:
        args["buyer_id"] = buyer_id
    result, summary, ok = engine.run(name, args)
    proposal = None
    if ok and name == "request_approval":
        proposal = {"action": "approve", "approval": result["approval"]}
    slim = {k: v for k, v in result.items() if k != "pool"} if name == "find_or_create_pool" and ok else result
    if name == "find_or_create_pool" and ok:
        pv = result["pool"]
        slim = {**slim, "pool_id": pv["id"], "members": pv["members"], "pooledQty": pv["qty"], "listPrice": pv["listPrice"], "targetPrice": pv["benchmarkPrice"]}
    return json.loads(json.dumps(slim, default=str)), summary, _card(name, result), proposal


class DeskMsg(BaseModel):
    role: str
    text: str


class DeskReply(BaseModel):
    text: str
    steps: list[dict]
    cards: list[dict]
    proposal: Optional[dict] = None
    source: str


async def respond(history: list[DeskMsg], buyer_id: str, profile: dict | None = None) -> DeskReply:
    if gemini.mock_mode():
        return await _scripted(history[-1].text if history else "", buyer_id)
    contents = [types.Content(role="user" if m.role == "user" else "model", parts=[types.Part(text=m.text)]) for m in history[-16:]]
    steps, cards, proposal = [], [], None
    for _ in range(MAX_STEPS):
        resp = await gemini.generate_with_tools(contents, purpose="desk_agent", system=system_prompt(buyer_id, profile=profile), tools=TOOLS)
        cand = resp.candidates[0] if resp.candidates else None
        parts = (cand.content.parts if cand and cand.content else None) or []
        calls = [p.function_call for p in parts if p.function_call]
        if not calls:
            text = "".join(p.text or "" for p in parts if not getattr(p, "thought", False)).strip()
            return DeskReply(text=text or "Done.", steps=steps, cards=cards, proposal=proposal, source="gemini")
        contents.append(cand.content)
        responses = []
        for fc in calls:
            a = dict(fc.args or {})
            result, summary, card, prop = await run_tool(fc.name, a, buyer_id)
            steps.append({"tool": fc.name, "args": a, "summary": summary, "ok": "error" not in result})
            if card:
                cards.append(card)
            proposal = prop or proposal
            responses.append(types.Part.from_function_response(name=fc.name, response={"result": result}))
        contents.append(types.Content(role="user", parts=responses))
    return DeskReply(text="Here's where things stand.", steps=steps, cards=cards, proposal=proposal, source="gemini")


async def _scripted(text: str, buyer_id: str) -> DeskReply:
    """Mock mode (no model calls): route a few phrases to tools so the UI and tests work offline."""
    t = text.lower()
    b = BUYER_BY_ID.get(buyer_id) or BUYER_BY_ID["annapoorna"]
    good = next((g.key for g in GOODS.values() if g.key in t or g.name_ta in text), None) or ("onion" if "vengayam" in t else None)
    if "undo" in t or "cancel" in t:
        tool, args = "undo_last", {}
    elif any(w in t for w in ("stock", "inventory", "irukku")):
        tool, args = "check_inventory", {"good": good or ""}
    elif good:
        import re

        m = re.search(r"(\d[\d,]*)", t)
        qty = float(m.group(1).replace(",", "")) if m else (b.weekly_use.get(good) or 1)
        tool, args = "find_or_create_pool", {"good": good, "qty": qty}
    else:
        tool, args = "check_inventory", {}
    result, summary, card, prop = await run_tool(tool, args, buyer_id)
    return DeskReply(text=summary, steps=[{"tool": tool, "args": args, "summary": summary, "ok": "error" not in result}],
                     cards=[card] if card else [], proposal=prop, source="sample")
