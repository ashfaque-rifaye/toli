"""Toli Desk engine: collective buying as deterministic tools, with an action log.

Every tool is plain code. Gemini (chat or Live voice) decides WHICH tool to call and talks to people;
it never sets a price, never approves its own out-of-policy deal and never moves money.

Flow: check_inventory -> find_or_create_pool -> search_sellers -> call_seller (x3) -> counter_offer
      -> request_approval (a person decides) -> place_order -> secure_payment (UPI Reserve Pay, mocked)
      -> verify_delivery (Vision Proof) -> release_payment -> ledger.  Plus credit_risk_check and undo_last.

State lives in Firestore (desk/persist.py), or one local JSON file for tests, so the demo survives restarts.
"""

from __future__ import annotations

import copy
import json
import math
import os
import threading
import time
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable

from .. import config
from . import persist
from .goods import BUYER_BY_ID, GOODS, OPEN_POOLS, SELLER_BY_ID, SELLERS, Good, Seller

_LOCK = threading.RLock()
LOG_KEEP = 200


class ToolError(Exception):
    """A tool refused (bad id, policy, wrong order of steps). The message is safe to say to a person."""


# ---- state ---------------------------------------------------------------------------------------------


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _seed() -> dict[str, Any]:
    pools = {}
    for pid, good, area, members, qty, by in OPEN_POOLS:
        pools[pid] = {"id": pid, "good": good, "area": area, "others": members, "othersQty": qty, "neededBy": by,
                      "buyers": {}, "status": "open", "quotes": {}, "award": None, "approval": None, "orderId": None}
    return {
        "pools": pools,
        "orders": {},
        "approvals": {},
        "stock": {b.id: dict(b.stock) for b in BUYER_BY_ID.values()},
        "ledger": [],
        "log": [],
        "undo": [],
        "seq": 0,
    }


_state: dict[str, Any] | None = None


def _load() -> dict[str, Any]:
    global _state
    if _state is None:
        _state = persist.store().load()
        if _state is None:
            _state = _seed()
            persist.store().save(_state)
    return _state


def _save() -> None:
    persist.store().save(_state)


def reset() -> None:
    global _state
    with _LOCK:
        persist.store().clear()
        _state = _seed()
        _save()


def storage() -> str:
    """Which backend holds the desk: 'firestore' or 'json'."""
    return persist.store().name


def _id(prefix: str) -> str:
    s = _load()
    s["seq"] += 1
    return f"{prefix}-{s['seq']:04d}"


def snapshot() -> dict[str, Any]:
    """Everything the desk UI shows."""
    with _LOCK:
        s = _load()
        return {
            "pools": [pool_view(p) for p in s["pools"].values()],
            "orders": list(s["orders"].values()),
            "approvals": list(s["approvals"].values()),
            "stock": s["stock"],
            "ledger": s["ledger"][-50:],
            "log": s["log"][-60:],
            "canUndo": bool(s["undo"]),
            "storage": storage(),
            "buyers": [{"id": b.id, "name": b.name, "person": b.person, "kind": b.kind, "area": b.area, "language": b.language, "art": b.art} for b in BUYER_BY_ID.values()],
            "sellers": [seller_view(x) for x in SELLERS],
            "goods": [{"key": g.key, "name": g.name, "nameTa": g.name_ta, "unit": g.unit, "listPrice": g.list_price, "art": g.art,
                       "tiers": [[q, round(_round_near(g.list_price * (1 - d), g.round_to), 2)] for q, d in g.tiers]} for g in GOODS.values()],
            "indicative": True,
        }


def snapshot_order(order_id: str) -> dict | None:
    with _LOCK:
        o = _load()["orders"].get(order_id)
        return copy.deepcopy(o) if o else None


# ---- pricing (pure) ---------------------------------------------------------------------------------------


def tier_discount(good: Good, qty: float) -> float:
    return max(d for q, d in good.tiers if qty >= q)


def _round_up(x: float, step: float) -> float:
    return round(math.ceil(round(x / step, 6)) * step, 2)


def _round_near(x: float, step: float) -> float:
    return round(round(x / step) * step, 2)


def benchmark_price(good: Good, qty: float) -> float:
    """What a big buyer pays at this volume. Toli asks for exactly this (rounded up: never over-ask)."""
    d = tier_discount(good, qty)
    return good.list_price if d == 0 else _round_up(good.list_price * (1 - d), good.round_to)


def floor_price(seller: Seller, good: Good, qty: float) -> float:
    return _round_up(good.list_price * (1 - tier_discount(good, qty) - seller.slack), good.round_to)


def opening_price(seller: Seller, good: Good, qty: float) -> float:
    return _round_near(good.list_price * (1 - tier_discount(good, qty) * seller.opening_share), good.round_to)


def inr(x: float) -> str:
    """₹ with Indian digit grouping; paise only when there are any."""
    neg, x = x < 0, abs(x)
    whole, paise = int(x), round((x - int(x)) * 100)
    if paise == 100:
        whole, paise = whole + 1, 0
    s = str(whole)
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:])
            head = head[:-2]
        if head:
            parts.insert(0, head)
        s = ",".join(parts + [tail])
    return ("-" if neg else "") + "₹" + s + (f".{paise:02d}" if paise else "")


# ---- views -------------------------------------------------------------------------------------------------


def pool_qty(p: dict) -> float:
    return p["othersQty"] + sum(p["buyers"].values())


def pool_members(p: dict) -> int:
    return p["others"] + len(p["buyers"])


def pool_view(p: dict) -> dict:
    g = GOODS[p["good"]]
    q = pool_qty(p)
    bench = benchmark_price(g, q)
    return {
        **{k: p[k] for k in ("id", "good", "area", "neededBy", "status", "award", "approval", "orderId")},
        "goodName": g.name, "unit": g.unit, "members": pool_members(p), "qty": q, "buyers": p["buyers"],
        "listPrice": g.list_price, "benchmarkPrice": bench, "tierDiscount": tier_discount(g, q),
        "quotes": list(p["quotes"].values()), "delivery": p.get("delivery", {}),
    }


def seller_view(x: Seller) -> dict:
    return {"id": x.id, "name": x.name, "person": x.person, "area": x.area, "goods": list(x.goods), "languages": list(x.languages),
            "rating": x.rating, "phoneOnly": x.phone_only, "km": x.km, "terms": x.terms, "art": x.art}


# ---- tools -------------------------------------------------------------------------------------------------


def _buyer(buyer_id: str):
    b = BUYER_BY_ID.get(str(buyer_id).strip().lower())
    if not b:
        raise ToolError(f"No buyer '{buyer_id}'. Known: {', '.join(BUYER_BY_ID)}")
    return b


def _good(key: str) -> Good:
    k = str(key).strip().lower()
    g = GOODS.get(k) or next((g for g in GOODS.values() if k and (k in g.name.lower() or k in g.key or g.name_ta == key)), None)
    if not g:
        raise ToolError(f"Toli doesn't trade '{key}' yet. Goods: {', '.join(GOODS)}")
    return g


def _pool(pool_id: str) -> dict:
    s = _load()
    p = s["pools"].get(str(pool_id))
    if not p:
        raise ToolError(f"No pool '{pool_id}'")
    return p


def _seller(seller_id: str) -> Seller:
    x = SELLER_BY_ID.get(str(seller_id).strip().lower())
    if not x:
        raise ToolError(f"No seller '{seller_id}'")
    return x


def check_inventory(buyer_id: str, good: str = "") -> dict:
    b = _buyer(buyer_id)
    stock = _load()["stock"].get(b.id, {})
    keys = [_good(good).key] if good else list(b.weekly_use or stock)
    items = []
    for k in keys:
        use = b.weekly_use.get(k, 0)
        have = stock.get(k, 0)
        days = round(have / use * 7, 1) if use else None
        need = max(0.0, use - have)  # top up to one week of use
        items.append({"good": k, "name": GOODS[k].name, "unit": GOODS[k].unit, "inStock": have, "weeklyUse": use,
                      "daysOfCover": days, "suggestedQty": round(need), "maxUnitPrice": b.policy.max_unit_price.get(k)})
    return {"buyer": b.name, "person": b.person, "items": items, "verifiedTrades": b.verified_trades}


def _when(p: dict) -> str:
    """Date plus the tightest time window and number of drop points, for the seller call."""
    d = p.get("delivery", {})
    wins = sorted({v["window"] for v in d.values() if v.get("window")})
    drops = len(d) or 1
    return f"{p['neededBy']}{', ' + wins[0] if wins else ''}, {drops} drop point{'s' if drops > 1 else ''}"


def find_or_create_pool(buyer_id: str, good: str, qty: float, needed_by: str = "", deliver_to: str = "", deliver_window: str = "") -> dict:
    b, g = _buyer(buyer_id), _good(good)
    qty = float(qty)
    if qty <= 0:
        raise ToolError("Quantity must be more than zero")
    if needed_by and needed_by < date.today().isoformat():
        raise ToolError(f"{needed_by} has already passed (today is {date.today().isoformat()}); ask which day they need it")
    s = _load()
    p = next((p for p in s["pools"].values() if p["good"] == g.key and p["status"] in ("open", "negotiating")), None)
    created = p is None
    if p is not None and (p["neededBy"] < date.today().isoformat() or (needed_by and needed_by < p["neededBy"])):
        p["neededBy"] = needed_by or (date.today() + timedelta(days=5)).isoformat()  # a stale or later date: the earliest need wins
    if created:
        pid = _id(f"pool-{g.key}")
        p = {"id": pid, "good": g.key, "area": b.area, "others": 0, "othersQty": 0.0,
             "neededBy": needed_by or (date.today() + timedelta(days=5)).isoformat(), "buyers": {}, "status": "open",
             "quotes": {}, "award": None, "approval": None, "orderId": None}
        s["pools"][pid] = p
    before = p["buyers"].get(b.id)
    s["undo"].append({"kind": "pool_join", "pool": p["id"], "buyer": b.id, "before": before, "created": created,
                      "label": f"{b.person}'s {qty:g} {g.unit} of {g.name.lower()}"})
    p["buyers"][b.id] = qty
    # Where and when this buyer wants it: sellers quote for the drop points and time windows, not just the item.
    p.setdefault("delivery", {})[b.id] = {"to": (deliver_to or f"{b.name}, {b.area}")[:160], "window": (deliver_window or "")[:80]}
    p["quotes"] = {}  # volume changed: old quotes are stale
    p["status"] = "open"
    v = pool_view(p)
    alone = benchmark_price(g, qty)
    return {"pool": v, "joined": True, "created": created, "yourQty": qty,
            "aloneYouWouldPay": alone, "poolTargetPrice": v["benchmarkPrice"],
            "message": f"{v['members']} buyers, {v['qty']:g} {g.unit} pooled. Big-buyer price at this volume: {inr(v['benchmarkPrice'])}/{g.unit} "
                       f"(alone: {inr(alone)}). Delivery to {p['delivery'][b.id]['to']}"
                       f"{', ' + p['delivery'][b.id]['window'] if p['delivery'][b.id]['window'] else ''} by {p['neededBy']}."}


def search_sellers(good: str, qty: float = 0, area: str = "") -> dict:
    g = _good(good)
    out = []
    for x in SELLERS:
        if g.key not in x.goods:
            continue
        cap = x.capacity.get(g.key, 0)
        out.append({**seller_view(x), "capacity": cap, "canSupply": cap >= float(qty or 0)})
    out.sort(key=lambda r: (not r["canSupply"], r["km"], -r["rating"]))
    return {"good": g.key, "qty": qty, "sellers": out, "phoneOnly": sum(1 for r in out if r["phoneOnly"])}


def _say(seller: Seller, en: str, ta: str) -> dict:
    return {"who": seller.person, "lang": "ta" if "ta" in seller.languages else seller.languages[0], "text": ta if "ta" in seller.languages else en, "en": en}


def _toli(en: str, ta: str, seller: Seller) -> dict:
    tamil = "ta" in seller.languages
    return {"who": "Toli", "lang": "ta" if tamil else "en", "text": ta if tamil else en, "en": en}


def call_seller(pool_id: str, seller_id: str) -> dict:
    """Phone the seller (simulated on the seller's side) and get an opening quote for the whole pool."""
    p, x = _pool(pool_id), _seller(seller_id)
    g = GOODS[p["good"]]
    if g.key not in x.goods:
        raise ToolError(f"{x.name} doesn't sell {g.name.lower()}")
    q = pool_qty(p)
    if x.capacity.get(g.key, 0) < q:
        raise ToolError(f"{x.name} can supply at most {x.capacity.get(g.key, 0):g} {g.unit}; the pool needs {q:g}")
    price = opening_price(x, g, q)
    u = g.unit
    lines = [
        _toli(f"Hello {x.person}, this is Toli, an AI buying agent, calling for {pool_members(p)} Chennai buyers. We need {q:g} {u} of {g.name.lower()} by {_when(p)}, paid by UPI the moment it's delivered and checked. What's your best rate?",
              f"Vanakkam {x.person}, naan Toli, oru AI buying agent. {pool_members(p)} Chennai buyers-kaaga {q:g} {u} {g.name_ta} venum, {_when(p)} kulla. Delivery check aanadhum UPI-la udane payment. Ungal best rate enna?", x),
        _say(x, f"For {q:g} {u}? I can do {inr(price)} per {u}.", f"{q:g} {u}-a? {u}-kku {inr(price)} pannalaam."),
    ]
    if x.terms != "upi_reserve":
        lines.append(_say(x, "But I need 50% cash in advance.", "Aana 50% cash advance-a venum."))
    quote = {"seller": x.id, "sellerName": x.name, "person": x.person, "round": 1, "price": price, "terms": x.terms,
             "total": round(price * q, 2), "outcome": "opening", "transcript": lines, "at": _now()}
    p["quotes"][x.id] = quote
    p["status"] = "negotiating"
    return {"quote": {k: v for k, v in quote.items() if k != "transcript"}, "transcript": lines,
            "listPrice": g.list_price, "benchmarkPrice": benchmark_price(g, q)}


def counter_offer(pool_id: str, seller_id: str) -> dict:
    """Ask for the big-buyer price (planned by code). The seller accepts if it clears their floor, else counters at it."""
    p, x = _pool(pool_id), _seller(seller_id)
    if x.id not in p["quotes"]:
        raise ToolError(f"Call {x.name} first")
    g = GOODS[p["good"]]
    q = pool_qty(p)
    prev = p["quotes"][x.id]
    ask = benchmark_price(g, q)
    floor = floor_price(x, g, q)
    u = g.unit
    lines = [_toli(f"{pool_members(p)} buyers, one delivery, guaranteed payment on proof. Big buyers get {inr(ask)} per {u} at this volume. Can you match it?",
                   f"{pool_members(p)} buyers, orey delivery, proof-la payment guarantee. Indha volume-ku periya buyers-ku {inr(ask)} per {u} kidaikkudhu. Match panna mudiyumaa?", x)]
    if prev["price"] <= ask:
        price, outcome = prev["price"], "accepted"
        lines.append(_say(x, "My rate is already there. Done.", "En rate already adhu dhaan. Seri."))
    elif ask >= floor:
        price, outcome = ask, "accepted"
        lines.append(_say(x, f"OK, {inr(ask)} for the full lot. Deal.", f"Seri, full lot-ku {inr(ask)}. Deal."))
    else:
        price, outcome = floor, "countered"
        lines.append(_say(x, f"Can't go that low. {inr(floor)} is my last.", f"Avlo kammi mudiyaadhu. {inr(floor)} dhaan last."))
    quote = {**prev, "round": prev["round"] + 1, "price": price, "total": round(price * q, 2), "outcome": outcome,
             "transcript": prev["transcript"] + lines, "at": _now()}
    p["quotes"][x.id] = quote
    saving = round((g.list_price - price) * q, 2)
    return {"quote": {k: v for k, v in quote.items() if k != "transcript"}, "transcript": lines, "asked": ask,
            "savingVsList": saving, "savingPct": round((g.list_price - price) / g.list_price * 100, 1)}


def phone_plan(pool_id: str, seller_id: str) -> dict:
    """What Toli may say on a real call, planned by code: the pool, the exact ask and the terms. Gemini only speaks it."""
    p, x = _pool(pool_id), _seller(seller_id)
    g = GOODS[p["good"]]
    q = pool_qty(p)
    return {"pool": p["id"], "seller": x.id, "sellerName": x.name, "person": x.person, "good": g.name, "goodTa": g.name_ta,
            "unit": g.unit, "qty": q, "members": pool_members(p), "neededBy": p["neededBy"], "listPrice": g.list_price,
            "ask": benchmark_price(g, q), "languages": list(x.languages)}


def record_phone_quote(pool_id: str, seller_id: str, price: float, cash_advance: bool = False, agreed: bool = False,
                       transcript: list | None = None, call_id: str = "") -> dict:
    """A price the seller said on a real phone call. Code checks it (the rupee guard) before it counts as a quote."""
    p, x = _pool(pool_id), _seller(seller_id)
    g = GOODS[p["good"]]
    q = pool_qty(p)
    price = float(price)
    if not (0.5 * g.list_price <= price <= 1.5 * g.list_price):
        raise ToolError(f"{inr(price)} per {g.unit} is not a believable price for {g.name.lower()} (list {inr(g.list_price)}); ask again")
    prev = p["quotes"].get(x.id)
    ask = benchmark_price(g, q)
    outcome = "accepted" if agreed and price <= ask + 1e-9 else ("countered" if prev else "opening")
    lines = [l if isinstance(l, dict) else {"who": "?", "lang": "", "text": str(l), "en": str(l)} for l in (transcript or [])]
    quote = {"seller": x.id, "sellerName": x.name, "person": x.person, "round": (prev["round"] + 1) if prev else 1, "price": round(price, 2),
             "terms": "cash_advance_50" if cash_advance else "upi_reserve", "total": round(price * q, 2), "outcome": outcome,
             "transcript": ((prev or {}).get("transcript", []) if prev and prev.get("callId") == call_id else []) + lines,
             "at": _now(), "source": "phone", "callId": call_id}
    p["quotes"][x.id] = quote
    p["status"] = "negotiating"
    return {"quote": {k: v for k, v in quote.items() if k != "transcript"}, "asked": ask,
            "savingVsList": round((g.list_price - price) * q, 2)}


def _policy_issues(p: dict, x: Seller, price: float) -> list[str]:
    g = GOODS[p["good"]]
    issues = []
    for bid in p["buyers"]:
        b = BUYER_BY_ID[bid]
        cap = b.policy.max_unit_price.get(g.key)
        if cap is not None and price > cap:
            issues.append(f"{inr(price)}/{g.unit} is above your limit of {inr(cap)}")
        if x.terms not in b.policy.allowed_terms:
            issues.append(f"{x.name} wants 50% cash in advance; {b.person}'s policy allows only UPI Reserve Pay (pay on proof)")
        value = price * pool_qty(p)
        if value > b.policy.approve_above:
            issues.append(f"order value {inr(value)} is above {inr(b.policy.approve_above)}, which needs a person's yes")
    return list(dict.fromkeys(issues))


def best_quote(pool_id: str) -> dict:
    """Code picks the winner: allowed terms first, then lowest price, then rating."""
    p = _pool(pool_id)
    if not p["quotes"]:
        raise ToolError("No quotes yet: call the sellers first")
    allowed = lambda q: all(q["terms"] in BUYER_BY_ID[b].policy.allowed_terms for b in p["buyers"]) or not p["buyers"]  # noqa: E731
    ranked = sorted(p["quotes"].values(), key=lambda q: (not allowed(q), q["price"], -SELLER_BY_ID[q["seller"]].rating))
    return {"best": {k: v for k, v in ranked[0].items() if k != "transcript"},
            "ranked": [{"seller": q["seller"], "sellerName": q["sellerName"], "price": q["price"], "terms": q["terms"], "outcome": q["outcome"], "allowed": allowed(q)} for q in ranked]}


def request_approval(pool_id: str, seller_id: str, reason: str = "") -> dict:
    p, x = _pool(pool_id), _seller(seller_id)
    q = p["quotes"].get(x.id)
    if not q:
        raise ToolError(f"No quote from {x.name}")
    issues = _policy_issues(p, x, q["price"])
    aid = _id("approval")
    a = {"id": aid, "pool": p["id"], "seller": x.id, "sellerName": x.name, "price": q["price"], "total": q["total"], "terms": q["terms"],
         "issues": issues, "reason": reason or "; ".join(issues) or "Buyer asked to confirm", "status": "pending", "at": _now(),
         "approver": BUYER_BY_ID[next(iter(p["buyers"]))].person if p["buyers"] else "pool admin"}
    _load()["approvals"][aid] = a
    p["approval"] = aid
    return {"approval": a, "message": f"Sent to {a['approver']} for a yes or no. Nothing is ordered until they decide."}


def secure_payment_googlepay(order_id: str, network: str = "", details: str = "", by: str = "buyer") -> dict:
    """Human only (the Google Pay button, never the model): Google Pay TEST returned a payment token, so the
    order's shares are held exactly as with UPI Reserve Pay, with Google Pay recorded as the rail.
    Production: send the token to the PSP as an authorisation hold, capture on proof."""
    with _LOCK:
        _load()
        result = secure_payment(order_id)
        o = _order(order_id)
        card = " ".join(x for x in (network.title(), f"•••• {details}" if details else "") if x)
        o["payment"]["rail"] = f"Google Pay (TEST){' · ' + card if card else ''}"
        o["payment"]["shares"] = [{**sh, "mandate": sh["mandate"].replace("UPIRP-MOCK", "GPAY-TEST")} for sh in o["payment"]["shares"]]
        _log("secure_payment", {"order_id": order_id, "rail": "google_pay_test"}, f"Held with Google Pay (TEST) by {by}", 0, True, actor="human")
        _save()
        return result


def decide_approval(approval_id: str, approve: bool, by: str = "buyer") -> dict:
    """Human only: called from the UI button, never exposed to the model."""
    with _LOCK:
        s = _load()
        a = s["approvals"].get(approval_id)
        if not a:
            raise ToolError("No such approval")
        if a["status"] != "pending":
            raise ToolError(f"Already {a['status']}")
        a["status"] = "approved" if approve else "rejected"
        a["decidedBy"], a["decidedAt"] = by, _now()
        _log("decide_approval", {"approval_id": approval_id, "approve": approve}, f"{a['status']} by {by}", 0, True, actor="human")
        _save()
        return a


def place_order(pool_id: str, seller_id: str) -> dict:
    p, x = _pool(pool_id), _seller(seller_id)
    q = p["quotes"].get(x.id)
    if not q:
        raise ToolError(f"No quote from {x.name}")
    if p["orderId"]:
        raise ToolError("This pool already has an order")
    issues = _policy_issues(p, x, q["price"])
    hard = [i for i in issues if "cash in advance" in i]
    if hard:
        raise ToolError("Blocked by policy: " + hard[0] + ". Pick another seller.")
    if issues:
        a = _load()["approvals"].get(p["approval"] or "")
        if not a or a["status"] != "approved" or a["seller"] != x.id or a["price"] != q["price"]:
            raise ToolError("Needs a person's approval first: " + "; ".join(issues))
    g = GOODS[p["good"]]
    oid = _id("order")
    o = {"id": oid, "pool": p["id"], "good": g.key, "goodName": g.name, "unit": g.unit, "seller": x.id, "sellerName": x.name,
         "price": q["price"], "qty": pool_qty(p), "total": q["total"], "members": pool_members(p), "buyers": dict(p["buyers"]),
         "listTotal": round(g.list_price * pool_qty(p), 2), "saving": round((g.list_price - q["price"]) * pool_qty(p), 2),
         "status": "placed", "payment": None, "proof": None, "at": _now()}
    _load()["orders"][oid] = o
    p["orderId"], p["status"], p["award"] = oid, "ordered", x.id
    _load()["undo"].append({"kind": "order", "order": oid, "pool": p["id"], "label": f"order {oid} with {x.name}"})
    return {"order": o, "message": f"Ordered {o['qty']:g} {g.unit} from {x.name} at {inr(o['price'])}/{g.unit}. The group saves {inr(o['saving'])}."}


def secure_payment(order_id: str) -> dict:
    """UPI Reserve Pay (MOCK): each buyer's share is blocked in their own bank, not moved."""
    o = _order(order_id)
    if o["payment"]:
        raise ToolError("Payment already secured")
    shares = [{"buyer": bid, "amount": round(o["price"] * qty, 2), "mandate": f"UPIRP-MOCK-{o['id']}-{bid[:4].upper()}"} for bid, qty in o["buyers"].items()]
    others = round(o["total"] - sum(s["amount"] for s in shares), 2)
    o["payment"] = {"rail": "UPI Reserve Pay (mock)", "status": "blocked", "shares": shares, "othersBlocked": others, "at": _now()}
    o["status"] = "paid_blocked"
    return {"payment": o["payment"], "message": f"{inr(o['total'])} blocked across {o['members']} buyers' own banks. Released only when the delivery is verified. Toli never holds the money."}


def _order(order_id: str) -> dict:
    o = _load()["orders"].get(str(order_id))
    if not o:
        raise ToolError(f"No order '{order_id}'")
    return o


VIN_RE = __import__("re").compile(r"^[A-HJ-NPR-Z0-9]{17}$")


def verify_delivery(order_id: str, observed_qty: float = 0, grade: str = "", vin: str = "", odometer_km: float = -1, notes: str = "") -> dict:
    """Vision Proof: compare what the camera saw (read by Gemini) with the order. The pass/fail is code."""
    o = _order(order_id)
    checks = []
    if o["good"] == "suv":
        checks.append({"check": "VIN format", "ok": bool(VIN_RE.match(vin.strip().upper())), "seen": vin or "not read"})
        checks.append({"check": "Odometer under 50 km (new car)", "ok": 0 <= float(odometer_km) <= 50, "seen": odometer_km})
    else:
        if o["good"] in ("onion", "tomato"):
            checks.append({"check": "Grade A (firm, no sprouting or rot)", "ok": grade.strip().lower() in ("a", "grade a", "good"), "seen": grade or "not judged"})
        tol = 0.02 * o["qty"]
        oq = float(observed_qty or 0)
        checks.append({"check": f"Quantity within 2% of {o['qty']:g} {o['unit']}", "ok": abs(oq - o["qty"]) <= tol, "seen": oq})
    ok = all(c["ok"] for c in checks)
    o["proof"] = {"ok": ok, "checks": checks, "notes": notes, "at": _now()}
    o["status"] = "verified" if ok else "disputed"
    return {"proof": o["proof"], "message": "Delivery verified." if ok else "Delivery does NOT match: payment stays blocked and the seller is told why."}


def attach_photo(order_id: str, uri: str) -> None:
    """Record where the delivery photo is kept (Cloud Storage), next to the proof result."""
    with _LOCK:
        o = _order(order_id)
        if o.get("proof") is not None:
            o["proof"]["photo"] = uri
            _save()


def release_payment(order_id: str) -> dict:
    o = _order(order_id)
    if not o["payment"] or o["payment"]["status"] != "blocked":
        raise ToolError("No blocked payment to release")
    if not (o["proof"] and o["proof"]["ok"]):
        raise ToolError("Delivery isn't verified yet; money stays blocked")
    s = _load()
    o["payment"]["status"], o["payment"]["releasedAt"] = "released", _now()
    o["status"] = "settled"
    for bid, qty in o["buyers"].items():
        s["stock"].setdefault(bid, {})
        s["stock"][bid][o["good"]] = s["stock"][bid].get(o["good"], 0) + qty
        s["ledger"].append({"at": _now(), "buyer": bid, "good": o["good"], "qty": qty, "price": o["price"], "amount": round(qty * o["price"], 2),
                            "seller": o["seller"], "order": o["id"], "kind": "verified_trade"})
    s["undo"] = [u for u in s["undo"] if u.get("order") != o["id"] and u.get("pool") != o["pool"]]  # settled money can't be undone
    return {"payment": o["payment"], "message": f"{inr(o['total'])} paid to {o['sellerName']} by UPI. Trade recorded in the ledger as verified."}


def credit_risk_check(buyer_id: str, amount: float) -> dict:
    """Partner lender API (MOCK): scores from Toli's verified trade history only."""
    b = _buyer(buyer_id)
    s = _load()
    trades = b.verified_trades + sum(1 for l in s["ledger"] if l["buyer"] == b.id)
    if b.kind == "office":  # salaried colleagues: salary account via Account Aggregator consent (mock)
        score, limit, basis = 782, 2_000_000, "salary account (Account Aggregator consent, mock)"
    else:
        score, limit = min(900, 600 + trades * 18), round(min(2_500_000, 50_000 + trades * 60_000), -3)
        basis = f"{trades} verified Toli trades"
    ok = float(amount) <= limit
    return {"lender": "Partner bank (mock API)", "buyer": b.name, "basis": basis, "verifiedTrades": trades, "score": score, "limit": limit, "amount": float(amount),
            "decision": "pre-approved" if ok else ("refer to officer" if trades else "needs documents"),
            "rate": (("8.90" if b.kind == "office" else f"{max(10.5, 16 - trades * 0.25):.2f}") + "% p.a.") if ok else None,
            "note": "Mock lender. Real flow: Account Aggregator consent + lender API."}


def undo_last() -> dict:
    s = _load()
    if not s["undo"]:
        raise ToolError("Nothing to undo")
    u = s["undo"].pop()
    if u["kind"] == "pool_join":
        p = s["pools"][u["pool"]]
        if p["orderId"]:
            raise ToolError("That pool already has an order; undo the order first")
        if u["created"] and not u["before"]:
            del s["pools"][u["pool"]]
        elif u["before"] is None:
            p["buyers"].pop(u["buyer"], None)
        else:
            p["buyers"][u["buyer"]] = u["before"]
        p["quotes"] = {}
    elif u["kind"] == "order":
        o = s["orders"][u["order"]]
        if o["payment"] and o["payment"]["status"] == "released":
            raise ToolError("Payment already released; can't undo")
        o["status"] = "cancelled"
        if o["payment"]:
            o["payment"]["status"] = "unblocked"
        p = s["pools"][u["pool"]]
        p["orderId"], p["status"], p["award"] = None, "negotiating", None
    return {"undone": u["label"], "message": f"Undone: {u['label']}."}


# ---- registry + action log ------------------------------------------------------------------------------

def check_policy(pool_id: str, seller_id: str) -> dict:
    """Read-only: what the buyers' rules say about this seller's latest quote (code, not the model)."""
    p, x = _pool(pool_id), _seller(seller_id)
    q = p["quotes"].get(x.id)
    if not q:
        raise ToolError(f"No quote from {x.name}")
    issues = _policy_issues(p, x, q["price"])
    hard = [i for i in issues if "cash in advance" in i]
    return {"seller": x.id, "sellerName": x.name, "price": q["price"], "total": q["total"], "issues": issues,
            "verdict": "blocked" if hard else ("needs_person" if issues else "auto_ok")}


def pool_status(pool_id: str) -> dict:
    """Read-only: where a pool's journey stands, so the orchestrator knows the next step."""
    p = _pool(pool_id)
    s = _load()
    a = s["approvals"].get(p["approval"] or "")
    o = s["orders"].get(p["orderId"] or "")
    stage = "pooling"
    if p["quotes"]:
        stage = "quoted"
    if a:
        stage = {"pending": "waiting_for_person", "approved": "approved", "rejected": "rejected"}[a["status"]]
    if o:
        stage = "ordered"
        if o["payment"]:
            stage = "payment_blocked"
        if o["proof"]:
            stage = "proof_ok" if o["proof"]["ok"] else "proof_failed"
        if o["status"] == "settled":
            stage = "settled"
    return {"pool_id": p["id"], "good": p["good"], "qty": pool_qty(p), "members": pool_members(p), "stage": stage,
            "quotes": len(p["quotes"]), "approval": {"id": a["id"], "status": a["status"], "seller": a["seller"]} if a else None,
            "order": {"id": o["id"], "seller": o["seller"], "status": o["status"], "total": o["total"],
                      "proofOk": (o["proof"] or {}).get("ok")} if o else None}


TOOLS: dict[str, Callable[..., dict]] = {
    "check_policy": check_policy,
    "pool_status": pool_status,
    "check_inventory": check_inventory,
    "find_or_create_pool": find_or_create_pool,
    "search_sellers": search_sellers,
    "call_seller": call_seller,
    "counter_offer": counter_offer,
    "best_quote": best_quote,
    "request_approval": request_approval,
    "place_order": place_order,
    "secure_payment": secure_payment,
    "verify_delivery": verify_delivery,
    "release_payment": release_payment,
    "credit_risk_check": credit_risk_check,
    "undo_last": undo_last,
    "record_phone_quote": record_phone_quote,
}


def _log(tool: str, args: dict, summary: str, ms: float, ok: bool, actor: str = "agent", by: str = "") -> dict:
    s = _load()
    entry = {"id": _id("log"), "at": _now(), "tool": tool, "args": args, "summary": summary, "ms": round(ms, 1), "ok": ok, "actor": actor}
    if by:
        entry["by"] = by  # which ADK agent called it
    s["log"].append(entry)
    del s["log"][:-LOG_KEEP]
    return entry


def _summary(tool: str, r: dict) -> str:
    if "message" in r:
        return r["message"]
    if tool == "check_inventory":
        return "; ".join(f"{i['name']}: {i['inStock']:g} {i['unit']} in stock, suggest {i['suggestedQty']:g}" for i in r["items"])
    if tool == "search_sellers":
        return f"{len(r['sellers'])} sellers, {r['phoneOnly']} reachable only by phone"
    if tool in ("call_seller", "counter_offer", "record_phone_quote"):
        q = r["quote"]
        return f"{q['sellerName']}: {inr(q['price'])} ({q['outcome']})"
    if tool == "best_quote":
        return f"best: {r['best']['sellerName']} at {inr(r['best']['price'])}"
    if tool == "check_policy":
        return f"{r['sellerName']}: {r['verdict'].replace('_', ' ')}" + (f" ({'; '.join(r['issues'])})" if r["issues"] else "")
    if tool == "pool_status":
        return f"stage: {r['stage'].replace('_', ' ')}"
    if tool == "credit_risk_check":
        return f"{r['decision']}, limit {inr(r['limit'])}, score {r['score']}"
    return "done"


def run(tool: str, args: dict | None = None, actor: str = "agent", by: str = "") -> tuple[dict, str, bool]:
    """Run one tool by name, log it with latency, persist. Returns (result, summary, ok)."""
    global _state
    args = {k: v for k, v in (args or {}).items() if v is not None}
    fn = TOOLS.get(tool)
    with _LOCK:
        t0 = time.perf_counter()
        snapshot_before = copy.deepcopy(_load())
        try:
            if not fn:
                raise ToolError(f"Unknown tool {tool}")
            result = fn(**args)
            ok, summary = True, _summary(tool, result)
        except ToolError as e:
            _state = snapshot_before  # a refused step changes nothing
            result, ok, summary = {"error": str(e)}, False, str(e)
        except TypeError as e:
            _state = snapshot_before
            result, ok, summary = {"error": f"Bad arguments for {tool}: {e}"}, False, f"bad arguments ({e})"
        _log(tool, {k: v for k, v in args.items() if k != "transcript"}, summary, (time.perf_counter() - t0) * 1000, ok, actor, by)
        _save()
        return result, summary, ok
