"""Pooling and offer ranking. Pure, deterministic code: the AI may explain it, never change it."""

from __future__ import annotations

from datetime import date
from typing import Optional

from pydantic import BaseModel

from .models import Offer, QuoteExtraction, Want
from .xray import analyse


def pool_key(city: str, brand: str, model: str, fuel: str, transmission: str) -> str:
    n = lambda s: "-".join(s.strip().lower().split())  # noqa: E731
    return "|".join([n(city), n(brand), n(model), fuel, transmission])


def want_key(w: Want) -> str:
    return pool_key(w.city, w.brand, w.model, w.fuel, w.transmission)


class DealerView(BaseModel):
    """What a dealer may see. Deliberately has no field that could carry a buyer's ceiling."""

    id: str
    city: str
    brand: str
    model: str
    fuel: str
    transmission: str
    members: int
    committed: int
    deliveryBy: str


class Pool(DealerView):
    ready: bool
    minMembers: int
    languages: list[str]
    art: str = "suv"  # body shape for the code-drawn holographic car: suv | sedan | hatch
    segment: str = ""
    variant: str = ""
    savingEstimate: int = 0  # typical dealer padding avoided per car in this city (indicative)


_BODY = {"Sedan": "sedan", "Hatchback": "hatch"}


def _decorate(p: "Pool") -> "Pool":
    from .catalog import CITIES, find_car  # local import keeps module load order simple
    from .fairprice import estimate

    car = find_car(p.brand, p.model)
    if not car:
        return p
    p.art = _BODY.get(car.segment, "suv")
    p.segment, p.variant = car.segment, car.variant
    if p.city in CITIES:
        f = estimate(car.key, p.city)
        p.savingEstimate = f.typicalQuote - f.fairOnRoad - f.report.refundable
    return p


def build_pools(wants: list[Want], min_members: int) -> list[Pool]:
    groups: dict[str, list[Want]] = {}
    for w in wants:
        groups.setdefault(want_key(w), []).append(w)
    pools = []
    for key, ws in groups.items():
        committed = sum(1 for w in ws if w.committed)
        pools.append(
            Pool(
                id=key,
                city=ws[0].city,
                brand=ws[0].brand,
                model=ws[0].model,
                fuel=ws[0].fuel,
                transmission=ws[0].transmission,
                members=len(ws),
                committed=committed,
                deliveryBy=min(w.deliveryBy for w in ws),
                ready=committed >= min_members,
                minMembers=min_members,
                languages=sorted({w.language for w in ws}),
            )
        )
    pools = [_decorate(p) for p in pools]
    return sorted(pools, key=lambda p: -p.committed)


def dealer_view(p: Pool) -> DealerView:
    return DealerView(**p.model_dump(include=set(DealerView.model_fields)))


class RankedOffer(BaseModel):
    offer: Offer
    trueOnRoad: int  # required lines + discounts: what a buyer must pay per car
    addOnsIncluded: int
    meetsDeadline: bool
    monthsOld: Optional[int]
    eligibleMembers: int
    savingVsFirstQuote: Optional[int] = None
    rank: int = 0


def months_between(ym: str, ref: date) -> int:
    y, m = (int(x) for x in ym.split("-")[:2])
    return (ref.year - y) * 12 + (ref.month - m)


def rank_offers(offers: list[Offer], pool: Pool, members: list[Want], today: Optional[date] = None) -> list[RankedOffer]:
    """Order: meets deadline -> lowest true on-road -> fresher stock -> dealer rating -> earliest submission."""
    today = today or date.today()
    scored = []
    for o in offers:
        r = analyse(
            QuoteExtraction(brand=pool.brand, model=pool.model, variant=o.variant, lines=o.lines, readability="clear"),
            "gemini",
        )
        true_on_road = r.requiredTotal
        fits = [m for m in members if m.committed and (m.ceilingOnRoad is None or m.ceilingOnRoad >= true_on_road)]
        scored.append(
            RankedOffer(
                offer=o,
                trueOnRoad=true_on_road,
                addOnsIncluded=r.avoidable + r.toQuestion,
                meetsDeadline=o.deliveryBy <= pool.deliveryBy,
                monthsOld=months_between(o.manufacturingMonth, today) if o.manufacturingMonth else None,
                eligibleMembers=min(o.unitsAvailable, len(fits)),
            )
        )
    scored.sort(
        key=lambda s: (
            not s.meetsDeadline,
            s.trueOnRoad,
            s.monthsOld if s.monthsOld is not None else 99,
            -(s.offer.dealerRating or 0),
            s.offer.submittedAt,
        )
    )
    for i, s in enumerate(scored):
        s.rank = i + 1
    return scored
