"""Toli Desk reference data: goods, sellers, buyers and buying policies.

FICTIONAL AND INDICATIVE. Every person, business and phone number here is invented for the demo.
Prices are indicative Chennai wholesale levels (late 2026) and are labelled so in the API and UI.

Pricing model (all deterministic, the AI never sets a number):
* Each good has a list price per unit and volume tiers: the discount a *big* buyer gets at that volume
  (the "benchmark"). Toli always asks for the benchmark price for the pooled volume.
* Each seller has a hidden floor: benchmark discount + `slack`. Slack > 0 means the seller can go a bit
  below the benchmark, slack < 0 means they can't reach it and will counter.
* A seller's opening quote gives away only `opening_share` of the tier discount.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class Good:
    key: str
    name: str
    name_ta: str
    unit: str
    list_price: float
    tiers: tuple[tuple[float, float], ...]  # (min pooled qty, big-buyer discount)
    round_to: float  # ₹ rounding for quotes
    category: str
    art: str


GOODS: dict[str, Good] = {g.key: g for g in [
    Good("onion", "Onion (big, red)", "வெங்காயம்", "kg", 34.0, ((0, 0.0), (500, 0.05), (2000, 0.10), (5000, 0.137)), 0.01, "produce", "goods-onion.jpg"),
    Good("tomato", "Tomato (hybrid)", "தக்காளி", "kg", 28.0, ((0, 0.0), (500, 0.05), (2000, 0.09), (4000, 0.12)), 0.01, "produce", "goods-tomato.jpg"),
    Good("oil", "Sunflower oil, 15 L tin", "சூரியகாந்தி எண்ணெய்", "tin", 2350.0, ((0, 0.0), (20, 0.04), (60, 0.07), (150, 0.09)), 1, "staples", "goods-oil.jpg"),
    Good("rice", "Ponni rice, 26 kg bag", "பொன்னி அரிசி", "bag", 1450.0, ((0, 0.0), (20, 0.04), (80, 0.07), (200, 0.10)), 1, "staples", "goods-rice.jpg"),
    Good("purifier", "RO water purifier (7 L)", "RO நீர் சுத்திகரிப்பான்", "unit", 14999.0, ((0, 0.0), (5, 0.05), (15, 0.10), (30, 0.134)), 10, "appliance", "goods-purifier.jpg"),
    Good("suv", "Hyundai Creta SX(O) petrol automatic", "ஹ்யூண்டாய் க்ரெட்டா", "car", 1745000.0, ((0, 0.0), (3, 0.02), (6, 0.035), (10, 0.052)), 100, "vehicle", "cars/creta.jpg"),
]}


@dataclass(frozen=True)
class Seller:
    id: str
    name: str
    person: str
    area: str
    goods: tuple[str, ...]
    capacity: dict[str, float]  # max units per week, per good
    languages: tuple[str, ...]
    rating: float
    phone_only: bool  # no app, no API: reachable only by a phone call
    slack: float  # hidden: floor = benchmark discount + slack
    opening_share: float  # share of the tier discount given in the opening quote
    terms: str = "upi_reserve"  # payment terms the seller insists on
    km: float = 5.0
    art: str = ""
    kind: str = "Wholesale trader"  # who Toli is actually talking to: trader, commission agent, dealer's sales agent, broker


SELLERS: list[Seller] = [
    Seller("murugan", "Murugan Onion Traders", "Murugan", "Koyambedu", ("onion", "tomato"), {"onion": 9000, "tomato": 5000},
           ("ta",), 4.6, True, 0.012, 0.30, km=6.2, art="seller-murugan.jpg", kind="Commission agent, Koyambedu mandi"),
    Seller("selvi", "Selvi Vegetable Mandi", "Selvi", "Koyambedu", ("onion", "tomato"), {"onion": 7000, "tomato": 6000},
           ("ta", "en"), 4.4, True, -0.022, 0.40, km=6.4, art="seller-selvi.jpg", kind="Wholesale trader"),
    Seller("royal", "Royal Agro Suppliers", "Ravi", "Madhavaram", ("onion", "rice"), {"onion": 12000, "rice": 400},
           ("ta", "hi", "en"), 4.1, False, 0.03, 0.35, terms="cash_advance_50", km=11.0, art="seller-royal.jpg", kind="Distributor"),
    Seller("lakshmi", "Lakshmi Oil & Rice Depot", "Lakshmi", "Parrys", ("oil", "rice"), {"oil": 300, "rice": 500},
           ("ta",), 4.5, True, 0.005, 0.35, km=9.5, kind="Wholesale trader"),
    Seller("aqua", "AquaHome Appliances", "Prakash", "T. Nagar", ("purifier",), {"purifier": 60}, ("ta", "en"), 4.3, False, 0.004, 0.25, km=4.0, art="seller-appliance.jpg", kind="Brand dealer"),
    Seller("puremax", "PureMax Water Systems", "Kannan", "Velachery", ("purifier",), {"purifier": 40}, ("ta",), 4.5, True, -0.015, 0.30, km=7.5, kind="Sales agent"),
    Seller("speedauto", "Speed Auto Motors", "Arjun", "OMR, Thoraipakkam", ("suv",), {"suv": 20}, ("hi", "en", "ta"), 4.4, False, 0.006, 0.40, km=3.0, art="seller-cardealer.jpg", kind="Hyundai dealer's sales agent"),
    Seller("citydrive", "CityDrive Cars", "Farhan", "Guindy", ("suv",), {"suv": 15}, ("hi", "en"), 4.2, False, -0.01, 0.30, km=8.0, kind="Car broker"),
]
SELLER_BY_ID = {s.id: s for s in SELLERS}


@dataclass(frozen=True)
class Policy:
    """A buyer's own rules. Code enforces them; the agent can only ask a person to override."""

    max_unit_price: dict[str, float] = field(default_factory=dict)  # per good
    approve_above: float = 100000.0  # pooled order value needing a person's yes
    allowed_terms: tuple[str, ...] = ("upi_reserve",)


@dataclass(frozen=True)
class Buyer:
    id: str
    name: str
    person: str
    kind: str  # kitchen | office | society | kirana
    area: str
    language: str
    stock: dict[str, float]  # units in hand
    weekly_use: dict[str, float]
    policy: Policy
    verified_trades: int = 0
    art: str = ""


BUYERS: list[Buyer] = [
    Buyer("annapoorna", "Annapoorna Mess", "Senthil", "kitchen", "Anna Nagar", "ta", {"onion": 40, "tomato": 30, "oil": 2, "rice": 6},
          {"onion": 220, "tomato": 150, "oil": 4, "rice": 12}, Policy({"onion": 31.0, "tomato": 26.0, "oil": 2250, "rice": 1400}, 100000.0),
          verified_trades=14, art="buyer-kitchen.jpg"),
    Buyer("techpark", "Olympia Tech Park car pool", "Priya", "office", "Guindy", "hi", {}, {}, Policy({"suv": 1700000.0}, 1000000.0), verified_trades=0, art="buyer-office.jpg"),
    Buyer("greenmeadows", "Green Meadows Residents' Association", "Raghavan", "society", "Velachery", "ta", {}, {},
          Policy({"purifier": 13500.0}, 200000.0), verified_trades=3, art="buyer-society.jpg"),
]
BUYER_BY_ID = {b.id: b for b in BUYERS}

# Pools already open before the demo starts: (pool id, good, area, members, pooled qty, needed by).
# The demo buyer's order then joins one of them.
OPEN_POOLS = [
    ("pool-onion-chennai-w49", "onion", "Chennai West", 37, 5357.0, "2026-12-03"),
    ("pool-tomato-chennai-w49", "tomato", "Chennai West", 21, 2280.0, "2026-12-03"),
    ("pool-purifier-velachery", "purifier", "Velachery", 29, 29.0, "2026-12-15"),
    ("pool-suv-guindy", "suv", "Guindy", 11, 11.0, "2027-01-15"),
]

# Cars are not in a godown: the dealer's sales agent or broker updates what the showroom can hand over, and when.
# (seller id, showroom, colour, units, ready from). Sellers change it from the seller app (update_availability).
AVAILABILITY = [
    ("speedauto", "Speed Auto Motors, OMR Thoraipakkam", "Atlas White", 4, "2026-12-18"),
    ("speedauto", "Speed Auto Motors, OMR Thoraipakkam", "Abyss Black", 3, "2027-01-06"),
    ("speedauto", "Speed Auto Motors, OMR Thoraipakkam", "Titan Grey", 5, "2027-01-20"),
    ("citydrive", "CityDrive Cars, Guindy", "Atlas White", 2, "2026-12-22"),
    ("citydrive", "CityDrive Cars, Guindy", "Fiery Red", 4, "2027-01-12"),
]

# Who else is in each seeded pool (fictional, shown anonymised: business type and area, never a name or number).
POOL_MEMBERS = {
    "onion": [("Biryani centre", "Triplicane", 420), ("Tiffin house", "Kilpauk", 260), ("Residents' society", "Anna Nagar West", 180),
              ("Kirana shop", "Shenoy Nagar", 150), ("College canteen", "Aminjikarai", 600), ("Wedding caterer", "Purasaiwakkam", 900),
              ("Mess", "Arumbakkam", 240), ("Hotel kitchen", "Vadapalani", 520)],
    "tomato": [("Tiffin house", "Kilpauk", 140), ("Mess", "Arumbakkam", 120), ("Kirana shop", "Shenoy Nagar", 90), ("Caterer", "Egmore", 400)],
    "purifier": [("Flat owner", "Block A", 1), ("Flat owner", "Block B", 1), ("Flat owner", "Block C", 2), ("Clubhouse", "Velachery", 2)],
    "suv": [("Employee, IT firm", "Guindy", 1), ("Employee, bank", "Guindy", 1), ("Employee, IT firm", "Ekkatuthangal", 1),
            ("Doctor", "Saidapet", 1), ("Employee, IT firm", "Guindy", 1)],
    "oil": [("Mess", "Arumbakkam", 6), ("Kirana shop", "Shenoy Nagar", 10)],
    "rice": [("Mess", "Arumbakkam", 10), ("Hostel", "Kilpauk", 25)],
}
