"""Toli reference data: popular cars, cities, and state road-tax rules.

INDICATIVE ONLY. Ex-showroom prices and tax slabs are approximations for estimates and demos; real
quotes vary by variant, colour, date and state policy. Verify on the brand site and the Vahan/RTO
portal. Every estimate built from this data is labelled "indicative" in the API and UI.
"""

from __future__ import annotations

from dataclasses import dataclass

CITIES: dict[str, str] = {
    "Pune": "MH", "Mumbai": "MH", "Bengaluru": "KA", "Delhi": "DL", "Hyderabad": "TS", "Chennai": "TN",
    "Kolkata": "WB", "Ahmedabad": "GJ", "Jaipur": "RJ", "Kochi": "KL",
}

# (upper bound of ex-showroom in ₹, rate). Petrol/hybrid/CNG use "ice"; diesel adds a surcharge; EV has its own.
_SLABS = {
    "MH": {"ice": [(10e5, .11), (20e5, .12), (9e9, .13)], "diesel_add": .02, "ev": 0.0},
    "KA": {"ice": [(5e5, .13), (10e5, .14), (20e5, .17), (9e9, .18)], "diesel_add": 0.0, "ev": 0.0},
    "DL": {"ice": [(6e5, .04), (10e5, .07), (9e9, .10)], "diesel_add": .025, "ev": 0.0},
    "TS": {"ice": [(5e5, .13), (10e5, .14), (20e5, .17), (9e9, .18)], "diesel_add": 0.0, "ev": 0.0},
    "TN": {"ice": [(10e5, .12), (9e9, .15)], "diesel_add": 0.0, "ev": 0.0},
    "WB": {"ice": [(10e5, .08), (9e9, .10)], "diesel_add": 0.0, "ev": 0.0},
    "GJ": {"ice": [(9e9, .06)], "diesel_add": 0.0, "ev": 0.0},
    "RJ": {"ice": [(10e5, .10), (9e9, .12)], "diesel_add": .01, "ev": 0.0},
    "KL": {"ice": [(5e5, .09), (10e5, .11), (15e5, .13), (20e5, .16), (9e9, .21)], "diesel_add": 0.0, "ev": .05},
}


def road_tax_rate(state: str, fuel: str, ex_showroom: float) -> float:
    rules = _SLABS[state]
    if fuel == "electric":
        return rules["ev"]
    rate = next(r for cap, r in rules["ice"] if ex_showroom <= cap)
    return rate + (rules["diesel_add"] if fuel == "diesel" else 0.0)


@dataclass(frozen=True)
class Car:
    key: str
    brand: str
    model: str
    variant: str
    fuel: str
    transmission: str
    segment: str
    ex_showroom: int
    art: str  # legacy tag; visuals are code-drawn (no images)


CARS: list[Car] = [
    Car("creta", "Hyundai", "Creta", "SX(O) 1.5 Petrol IVT", "petrol", "automatic", "Mid SUV", 1745000, "glass"),
    Car("nexon-ev", "Tata", "Nexon", "EV Empowered+ 45", "electric", "automatic", "Compact EV SUV", 1699000, "hud"),
    Car("seltos", "Kia", "Seltos", "HTX 1.5 Petrol IVT", "petrol", "automatic", "Mid SUV", 1720000, "bento"),
    Car("grand-vitara", "Maruti Suzuki", "Grand Vitara", "Alpha+ Strong Hybrid", "hybrid", "automatic", "Hybrid SUV", 1999000, "bento"),
    Car("xuv3xo", "Mahindra", "XUV 3XO", "AX7 L Turbo AT", "petrol", "automatic", "Compact SUV", 1556000, "glass"),
    Car("brezza", "Maruti Suzuki", "Brezza", "ZXi+ AT", "petrol", "automatic", "Compact SUV", 1398000, "bento"),
    Car("punch-ev", "Tata", "Punch", "EV Empowered+ LR", "electric", "automatic", "Micro EV SUV", 1329000, "hud"),
    Car("thar-roxx", "Mahindra", "Thar Roxx", "AX7L Diesel AT 4x4", "diesel", "automatic", "Lifestyle SUV", 2249000, "hud"),
    Car("windsor-ev", "MG", "Windsor", "EV Essence", "electric", "automatic", "EV Crossover", 1399000, "glass"),
    Car("city", "Honda", "City", "VX CVT", "petrol", "automatic", "Sedan", 1520000, "glass"),
    Car("swift", "Maruti Suzuki", "Swift", "ZXi+ AMT", "petrol", "automatic", "Hatchback", 904000, "bento"),
    Car("innova-hycross", "Toyota", "Innova Hycross", "ZX(O) Hybrid", "hybrid", "automatic", "MPV", 3098000, "bento"),
]
BY_KEY = {c.key: c for c in CARS}


def find_car(brand: str, model: str) -> Car | None:
    b, m = brand.lower(), model.lower()
    return next((c for c in CARS if c.model.lower() == m and (c.brand.lower() in b or b in c.brand.lower())), None) or next(
        (c for c in CARS if c.model.lower() == m), None
    )


# Typical dealer add-ons seen in X-rayed quotes (Toli's own observations; illustrative for the demo).
TYPICAL_ADDONS = [
    ("Accessories Kit", "accessories", 0.014),
    ("Extended Warranty", "extended_warranty", 0.0085),
    ("Handling & Logistics", "handling_logistics", 0.0055),
    ("Coating / Protection Pack", "coating_treatment", 0.005),
]
