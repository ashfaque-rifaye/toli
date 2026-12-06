"""Voice-first buyer onboarding: Toli chats with the new buyer and fills their profile as they talk.

Each turn sends the conversation so far and the profile collected so far. Gemini replies with one short,
friendly line (one question at a time, in the buyer's own language mix) and the fields it heard, which the
app merges into the profile card on screen. GSTIN and other paperwork are never asked by voice; they are
typed on the review screen. In mock mode (tests, no key) a scripted interviewer asks the same questions.
"""

from __future__ import annotations

import re

from pydantic import BaseModel, Field

from . import gemini

ROLES = ["Restaurant or mess", "Kirana shop", "Housing society", "Wholesaler"]


class Cap(BaseModel):
    item: str
    price: float = Field(description="Highest price the buyer will pay, in rupees per unit")
    unit: str = Field(description="kg, litre, tin, bag, unit, dozen…")


class Heard(BaseModel):
    """Fields heard in this turn. Leave a field empty when the buyer did not say it."""
    name: str = ""
    role: str = Field("", description=f"One of {ROLES}, or the buyer's own words (e.g. 'Hostel or PG', 'Caterer')")
    business: str = Field("", description="Business, shop or society name")
    area: str = Field("", description="Locality and city, e.g. 'Anna Nagar, Chennai'")
    looking: str = Field("", description="What they want from Toli, in one short sentence")
    buys: list[str] = Field(default_factory=list, description="Items they buy often, short names")
    volume: str = Field("", description="How much and how often, e.g. '150 kg onion a week'")
    caps: list[Cap] = Field(default_factory=list)
    approve_above: float = Field(0, description="Orders above this rupee value need their yes; 0 if not said")
    langs: list[str] = Field(default_factory=list, description="Languages they speak in, e.g. Tamil, English, Hindi")


class TurnOut(BaseModel):
    reply: str = Field(description="Toli's next line: warm, casual, at most two short sentences, one question")
    heard: Heard
    done: bool = Field(description="True once name, role, business, area, at least one item and the price limits are known")


class Msg(BaseModel):
    role: str  # "toli" | "user"
    text: str


class TurnIn(BaseModel):
    messages: list[Msg] = Field(default_factory=list, max_length=60)
    profile: dict = Field(default_factory=dict)
    lang: str = "en-IN"


SYSTEM = """You are Toli, a friendly AI buying assistant in Chennai, meeting a new buyer for the first time by voice.
Have a relaxed, casual chat (like a helpful shopkeeper friend) and learn, one question at a time, in this order:
1. their name; 2. who they buy for (a restaurant or mess, a kirana shop, a housing society, a wholesaler, or something else);
3. the business or society name and its area; 4. what they buy most, and roughly how much and how often;
5. the most they would pay for their top one or two items (per kg / litre / tin / bag); 6. above what order value they
want you to ask them first. Their language is detected from how they talk.
Rules: say you are an AI in your very first line only. Reply in the buyer's own mix (Tamil, Tanglish, English, Hindi…),
in at most two short sentences, ending with one question. React to what they said (a short warm acknowledgement,
a useful fact such as a typical price) before asking the next thing. Never ask for GSTIN, bank details, PAN or
passwords. Never invent facts about them. Use the profile so far: do not ask again for what is already known.
When everything above is known, set done=true and reply with a one-line summary asking them to check it on screen."""


_ROLE_WORDS = {"Restaurant or mess": ("mess", "restaurant", "hotel", "canteen", "kitchen", "tiffin", "eatery"), "Kirana shop": ("kirana", "shop", "store", "provision"),
               "Housing society": ("society", "flats", "apartment", "association", "residents"), "Wholesaler": ("wholesale", "mandi", "trader")}


def norm_role(t: str) -> str:
    """Map what was said to one of the app's roles, or keep the buyer's own words."""
    low = t.lower()
    return next((r for r, ws in _ROLE_WORDS.items() if any(w in low for w in ws)), t.strip()[:40])


def _missing(p: dict) -> str | None:
    if not p.get("name"):
        return "name"
    if not p.get("role"):
        return "role"
    if not p.get("business"):
        return "business"
    if not p.get("area"):
        return "area"
    if not p.get("buys"):
        return "buys"
    if not p.get("caps"):
        return "caps"
    if not p.get("approveAbove"):
        return "approve"
    return None


_ASK = {
    "name": "Vanakkam! I am Toli, an AI that buys together for you. What should I call you?",
    "role": "Nice to meet you, {name}! Who do you buy for: a restaurant or mess, a kirana shop, a housing society, or something else?",
    "business": "Lovely. What is the name of your place?",
    "area": "And which area is it in?",
    "buys": "What do you buy most, and roughly how much in a week?",
    "caps": "Good. What is the most you would pay for {item}, per kilo?",
    "approve": "Last one: above what order amount should I ask you before I say yes?",
}


def _scripted(body: TurnIn) -> TurnOut:
    """Model-free interviewer for tests and mock mode: fills the field it just asked about."""
    p = dict(body.profile)
    heard = Heard()
    last_user = next((m.text for m in reversed(body.messages) if m.role == "user"), "").strip()
    asked = _missing(p) if body.messages else None
    if last_user and asked:
        t = last_user
        num = re.search(r"\d[\d,]*(\.\d+)?", t)
        if asked == "name":
            heard.name = re.sub(r"^(i am|i'm|my name is|this is|naan)\s+", "", t, flags=re.I).split(",")[0].strip().title()[:40]
        elif asked == "role":
            heard.role = norm_role(t)
        elif asked == "business":
            heard.business = t[:60]
        elif asked == "area":
            heard.area = t[:60]
        elif asked == "buys":
            heard.buys = [w.strip().title() for w in re.split(r",| and ", re.sub(r"\d[\d,]*\s*(kg|kilo|litre|l)?", "", t)) if w.strip()][:6]
            heard.volume = t[:80]
        elif asked == "caps" and num:
            heard.caps = [Cap(item=(p.get("buys") or ["Item"])[0], price=float(num.group().replace(",", "")), unit="kg")]
        elif asked == "approve" and num:
            heard.approve_above = float(num.group().replace(",", ""))
        merged = {**p, **{k: v for k, v in {"name": heard.name, "role": heard.role, "business": heard.business, "area": heard.area,
                                              "buys": heard.buys, "caps": heard.caps, "approveAbove": heard.approve_above}.items() if v}}
    else:
        merged = p
    nxt = _missing(merged)
    if nxt is None:
        return TurnOut(reply=f"Thank you, {merged.get('name', '')}! Please check your details on screen and tap Looks right.", heard=heard, done=True)
    item = (merged.get("buys") or ["onion"])[0]
    return TurnOut(reply=_ASK[nxt].format(name=merged.get("name", ""), item=str(item).lower()), heard=heard, done=False)


async def turn(body: TurnIn) -> TurnOut:
    if gemini.mock_mode():
        return _scripted(body)
    convo = "\n".join(f"{'Toli' if m.role == 'toli' else 'Buyer'}: {m.text}" for m in body.messages[-30:]) or "(no messages yet: open the conversation)"
    known = {k: v for k, v in body.profile.items() if v not in ("", [], {}, None, 0) and k not in ("gstin",)}
    prompt = f"Profile so far: {known}\n\nConversation:\n{convo}\n\nReply as Toli with your next line, and every field the buyer's LAST message contains, including things said in passing that you did not ask about (a price, a quantity, an area)."
    try:
        out = await gemini.generate_structured(TurnOut, prompt, purpose="onboard", system=SYSTEM, fast=True)
        if out.heard.role:
            out.heard.role = norm_role(out.heard.role)
        return out
    except gemini.MockMode:
        return _scripted(body)


# ================================================================ seller onboarding
# Sellers are not only wholesalers: farmers, brands, distributors, dealers, and people who sell on someone
# else's behalf (brokers, commission agents, sales executives). Toli learns which, and for whom they sell.
SELLER_KINDS = ["Farmer or grower", "Wholesaler or trader", "Manufacturer or brand", "Distributor or stockist", "Dealer or retailer",
                "Broker", "Commission agent", "Sales executive"]
INTERMEDIARIES = {"Broker", "Commission agent", "Sales executive"}


class SellerHeard(BaseModel):
    """Fields heard in this turn. Leave a field empty when the seller did not say it."""
    name: str = ""
    kind: str = Field("", description=f"One of {SELLER_KINDS}, or their own words")
    business: str = Field("", description="Their firm or shop name (for an agent or executive: their own agency, if any)")
    represents: str = Field("", description="For brokers, commission agents and sales executives: whose goods they sell (companies, brands, farmers, mandi traders)")
    area: str = Field("", description="Where they are based: locality and city, or market (e.g. 'Koyambedu, Chennai')")
    reach: str = Field("", description="Where they can deliver or serve, e.g. 'all of Chennai', 'within 15 km'")
    sells: list[str] = Field(default_factory=list, description="What they sell, short names (items or categories)")
    capacity: str = Field("", description="How much they can supply and how often, e.g. '2 tonnes onion a day'")
    min_order: str = Field("", description="Smallest order they take, e.g. '50 kg', '10 units'")
    prices: list[Cap] = Field(default_factory=list, description="Their usual selling price for main items, if said")
    commission: str = Field("", description="For agents and brokers: how they are paid, e.g. '2% from the seller'")
    delivery: str = Field("", description="Own vehicle, buyer pickup, or needs transport")
    langs: list[str] = Field(default_factory=list)


class SellerTurnOut(BaseModel):
    reply: str = Field(description="Toli's next line: warm, casual, at most two short sentences, one question")
    heard: SellerHeard
    done: bool = Field(description="True once name, kind, area, what they sell and capacity are known (and, for an intermediary, whom they represent)")


SELLER_SYSTEM = """You are Toli, a friendly AI that brings pooled bulk orders from restaurants, kirana shops and housing
societies in Chennai to sellers. You are meeting a new seller for the first time by voice. Have a relaxed, casual chat
(like a trader friend at the market) and learn, one question at a time, in this order:
1. their name; 2. how they sell: farmer or grower, wholesaler or trader, manufacturer or brand, distributor or stockist,
dealer or retailer, broker, commission agent, sales executive, or something else;
3. if they are a broker, commission agent or sales executive: whose goods they sell (which companies, brands, farmers
or traders) and how they are paid (commission); otherwise their firm or shop name;
4. where they are based (area or market) and where they can deliver; 5. what they sell;
6. how much they can supply and how often, and the smallest order they take; 7. their usual price for the main item
(optional: if they would rather not say, move on); 8. whether they deliver with their own vehicle.
Rules: say you are an AI in your very first line only. Reply in the seller's own mix (Tamil, Tanglish, English, Hindi…),
in at most two short sentences, ending with one question. React to what they said first (a warm word, or a useful fact
such as how many buyers in their area pool that item). Never ask for GSTIN, FSSAI, bank details, UPI, PAN or passwords:
those are typed on the next screen. Never invent facts about them. Use the profile so far: do not ask again for what is
already known. When name, kind, area, what they sell and capacity are known (and whom they represent, for an
intermediary), set done=true and reply with a one-line summary asking them to check it on screen."""

_KIND_WORDS = {
    "Commission agent": ("commission",), "Sales executive": ("sales exec", "executive", "sales rep", "representative", "salesman"),
    "Broker": ("broker", "dalal", "middleman"), "Farmer or grower": ("farm", "grow", "vivasayi", "kisan", "orchard"),
    "Manufacturer or brand": ("manufactur", "factory", "brand", "produce my own", "mill"),
    "Distributor or stockist": ("distribut", "stockist", "super stockist", "c&f", "cnf"),
    "Dealer or retailer": ("dealer", "dealership", "showroom", "retail"),
    "Wholesaler or trader": ("wholesale", "trader", "mandi", "commission mandi", "koyambedu", "godown", "trade"),
}


def norm_kind(t: str) -> str:
    low = t.lower()
    return next((k for k, ws in _KIND_WORDS.items() if any(w in low for w in ws)), t.strip()[:40])


def _seller_missing(p: dict) -> str | None:
    for k in ("name", "kind"):
        if not p.get(k):
            return k
    if p.get("kind") in INTERMEDIARIES and not p.get("represents"):
        return "represents"
    if p.get("kind") not in INTERMEDIARIES and not p.get("business"):
        return "business"
    for k in ("area", "sells", "capacity"):
        if not p.get(k):
            return k
    return None


_SELL_ASK = {
    "name": "Vanakkam! I am Toli, an AI that brings pooled bulk orders to sellers. What should I call you?",
    "kind": "Nice to meet you, {name}! How do you sell: are you a farmer, a wholesaler, a brand, a distributor, a dealer, or a broker, commission agent or sales executive?",
    "represents": "Got it. Whose goods do you sell: which companies, brands or farmers, and how is your commission paid?",
    "business": "Lovely. What is the name of your firm or shop?",
    "area": "Where are you based, and which areas can you deliver to?",
    "sells": "What do you sell?",
    "capacity": "How much of {item} can you supply in a week, and what is the smallest order you take?",
}


def _seller_scripted(messages: list[Msg], profile: dict) -> SellerTurnOut:
    p = dict(profile)
    heard = SellerHeard()
    last = next((m.text for m in reversed(messages) if m.role == "user"), "").strip()
    asked = _seller_missing(p) if messages else None
    if last and asked:
        if asked == "name":
            heard.name = re.sub(r"^(i am|i'm|my name is|this is|naan)\s+", "", last, flags=re.I).split(",")[0].strip().title()[:40]
        elif asked == "kind":
            heard.kind = norm_kind(last)
        elif asked == "represents":
            heard.represents = last[:120]
        elif asked == "business":
            heard.business = last[:60]
        elif asked == "area":
            heard.area = last[:60]
        elif asked == "sells":
            heard.sells = [w.strip().title() for w in re.split(r",| and ", last) if w.strip()][:8]
        elif asked == "capacity":
            heard.capacity = last[:80]
        got = {"name": heard.name, "kind": heard.kind, "represents": heard.represents, "business": heard.business,
               "area": heard.area, "sells": heard.sells, "capacity": heard.capacity}
        p = {**p, **{k: v for k, v in got.items() if v}}
    nxt = _seller_missing(p)
    if nxt is None:
        return SellerTurnOut(reply=f"Thank you, {p.get('name', '')}! Please check your details on screen and tap Looks right.", heard=heard, done=True)
    item = (p.get("sells") or ["your main item"])[0]
    return SellerTurnOut(reply=_SELL_ASK[nxt].format(name=p.get("name", ""), item=str(item).lower()), heard=heard, done=False)


_PRICE = re.compile(r"([a-z][a-z ]{1,30}?)\s*(?:₹|rs\.?|rupees)?\s*(\d+(?:\.\d+)?)\s*(?:rs\.?|rupees|₹)?\s*(?:a|per|/|oru)\s*(kg|kilo|litre|liter|tin|bag|unit|dozen)", re.I)
_UNIT = {"kilo": "kg", "liter": "litre"}


def prices_in(text: str) -> list[Cap]:
    """Backstop for prices said in passing ('big onion 26 a kilo') when the model leaves them out."""
    out = []
    for item, num, unit in _PRICE.findall(text):
        item = re.sub(r"^(and|also|my|the|for|is|it|our)\s+", "", item.strip(), flags=re.I).strip()
        if item:
            out.append(Cap(item=item, price=float(num), unit=_UNIT.get(unit.lower(), unit.lower())))
    return out


async def seller_turn(body: TurnIn) -> SellerTurnOut:
    if gemini.mock_mode():
        return _seller_scripted(body.messages, body.profile)
    convo = "\n".join(f"{'Toli' if m.role == 'toli' else 'Seller'}: {m.text}" for m in body.messages[-30:]) or "(no messages yet: open the conversation)"
    known = {k: v for k, v in body.profile.items() if v not in ("", [], {}, None, 0) and k not in ("gstin", "fssai", "upi")}
    prompt = f"Profile so far: {known}\n\nConversation:\n{convo}\n\nReply as Toli with your next line, and every field the seller's LAST message contains, including things said in passing that you did not ask about (a price such as 'big onion 26 a kilo' goes in prices, a vehicle in delivery, a place in reach)."
    try:
        out = await gemini.generate_structured(SellerTurnOut, prompt, purpose="onboard_seller", system=SELLER_SYSTEM, fast=True)
        if out.heard.kind:
            out.heard.kind = norm_kind(out.heard.kind)
        last = next((m.text for m in reversed(body.messages) if m.role == "user"), "")
        if not out.heard.prices and last:
            out.heard.prices = prices_in(last)
        return out
    except gemini.MockMode:
        return _seller_scripted(body.messages, body.profile)
