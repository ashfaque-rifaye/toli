"""Toli Agent: a Gemini function-calling loop over Toli's real tools.

The model can READ (find Tolis, read offers, X-ray the sample quote, explain charges) and DRAFT a
want. It can never join a Toli or move money: joining comes back as a `proposal` that the person
confirms in the UI. Every tool call is returned as a visible step for the chat's agent trace.
"""

from __future__ import annotations

import json
import logging
from typing import Any, Literal, Optional

from google.genai import types
from pydantic import BaseModel

from . import gemini, store
from .intake import parse_want, sample_parse
from .pools import rank_offers
from .xray import SAMPLE_QUOTE, analyse, inr
from .catalog import CARS, CITIES, find_car
from .fairprice import estimate

log = logging.getLogger(__name__)
MAX_STEPS = 5


class ChatMsg(BaseModel):
    role: Literal["user", "agent"]
    text: str


class Step(BaseModel):
    tool: str
    args: dict[str, Any]
    summary: str


class Card(BaseModel):
    kind: Literal["pools", "offers", "xray", "want", "negotiation"]
    data: Any


class AgentReply(BaseModel):
    text: str
    steps: list[Step]
    cards: list[Card]
    proposal: Optional[dict[str, Any]] = None  # e.g. {"action": "join_toli", "draft": {...}}
    source: str


SYSTEM = """You are Toli, an AI buying agent for Indian car buyers. Toli pools people in the same city who
want the same car, makes dealers compete for the committed group, and X-rays dealer quotes for padding.
Style: warm, brief, confident. Reply in the SAME language as the user's latest message: English stays English,
Hinglish stays Hinglish, Hindi/Marathi/Tamil in that script.
Use ₹ with Indian digit grouping (₹20,87,400) or lakh (₹19.75 L). At most 3 short sentences unless asked.
Always use tools for facts about Tolis, offers, quotes and fair prices; never invent prices, dealers or counts.
Fair-price figures are indicative estimates: say so briefly.
Ranking of offers is done by code (deadline, true on-road price, stock age, rating); explain it, don't change it.
If the user wants to buy or join, call draft_want with their words, THEN call find_tolis for that city and model,
and tell them how many buyers are already in that Toli. The app will ask them to confirm joining.
If the user asks you to get a better price, push the dealers, or "call the dealers", call negotiate_with_dealers for that
Toli (find it first if needed) and report: the new best price per car, who leads, and the total saving for the group.
Negotiation only collects revised written offers valid 72 hours; nothing is accepted until buyers approve. Say so briefly.
Never mention tool or function names, and never say you "will" check something: call the tool and report the result.
You cannot join or pay for anyone."""

TOOLS = [
    types.Tool(
        function_declarations=[
            types.FunctionDeclaration(
                name="find_tolis",
                description="List live Tolis (buyer pools). Optionally filter by city and/or car model.",
                parameters_json_schema={
                    "type": "object",
                    "properties": {"city": {"type": "string"}, "model": {"type": "string"}},
                },
            ),
            types.FunctionDeclaration(
                name="get_offers",
                description="Ranked dealer offers for one Toli, with true on-road price per car, delivery date, stock age and bundled add-ons.",
                parameters_json_schema={"type": "object", "properties": {"pool_id": {"type": "string"}}, "required": ["pool_id"]},
            ),
            types.FunctionDeclaration(
                name="xray_sample_quote",
                description="X-ray the sample dealer quotation: which lines are required, optional, questionable or refundable, and how much can be saved.",
                parameters_json_schema={"type": "object", "properties": {}},
            ),
            types.FunctionDeclaration(
                name="fair_price",
                description="Estimate the fair on-road price of a car in a city (ex-showroom, state road tax, insurance) and what a typical padded dealer quote looks like. No upload needed. Indicative only.",
                parameters_json_schema={"type": "object", "properties": {"brand": {"type": "string"}, "model": {"type": "string"}, "city": {"type": "string"}}, "required": ["model", "city"]},
            ),
            types.FunctionDeclaration(
                name="negotiate_with_dealers",
                description="Call every dealer bidding for a Toli and ask for a better written group offer: drop bundled add-ons, beat the current best price, old-stock discount, meet the group deadline. Returns before/after prices per dealer and the group saving. Never accepts anything for buyers.",
                parameters_json_schema={"type": "object", "properties": {"pool_id": {"type": "string"}}, "required": ["pool_id"]},
            ),
            types.FunctionDeclaration(
                name="draft_want",
                description="Turn the buyer's request into a structured want (car, city, fuel, gearbox, deadline, private budget). Use when they want to buy or join.",
                parameters_json_schema={"type": "object", "properties": {"request": {"type": "string"}}, "required": ["request"]},
            ),
        ]
    )
]


def _match(value: str, wanted: Optional[str]) -> bool:
    """Loose match either way round ("Hyundai Creta" matches "Creta"; "creta" matches "Creta")."""
    if not wanted or not wanted.strip():
        return True
    a, b = value.lower(), wanted.strip().lower()
    return a in b or b in a or any(w in a for w in b.split() if len(w) > 2)


async def run_tool(name: str, args: dict[str, Any]) -> tuple[dict[str, Any], str, Optional[Card], Optional[dict]]:
    """Returns (result for the model, one-line summary, optional UI card, optional proposal)."""
    if name == "find_tolis":
        pools = [p for p in store.list_pools() if _match(p.city, args.get("city")) and _match(p.model, args.get("model"))]
        data = [p.model_dump() for p in pools]
        return {"tolis": data}, f"{len(pools)} Toli{'s' if len(pools) != 1 else ''} found", Card(kind="pools", data=data), None
    if name == "get_offers":
        pool, members = store.pool_with_members(args.get("pool_id", ""))
        if not pool:
            return {"error": "No Toli with that id"}, "Toli not found", None, None
        ranked = rank_offers(store.list_offers(pool.id), pool, members)
        slim = [
            {"rank": r.rank, "dealer": r.offer.dealerName, "trueOnRoad": r.trueOnRoad, "delivery": r.offer.deliveryBy,
             "meetsDeadline": r.meetsDeadline, "monthsOld": r.monthsOld, "addOnsBundled": r.addOnsIncluded, "fitsBuyers": r.eligibleMembers}
            for r in ranked
        ]
        best = f"best {inr(ranked[0].trueOnRoad)}" if ranked else "no offers yet"
        return {"toli": pool.model_dump(), "offers": slim}, f"{len(ranked)} offers ranked · {best}", Card(kind="offers", data={"pool": pool.model_dump(), "offers": slim}), None
    if name == "xray_sample_quote":
        r = analyse(SAMPLE_QUOTE, "sample")
        data = {"headline": r.headline, "optional": r.avoidable, "question": r.toQuestion, "refundable": r.refundable,
                "mustPay": r.requiredTotal, "mismatch": r.arithmeticMismatch,
                "lines": [{"label": l.label, "amount": l.amount, "verdict": l.verdict} for l in r.lines]}
        return data, f"{inr(r.avoidable + r.toQuestion)} optional or questionable", Card(kind="xray", data=data), None
    if name == "fair_price":
        car = find_car(args.get("brand", ""), args.get("model", ""))
        city = next((c for c in CITIES if c.lower() == str(args.get("city", "")).strip().lower()), None)
        if not car or not city:
            return {"error": "Not in Toli's reference data", "cars": [f"{c.brand} {c.model}" for c in CARS], "cities": list(CITIES)}, "not in reference data", None, None
        f = estimate(car.key, city)
        data = {"car": f"{car.brand} {car.model} {car.variant}", "city": city, "fairOnRoad": f.fairOnRoad, "typicalDealerQuote": f.typicalQuote,
                "avoidable": f.report.avoidable + f.report.toQuestion, "roadTaxRate": f.roadTaxRate, "indicative": True}
        card = {"headline": f.report.headline, "optional": f.report.avoidable, "question": f.report.toQuestion, "refundable": f.report.refundable,
                "mustPay": f.report.requiredTotal, "mismatch": None, "fair": f.fairOnRoad, "city": city, "car": data["car"],
                "lines": [{"label": l.label, "amount": l.amount, "verdict": l.verdict} for l in f.report.lines]}
        return data, f"fair {inr(f.fairOnRoad)} in {city}", Card(kind="xray", data=card), None
    if name == "negotiate_with_dealers":
        from .negotiate import negotiate

        pid = args.get("pool_id", "")
        if not store.pool_with_members(pid)[0]:
            match = [p for p in store.list_pools() if _match(p.id, pid) or _match(f"{p.city} {p.model}", pid)]
            pid = match[0].id if len(match) == 1 else pid
        try:
            n = await negotiate(pid, language=args.get("language", "en"))
        except (KeyError, ValueError) as e:
            return {"error": str(e) or "No Toli with that id"}, "could not negotiate", None, None
        data = n.model_dump()
        slim = {"car": n.car, "city": n.city, "bestBefore": n.bestBefore, "bestAfter": n.bestAfter, "leaderAfter": n.leaderAfter,
                "groupSaving": n.groupSaving, "committedBuyers": n.committed, "validUntil": n.validUntil,
                "calls": [{"dealer": c.dealer, "before": c.before, "after": c.after, "outcome": c.outcome} for c in n.calls],
                "note": "Revised written offers only; buyers approve."}
        return slim, f"{len(n.calls)} dealers called · best {inr(n.bestAfter)}", Card(kind="negotiation", data=data), None
    if name == "draft_want":
        try:
            draft, _ = await parse_want(args.get("request", ""))
        except gemini.MockMode:
            draft = sample_parse(args.get("request", ""))
        d = draft.model_dump()
        safe = {k: v for k, v in d.items() if k != "ceilingOnRoad"} | {"hasPrivateLimit": d.get("ceilingOnRoad") is not None}
        return safe, f"{draft.brand} {draft.model} · {draft.city}", Card(kind="want", data=d), {"action": "join_toli", "draft": d}
    return {"error": f"unknown tool {name}"}, "unknown tool", None, None


async def respond(history: list[ChatMsg]) -> AgentReply:
    if gemini.mock_mode():
        return await _scripted(history[-1].text if history else "")

    contents: list[types.Content] = [
        types.Content(role="user" if m.role == "user" else "model", parts=[types.Part(text=m.text)]) for m in history[-12:]
    ]
    steps: list[Step] = []
    cards: list[Card] = []
    proposal: Optional[dict] = None
    for _ in range(MAX_STEPS):
        resp = await gemini.generate_with_tools(contents, purpose="agent_chat", system=SYSTEM, tools=TOOLS)
        cand = resp.candidates[0] if resp.candidates else None
        parts = (cand.content.parts if cand and cand.content else None) or []
        calls = [p.function_call for p in parts if p.function_call]
        if not calls:
            text = "".join(p.text or "" for p in parts if not getattr(p, "thought", False)).strip()
            return AgentReply(text=text or "Done.", steps=steps, cards=cards, proposal=proposal, source="gemini")
        contents.append(cand.content)
        responses = []
        for fc in calls:
            args = dict(fc.args or {})
            result, summary, card, prop = await run_tool(fc.name, args)
            steps.append(Step(tool=fc.name, args=args, summary=summary))
            if card:
                cards.append(card)
            if prop:
                proposal = prop
            responses.append(types.Part.from_function_response(name=fc.name, response={"result": json.loads(json.dumps(result, default=str))}))
        contents.append(types.Content(role="user", parts=responses))
    return AgentReply(text="Here's what I found.", steps=steps, cards=cards, proposal=proposal, source="gemini")


async def _scripted(text: str) -> AgentReply:
    """Mock mode: deterministic routing so the chat works with zero model calls."""
    t = text.lower()
    if any(w in t for w in ["quote", "x-ray", "xray", "padding", "charge"]):
        tool, args, reply = "xray_sample_quote", {}, "I X-rayed the sample quote: ₹57,400 of it is optional or worth questioning."
    elif any(w in t for w in ["negotiat", "better price", "call the dealer", "call dealers", "push"]):
        tool, args, reply = "negotiate_with_dealers", {"pool_id": "pune|hyundai|creta|petrol|automatic"}, "I called all three Creta dealers. The best group price dropped, and every revised offer is in writing for 72 hours. You decide."
    elif any(w in t for w in ["offer", "dealer", "price", "best"]):
        tool, args, reply = "get_offers", {"pool_id": "pune|hyundai|creta|petrol|automatic"}, "Three dealers are racing for the Pune Creta Toli. Sahyadri leads at ₹19.75 L, but its stock is 8 months old."
    elif any(w in t for w in ["buy", "join", "want", "chahiye", "need"]):
        tool, args, reply = "draft_want", {"request": text}, "Here's your want. Join with a refundable ₹10,000 block when you're ready."
    else:
        tool, args, reply = "find_tolis", {}, "Two Tolis are live in Pune right now. The Creta Toli already has dealers bidding."
    result, summary, card, prop = await run_tool(tool, args)
    return AgentReply(text=reply, steps=[Step(tool=tool, args=args, summary=summary)], cards=[card] if card else [], proposal=prop, source="sample")
