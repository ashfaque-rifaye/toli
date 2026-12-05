"""Demo data. Names and dealers are fictional; prices are illustrative."""

from __future__ import annotations

from .models import Offer, QuoteLine, Want

CRETA = dict(brand="Hyundai", model="Creta", fuel="petrol", transmission="automatic", city="Pune")
NEXON = dict(brand="Tata", model="Nexon", fuel="electric", transmission="automatic", city="Pune")
CRETA_POOL = "pune|hyundai|creta|petrol|automatic"


def _want(i: int, name: str, base: dict, ceiling: float | None, committed: bool, delivery_by: str) -> Want:
    return Want(
        **base,
        id=f"seed_want_{i}",
        buyerName=name,
        colours=[],
        deliveryBy=delivery_by,
        ceilingOnRoad=ceiling,
        needsFinance=i % 2 == 0,
        hasTradeIn=i % 3 == 0,
        language=["hi", "en", "mr", "ta"][i % 4],
        committed=committed,
        createdAt="2026-11-10T09:00:00+00:00",
    )


def wants() -> list[Want]:
    return [
        _want(1, "Aarav", CRETA, 2050000, True, "2027-01-31"),
        _want(2, "Priya", CRETA, 2000000, True, "2027-01-15"),
        _want(3, "Rohan", CRETA, 1980000, True, "2027-01-31"),
        _want(4, "Sneha", CRETA, None, True, "2027-01-31"),
        _want(5, "Vikram", CRETA, 2100000, True, "2027-02-15"),
        _want(6, "Ananya", CRETA, 1950000, True, "2027-01-31"),
        _want(7, "Kabir", CRETA, 2020000, False, "2027-01-31"),
        _want(8, "Meera", CRETA, None, False, "2027-02-28"),
        _want(9, "Ishaan", NEXON, 1800000, True, "2027-01-31"),
        _want(10, "Diya", NEXON, None, False, "2027-02-28"),
    ]


def _lines(ex_showroom: float, insurance: float, discount: float, extras: list[QuoteLine] | None = None) -> list[QuoteLine]:
    return [
        QuoteLine(label="Ex-Showroom Price", category="ex_showroom", amount=ex_showroom),
        QuoteLine(label="Road Tax (RTO)", category="road_tax_rto", amount=round(ex_showroom * 0.13)),
        QuoteLine(label="Registration + HSRP", category="registration", amount=4500),
        QuoteLine(label="Insurance (1yr OD + 3yr TP)", category="insurance", amount=insurance),
        QuoteLine(label="FASTag", category="fastag", amount=600),
        QuoteLine(label="Group discount (Toli)", category="discount", amount=-discount),
        *(extras or []),
    ]


def offers() -> list[Offer]:
    return [
        Offer(
            id="seed_offer_a",
            poolId=CRETA_POOL,
            dealerName="Deccan Hyundai (fictional)",
            dealerRating=4.3,
            variant="SX(O) 1.5 Petrol IVT",
            lines=_lines(1745000, 61200, 42000, [QuoteLine(label="Accessories Kit", category="accessories", amount=18000)]),
            deliveryBy="2027-01-10",
            unitsAvailable=8,
            manufacturingMonth="2026-10",
            submittedAt="2026-11-10T11:00:00+00:00",
        ),
        Offer(
            id="seed_offer_b",
            poolId=CRETA_POOL,
            dealerName="Sahyadri Motors (fictional)",
            dealerRating=4.0,
            variant="SX(O) 1.5 Petrol IVT",
            lines=_lines(1745000, 58900, 61000),
            deliveryBy="2026-12-20",
            unitsAvailable=6,
            manufacturingMonth="2026-03",
            submittedAt="2026-11-10T12:30:00+00:00",
        ),
        Offer(
            id="seed_offer_c",
            poolId=CRETA_POOL,
            dealerName="Koregaon Auto (fictional)",
            dealerRating=4.6,
            variant="SX(O) 1.5 Petrol IVT",
            lines=_lines(1745000, 60500, 55000, [QuoteLine(label="Handling charges", category="handling_logistics", amount=7500)]),
            deliveryBy="2027-01-05",
            unitsAvailable=10,
            manufacturingMonth="2026-11",
            submittedAt="2026-11-10T14:10:00+00:00",
        ),
    ]


# ---- More Tolis across India (generated from the catalogue; fictional people and dealers) --------

import random as _random

from .catalog import BY_KEY as _CARS
from .fairprice import fair_lines as _fair_lines

_NAMES = ["Aditi", "Arjun", "Bhavna", "Chetan", "Deepa", "Farhan", "Gauri", "Harsh", "Isha", "Jatin", "Kavya", "Lakshmi", "Manav",
          "Nandini", "Omkar", "Pooja", "Rahul", "Sana", "Tanvi", "Uday", "Varun", "Yamini", "Zoya", "Neel", "Ritika", "Siddharth"]
_LANGS = {"Bengaluru": ["kn", "en", "hi", "ta"], "Mumbai": ["mr", "hi", "en", "gu"], "Delhi": ["hi", "en", "pa", "ur"],
          "Hyderabad": ["te", "ur", "en", "hi"], "Chennai": ["ta", "en", "te"], "Ahmedabad": ["gu", "hi", "en"], "Kochi": ["ml", "en", "ta"]}
# city, car key, members, committed, deadline, dealers [(name, rating, discount, extras, delivery, stock month, units)]
_MORE = [
    ("Bengaluru", "nexon-ev", 9, 7, "2027-01-20", [("Indiranagar Tata EV (fictional)", 4.5, 58000, 0, "2027-01-08", "2026-10", 9),
                                                    ("Whitefield Motors (fictional)", 4.1, 71000, 14500, "2026-12-28", "2026-09", 6)]),
    ("Mumbai", "grand-vitara", 7, 5, "2027-02-10", [("Andheri Nexa (fictional)", 4.4, 64000, 0, "2027-01-25", "2026-11", 7),
                                                     ("Thane Auto Hub (fictional)", 3.9, 82000, 21000, "2027-01-30", "2026-04", 5)]),
    ("Delhi", "xuv3xo", 10, 6, "2027-01-31", [("Karol Bagh Mahindra (fictional)", 4.2, 45000, 0, "2027-01-15", "2026-10", 10),
                                              ("Dwarka Wheels (fictional)", 4.0, 52000, 9800, "2027-01-22", "2026-08", 6),
                                              ("Saket Motors (fictional)", 4.6, 39000, 0, "2027-01-05", "2026-11", 8)]),
    ("Hyderabad", "seltos", 6, 4, "2027-02-15", [("Banjara Kia (fictional)", 4.3, 41000, 0, "2027-02-01", "2026-11", 6)]),
    ("Chennai", "punch-ev", 4, 3, "2027-02-28", []),
    ("Ahmedabad", "brezza", 8, 5, "2027-01-25", [("SG Highway Arena (fictional)", 4.2, 36000, 7600, "2027-01-12", "2026-10", 8),
                                                  ("Navrangpura Motors (fictional)", 4.5, 33000, 0, "2027-01-18", "2026-11", 5)]),
    ("Kochi", "windsor-ev", 3, 2, "2027-03-15", []),
]


def _more() -> tuple[list[Want], list[Offer]]:
    rnd = _random.Random(7)
    wants: list[Want] = []
    offers: list[Offer] = []
    n = 100
    for city, key, members, committed, deadline, dealers in _MORE:
        car = _CARS[key]
        base = sum(l.amount for l in _fair_lines(car, city) if l.category != "tcs")
        pool_id = "|".join([city.lower(), car.brand.lower().replace(" ", "-"), car.model.lower().replace(" ", "-"), car.fuel, car.transmission])
        for i in range(members):
            n += 1
            wants.append(Want(
                brand=car.brand, model=car.model, fuel=car.fuel, transmission=car.transmission, city=city,
                id=f"seed_want_{n}", buyerName=rnd.choice(_NAMES), colours=[], deliveryBy=deadline if i == 0 else "2027-03-31",
                ceilingOnRoad=round(base * rnd.uniform(0.96, 1.04), -3) if i % 3 else None,
                needsFinance=rnd.random() < 0.6, hasTradeIn=rnd.random() < 0.3, language=rnd.choice(_LANGS[city]),
                committed=i < committed, createdAt="2026-11-10T09:00:00+00:00",
            ))
        for j, (dealer, rating, discount, extra, delivery, stock, units) in enumerate(dealers):
            lines = [l for l in _fair_lines(car, city) if l.category != "tcs"]
            lines.append(QuoteLine(label="Group discount (Toli)", category="discount", amount=-discount))
            if extra:
                lines.append(QuoteLine(label="Accessories Kit", category="accessories", amount=extra))
            offers.append(Offer(
                id=f"seed_offer_{key}_{j}", poolId=pool_id, dealerName=dealer, dealerRating=rating, variant=car.variant,
                lines=lines, deliveryBy=delivery, unitsAvailable=units, manufacturingMonth=stock,
                submittedAt=f"2026-11-1{j}T10:00:00+00:00",
            ))
    return wants, offers


_base_wants, _base_offers = wants, offers


def wants() -> list[Want]:  # type: ignore[no-redef]
    return _base_wants() + _more()[0]


def offers() -> list[Offer]:  # type: ignore[no-redef]
    return _base_offers() + _more()[1]
