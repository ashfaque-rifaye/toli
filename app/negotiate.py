"""Toli Negotiator: the agent "calls" every dealer bidding for a Toli and asks for a better written offer.

Split of responsibilities (Toli's rule: AI talks, code decides money):
  * CODE decides every ask and every number: what to ask each dealer for (drop bundled add-ons, beat the
    current leader, an old-stock discount, meet the group's deadline) and what the dealer agrees to.
  * GEMINI only writes the spoken call script around those fixed numbers, in the requested language.
  * Nothing is accepted for the buyers. Dealers give a revised written offer valid for 72 hours; buyers approve.

Demo honesty: dealers in the seed data are fictional, so their side of the call is simulated by a
deterministic "dealer desk" model (each dealer has a hidden flexibility derived from its name and stock age).
In production the same plan is executed by a real voice call (Gemini Live over telephony) or pushed to the
dealer's Dealer Desk, and the dealer's answer replaces the simulation.
"""

from __future__ import annotations

import hashlib
import logging
import re
from datetime import datetime, timezone
from typing import Literal, Optional

from pydantic import BaseModel, Field

from . import gemini, store
from .catalog import find_car
from .models import Offer, QuoteLine
from .pools import RankedOffer, rank_offers
from .xray import inr

log = logging.getLogger(__name__)

ADDON_CATEGORIES = {"accessories", "extended_warranty", "handling_logistics", "coating_treatment", "rsa_amc", "other_fee"}
BEAT_BY = 5000  # how far under the current leader Toli asks a challenger to go
VALID_HOURS = 72


class Ask(BaseModel):
    kind: Literal["drop_addons", "beat_leader", "old_stock", "deadline", "sweeten"]
    ask: str
    amount: int = 0
    granted: bool = False
    granted_amount: int = 0


class Turn(BaseModel):
    speaker: Literal["toli", "dealer"]
    text: str


class DealerCall(BaseModel):
    dealer: str
    offerId: str
    before: int  # true on-road per car before the call
    after: int  # after
    saving: int
    asks: list[Ask]
    deliveryBefore: str
    deliveryAfter: str
    outcome: Literal["improved", "final", "no_change"]
    transcript: list[Turn] = []
    seconds: int = 0


class Negotiation(BaseModel):
    id: str
    poolId: str
    car: str
    city: str
    language: str
    calls: list[DealerCall]
    bestBefore: int
    bestAfter: int
    leaderBefore: str
    leaderAfter: str
    groupSaving: int  # (bestBefore - bestAfter) x committed buyers
    committed: int
    validUntil: str
    createdAt: str
    scriptSource: str  # "gemini" or "template"
    note: str = "Dealers in the demo are fictional and their side of the call is simulated. Nothing is accepted until buyers approve."


def _flex(dealer: str, ex_showroom: float, months_old: Optional[int]) -> int:
    """Hidden room a (simulated) dealer has to move, in rupees: 0.6%–2.2% of ex-showroom, +1% for stock 6+ months old."""
    h = int(hashlib.sha256(dealer.encode()).hexdigest()[:8], 16) / 0xFFFFFFFF
    pct = 0.006 + 0.016 * h + (0.01 if (months_old or 0) >= 6 else 0.0)
    return int(round(ex_showroom * pct, -3))


def _ex_showroom(o: Offer) -> float:
    return next((l.amount for l in o.lines if l.category == "ex_showroom"), 0.0)


def plan_and_simulate(ranked: list[RankedOffer], pool_deadline: str) -> list[tuple[RankedOffer, list[Ask], int, str]]:
    """Deterministic: returns (offer, asks with outcomes, extra discount granted, new delivery date) per dealer."""
    out = []
    current = {x.offer.id: x.trueOnRoad for x in ranked}  # calls run in order; later dealers hear the updated best
    for r in ranked:
        o = r.offer
        ex = _ex_showroom(o)
        room = _flex(o.dealerName, ex, r.monthsOld)
        others = [v for k, v in current.items() if k != o.id]
        asks: list[Ask] = []
        if r.addOnsIncluded:
            asks.append(Ask(kind="drop_addons", ask=f"Remove bundled add-ons worth {inr(r.addOnsIncluded)} from the group price", amount=r.addOnsIncluded))
        if others and r.trueOnRoad >= min(others):
            target = r.trueOnRoad - (min(others) - BEAT_BY)
            asks.append(Ask(kind="beat_leader", ask=f"Beat the current best group price by {inr(BEAT_BY)}", amount=int(round(target, -2))))
        else:
            asks.append(Ask(kind="sweeten", ask="Hold the lead with a little more for committed buyers", amount=int(round(ex * 0.005, -3))))
        if (r.monthsOld or 0) >= 6:
            asks.append(Ask(kind="old_stock", ask=f"Extra discount for {r.monthsOld}-month-old stock", amount=int(round(ex * 0.01, -3))))
        if not r.meetsDeadline:
            asks.append(Ask(kind="deadline", ask=f"Deliver by the group's deadline, {pool_deadline}"))

        budget = room
        granted_discount = 0
        for a in asks:
            if a.kind == "drop_addons":
                a.granted, a.granted_amount = True, a.amount  # bundled add-ons never count in Toli's price; dealers drop them
            elif a.kind == "deadline":
                a.granted = int(hashlib.sha256((o.dealerName + "d").encode()).hexdigest()[:2], 16) % 3 != 0
            elif a.amount:
                give = min(a.amount, budget)
                budget -= give
                a.granted, a.granted_amount = give >= a.amount, give
                granted_discount += give
        delivery = pool_deadline if any(a.kind == "deadline" and a.granted for a in asks) else o.deliveryBy
        current[o.id] = r.trueOnRoad - granted_discount
        out.append((r, asks, granted_discount, delivery))
    return out


def _revised(o: Offer, extra_discount: int, delivery: str) -> Offer:
    lines = [l for l in o.lines if l.category not in ADDON_CATEGORIES]
    if extra_discount:
        lines.append(QuoteLine(label="Extra group discount (Toli call)", category="discount", amount=-float(extra_discount)))
    return o.model_copy(update={"lines": lines, "deliveryBy": delivery, "round": o.round + 1, "note": f"Revised after Toli's call, valid {VALID_HOURS}h"})


# ---- Call scripts -------------------------------------------------------------------------------
# Code writes every line of each call, in order, with the numbers it decided. Gemini only makes the lines sound
# natural (and translates them); a rewrite is used only if it keeps the same number of lines and every ₹ figure.

_ASK_LINE = {
    "drop_addons": "First, please remove the bundled add-ons worth {amount} from the group price. Buyers can choose accessories later.",
    "beat_leader": "Another dealer is lower right now. To lead, you'd need {amount} more off per car.",
    "sweeten": "You're leading. Can you add {amount} per car for committed buyers to keep the lead?",
    "old_stock": "Your stock is {months} months old. We'd like an extra {amount} per car for that.",
    "deadline": "The group needs delivery by {deadline}. Can you commit to that date?",
}


def _template(c: DealerCall, car: str, committed: int, deadline: str, months: int | None) -> list[Turn]:
    t = [
        Turn(speaker="toli", text=f"Hello, this is Toli, the buying agent for {committed} committed buyers of the {car}. Each has placed a refundable ₹10,000 block."),
        Turn(speaker="dealer", text=f"Yes, we've seen the group. Our offer is {inr(c.before)} per car on-road."),
    ]
    for a in c.asks:
        t.append(Turn(speaker="toli", text=_ASK_LINE[a.kind].format(amount=inr(a.amount), months=months or 0, deadline=deadline)))
        if a.kind == "deadline":
            reply = "Okay, we can commit to that date." if a.granted else "That date is difficult. We have to keep our date."
        elif a.kind == "drop_addons":
            reply = "Fine, we'll take the add-ons out of the group price."
        elif a.granted:
            reply = f"For a group this size, okay. {inr(a.granted_amount)} off."
        elif a.granted_amount:
            reply = f"I can't do that much. {inr(a.granted_amount)} is the most I can give, and that's final."
        else:
            reply = "Sorry, we can't move further on price."
        t.append(Turn(speaker="dealer", text=reply))
    t.append(Turn(speaker="toli", text=f"Thank you. Please put {inr(c.after)} per car in writing on the Dealer Desk, valid for {VALID_HOURS} hours. The buyers will decide."))
    return t


class _Rewrite(BaseModel):
    dealer_index: int
    lines: list[str] = Field(description="Same number of lines, same order, same speakers")


class _Rewrites(BaseModel):
    calls: list[_Rewrite]


async def _naturalise(scripts: list[list[Turn]], language: str) -> tuple[list[list[Turn]], str]:
    if gemini.mock_mode():
        raise gemini.MockMode()
    from .voice import LANGUAGES

    lang = LANGUAGES.get(language, "English")
    system = (
        "You polish phone-call transcripts between Toli (an AI buying agent for a group of car buyers in India) and a dealer's "
        f"sales manager. Rewrite EACH line so it sounds natural and spoken, in {lang}"
        + (" (everyday spoken style; English car terms like on-road, add-ons and delivery may stay in English)" if language != "en" else "")
        + ". Keep exactly the same number of lines, the same order and the same meaning. Copy every ₹ amount, date, dealer name and car "
        "name exactly as written. Do not add or remove offers, numbers or promises."
    )
    nl = "\n"
    payload = (nl * 2).join(
        f"Call {i}:{nl}" + nl.join(f"{j + 1}. [{t.speaker}] {t.text}" for j, t in enumerate(turns)) for i, turns in enumerate(scripts)
    )
    res = await gemini.generate_structured(_Rewrites, payload, purpose="negotiation_script", system=system, fast=True)
    out = [list(s) for s in scripts]
    used = False
    for r in res.calls:
        if 0 <= r.dealer_index < len(scripts) and len(r.lines) == len(scripts[r.dealer_index]):
            src = scripts[r.dealer_index]
            cand = [Turn(speaker=src[k].speaker, text=re.sub(r"^\s*\d+\.\s*(\[(toli|dealer)\]\s*)?", "", r.lines[k]).strip()) for k in range(len(src))]
            if all(_same_rupees(a.text, b.text) for a, b in zip(src, cand)):
                out[r.dealer_index] = cand
                used = True
    return out, "gemini" if used else "template"


_RUPEES = re.compile(r"₹\s?([\d,]+)")


def _same_rupees(original: str, rewritten: str) -> bool:
    """Guard: a rewritten line must carry exactly the same ₹ figures as the line code wrote."""
    norm = lambda s: sorted(x.replace(",", "") for x in _RUPEES.findall(s))  # noqa: E731
    return norm(original) == norm(rewritten)

# ---- Entry point --------------------------------------------------------------------------------


def latest(pool_id: str) -> Optional[Negotiation]:
    runs = [Negotiation(**n) for n in store.list_negotiations(pool_id)]
    return max(runs, key=lambda n: n.createdAt) if runs else None


async def negotiate(pool_id: str, language: str = "en", scripts: bool = True) -> Negotiation:
    """One negotiation round per Toli. A second request returns the same result (no endless squeezing)."""
    done = latest(pool_id)
    if done:
        return done
    pool, members = store.pool_with_members(pool_id)
    if not pool:
        raise KeyError(pool_id)
    ranked = rank_offers(store.list_offers(pool_id), pool, members)
    if not ranked:
        raise ValueError("No dealer offers yet for this Toli")
    plan = plan_and_simulate(ranked, pool.deliveryBy)

    revised: list[Offer] = []
    calls: list[DealerCall] = []
    for r, asks, extra, delivery in plan:
        new = _revised(r.offer, extra, delivery)
        revised.append(new)
        after = r.trueOnRoad - extra
        improved = after < r.trueOnRoad or any(a.kind in ("drop_addons", "deadline") and a.granted for a in asks)
        refused_some = any(not a.granted for a in asks)
        calls.append(DealerCall(
            dealer=r.offer.dealerName, offerId=r.offer.id, before=r.trueOnRoad, after=after, saving=r.trueOnRoad - after, asks=asks,
            deliveryBefore=r.offer.deliveryBy, deliveryAfter=delivery,
            outcome="improved" if improved and not refused_some else ("final" if improved or extra else "no_change"),
        ))
    for o in revised:
        store.replace_offer(o)
    after_rank = rank_offers(store.list_offers(pool_id), pool, members)

    car = f"{pool.brand} {pool.model}"
    car_info = find_car(pool.brand, pool.model)
    if car_info:
        car = f"{car_info.brand} {car_info.model} {car_info.variant}"
    months = {r.offer.id: r.monthsOld for r in ranked}
    base = [_template(c, car, pool.committed, pool.deliveryBy, months.get(c.offerId)) for c in calls]
    source = "template"
    if scripts:
        try:
            base, source = await _naturalise(base, language)
        except Exception as e:  # noqa: BLE001 - wording is cosmetic; numbers never depend on it
            log.info("negotiation scripts kept as written: %s", type(e).__name__)
    for c, turns in zip(calls, base):
        c.transcript = turns
        c.seconds = 24 + 9 * len(c.transcript) + int(hashlib.sha256(c.dealer.encode()).hexdigest()[:2], 16) % 40

    now = datetime.now(timezone.utc)
    valid = datetime.fromtimestamp(now.timestamp() + VALID_HOURS * 3600, timezone.utc)
    n = Negotiation(
        id=f"neg_{int(now.timestamp())}", poolId=pool_id, car=car, city=pool.city, language=language, calls=calls,
        bestBefore=ranked[0].trueOnRoad, bestAfter=after_rank[0].trueOnRoad,
        leaderBefore=ranked[0].offer.dealerName, leaderAfter=after_rank[0].offer.dealerName,
        groupSaving=(ranked[0].trueOnRoad - after_rank[0].trueOnRoad) * pool.committed, committed=pool.committed,
        validUntil=valid.isoformat(timespec="minutes"), createdAt=now.isoformat(timespec="seconds"), scriptSource=source,
    )
    store.add_negotiation(n.model_dump())
    return n
