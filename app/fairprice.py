"""Fair-price estimate by city: what a car SHOULD cost on-road, and what a typical padded dealer quote
looks like, with no upload needed. Deterministic and free (no model calls). Indicative only."""

from __future__ import annotations

from pydantic import BaseModel

from .catalog import BY_KEY, CITIES, TYPICAL_ADDONS, Car, road_tax_rate
from .models import QuoteExtraction, QuoteLine
from .xray import XrayReport, analyse


def fair_lines(car: Car, city: str) -> list[QuoteLine]:
    ex = car.ex_showroom
    state = CITIES[city]
    tax = round(ex * road_tax_rate(state, car.fuel, ex))
    ins_rate = 0.028 if car.fuel == "electric" else 0.032
    insurance = round(ex * ins_rate + 10640)  # 1-yr own damage + 3-yr third party (indicative)
    lines = [
        QuoteLine(label="Ex-Showroom Price", category="ex_showroom", amount=ex),
        QuoteLine(label=f"Road Tax ({state} RTO)", category="road_tax_rto", amount=tax),
        QuoteLine(label="Registration + HSRP", category="registration", amount=4500),
        QuoteLine(label="Insurance (1yr OD + 3yr TP)", category="insurance", amount=insurance),
        QuoteLine(label="FASTag", category="fastag", amount=600),
    ]
    if ex > 10_00_000:
        lines.insert(4, QuoteLine(label="TCS @1%", category="tcs", amount=round(ex * 0.01)))
    return lines


class FairPrice(BaseModel):
    car: dict
    city: str
    state: str
    roadTaxRate: float
    fairOnRoad: int  # required lines only (TCS excluded: refundable)
    typicalQuote: int  # what dealers commonly quote with add-ons
    report: XrayReport  # X-ray of the typical padded quote, so the UI shows the same receipt
    indicative: bool = True
    note: str = "Indicative estimate from Toli reference data. Verify the ex-showroom price on the brand site and road tax on the Vahan/RTO portal."


def estimate(car_key: str, city: str) -> FairPrice:
    car = BY_KEY[car_key]
    if city not in CITIES:
        raise KeyError(city)
    lines = fair_lines(car, city)
    padded = lines + [QuoteLine(label=label, category=cat, amount=round(car.ex_showroom * pct, -2)) for label, cat, pct in TYPICAL_ADDONS]
    extraction = QuoteExtraction(
        dealerName=f"Typical {city} dealer quote (estimated)",
        city=city, brand=car.brand, model=car.model, variant=car.variant, fuel=car.fuel, transmission=car.transmission,
        quotedTotal=round(sum(l.amount for l in padded)), lines=padded, readability="clear",
    )
    report = analyse(extraction, "sample")
    return FairPrice(
        car={"key": car.key, "brand": car.brand, "model": car.model, "variant": car.variant, "fuel": car.fuel, "segment": car.segment},
        city=city,
        state=CITIES[city],
        roadTaxRate=road_tax_rate(CITIES[city], car.fuel, car.ex_showroom),
        fairOnRoad=report.requiredTotal,
        typicalQuote=round(extraction.quotedTotal or 0),
        report=report,
    )
