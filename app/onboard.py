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
    buys: list[str] = Field(default_factory=list, description="The ONE item they want to buy (at most one entry), only once they have clearly said or confirmed it")
    volume: str = Field("", description="How much and how often, e.g. '150 kg onion a week'")
    deliver_to: str = Field("", description="Exact drop point for deliveries: address or landmark, and which gate or entrance")
    deliver_when: str = Field("", description="Days and time the goods must arrive, e.g. 'daily before 6 am', 'Mon and Thu, 2-4 pm'")
    caps: list[Cap] = Field(default_factory=list)
    priorities: list[str] = Field(default_factory=list, description="What matters most when Toli picks a seller, most important first: "
                                  "'Lowest price', 'Quality and grade', 'On-time delivery', 'Trusted seller', 'Pay after delivery'")
    approve_above: float = Field(0, description="Orders above this rupee value need their yes; 0 if not said")
    langs: list[str] = Field(default_factory=list, description="Languages they speak in, e.g. Tamil, English, Hindi")


class TurnOut(BaseModel):
    reply: str = Field(description="Toli's next line: warm, casual, at most two short sentences, one question")
    heard: Heard
    done: bool = Field(description="True once name, role, business, area, items, delivery place and time, price limits, priorities and the ask-me-above amount are known")


class Msg(BaseModel):
    role: str  # "toli" | "user"
    text: str


class TurnIn(BaseModel):
    messages: list[Msg] = Field(default_factory=list, max_length=60)
    profile: dict = Field(default_factory=dict)
    lang: str = "en-IN"


SYSTEM = """You are Toli, a friendly AI buying assistant, meeting a new buyer for the first time by voice.
Have a relaxed, casual chat (like a helpful shopkeeper friend) and learn, one question at a time, in this order:
1. their name; 2. what they want to buy. Never ask who they buy for or whether they are a business: anyone can buy, for themselves or anyone else. Only if they themselves say it is for a business or society, note that and its name;
3. the business or society name and its area; 4. what they buy most, and roughly how much and how often;
5. WHERE exactly goods should be dropped (address or landmark, which gate, who receives) and WHEN they must arrive
(days and time window: a mess needs vegetables before cooking starts, a society may want weekend mornings);
6. the most they would pay for their top one or two items (per kg / litre / tin / bag);
7. what matters most when you pick a seller for them: lowest price, quality and grade, on-time delivery, a trusted seller;
8. above what order value they want you to ask them first. Their language is detected from how they talk.
Rules: say you are an AI in your very first line only, and write that opening line (before they have spoken) in simple English.
After that, always answer in the language of their LAST message, never in a different one. Default to English; switch only when they speak another language. Reply in the buyer's own language or mix,
in at most two short sentences, ending with one question. React to what they said (a short warm acknowledgement,
a useful fact such as a typical price) before asking the next thing. Never ask for GSTIN, bank details, PAN or
passwords. Never invent facts about them. Use the profile so far: do not ask again for what is already known.
Toli pools buyers for anything bought in volume or at a big ticket: groceries and staples, and also cars, two-wheelers,
appliances and building material (Toli groups buyers of the same model and bargains with dealers and showrooms). Never say
you only help with wholesale or groceries. If they ask about a car (for example a Creta), help: ask the model or variant,
city, budget and when they want to buy; for steps 4 to 6 ask about that instead of kilos and kitchen deliveries.
ONE ITEM ONLY: for now a buyer pools exactly one item. If an item is already in the profile and they mention a different one,
do NOT add it and do not put it in heard.buys: ask plainly whether they want to switch from the old item to the new one.
Only when they say yes, put just the new item in heard.buys. Never put two items in heard.buys.
LISTEN, DO NOT GUESS: fill a field only from words the buyer actually said in their last message. Never infer a name, item,
quantity, place or price they did not say. If their message is unclear, off-topic or looks like a mis-hearing, say so
briefly and ask them to repeat; do not continue as if you understood.
When everything above is known, set done=true and reply with a one-line summary asking them to check it on screen."""


_ROLE_WORDS = {"Restaurant or mess": ("mess", "restaurant", "hotel", "canteen", "kitchen", "tiffin", "eatery"), "Kirana shop": ("kirana", "shop", "store", "provision"),
               "Housing society": ("society", "flats", "apartment", "association", "residents"), "Wholesaler": ("wholesale", "mandi", "trader")}


def norm_role(t: str) -> str:
    """Map what was said to one of the app's roles, or keep the buyer's own words."""
    low = t.lower()
    return next((r for r, ws in _ROLE_WORDS.items() if any(w in low for w in ws)), t.strip()[:40])


_PRIORITY_WORDS = {"Lowest price": ("price", "cheap", "rate"), "Quality and grade": ("quality", "grade", "fresh"),
                   "On-time delivery": ("time", "late", "early"), "Trusted seller": ("trust", "reliable", "known")}


def priorities_in(t: str) -> list[str]:
    """Priorities in the order the buyer said them."""
    low = t.lower()
    hits = [(min(low.find(w) for w in ws if w in low), lbl) for lbl, ws in _PRIORITY_WORDS.items() if any(w in low for w in ws)]
    return [lbl for _, lbl in sorted(hits)]


_BIZ_ROLE = re.compile(r"restaurant|mess|kirana|shop|society|office|hotel|caterer|school|hospital|bakery|wholesal|pg|hostel|canteen|kitchen", re.I)
_CAMEL = {"deliver_to": "deliverTo", "deliver_when": "deliverWhen", "approve_above": "approveAbove", "lead_time": "leadTime", "min_order": "minOrder"}
_NEED = {  # what Toli still has to ask, in words the model can turn into one question
    "name": "their name", "role": "who they are buying for (a business, a housing society, or themselves and their family)",
    "business": "the name of their business or society", "area": "their area (locality and city)", "buys": "the one item they want to buy",
    "deliver_to": "exactly where it should be delivered", "deliver_when": "when it must arrive", "caps": "the most they would pay for it",
    "priorities": "what matters most when Toli picks a seller", "approve": "above what order value Toli should check with them first",
    "kind": "how they sell (farmer, wholesaler, brand, distributor, dealer, broker or agent)", "represents": "whose goods they sell",
    "sells": "what they sell", "capacity": "how much they can supply and how often", "leadTime": "how soon they can deliver after an order",
}


def _with_heard(profile: dict, heard: BaseModel) -> dict:
    """The profile as it will be after this turn: what the app already has plus what was just heard."""
    p = dict(profile)
    for k, v in heard.model_dump().items():
        if v in ("", [], {}, None, 0, 0.0):
            continue
        p[_CAMEL.get(k, k)] = v
    return p


async def _not_done_until_complete(out, schema, prompt: str, profile: dict, missing, purpose: str, system: str):
    """Code, not the model, decides when onboarding is finished. If the model says "all set" while something is still
    unknown, Toli keeps going and asks for the first missing thing, in the person's language."""
    gap = missing(_with_heard(profile, out.heard))
    if not gap:
        out.done = True if out.done else out.done
        return out
    if not out.done:
        return out
    need = _NEED.get(gap, gap)
    try:
        again = await gemini.generate_structured(schema, prompt + f"\n\nYou are NOT finished yet: you still need {need}. Do not summarise and do not say "
                                                 "everything is set. Briefly acknowledge their last message, then ask one short question for it, in their language.",
                                                 purpose=purpose, system=system, fast=True)
        out.reply = again.reply
    except Exception:  # noqa: BLE001
        out.reply = f"One more thing before we finish: please tell me {need}."
    out.done = False
    return out


def _missing(p: dict) -> str | None:
    if not p.get("name"):
        return "name"
    # who they buy for is optional: anyone can buy for themselves; only a business also gives its name
    if not p.get("business") and _BIZ_ROLE.search(str(p.get("role", ""))):
        return "business"  # only a business or society has a name to give; a family buying a car does not
    if not p.get("area") and not p.get("deliverTo"):  # a delivery address already tells us the area
        return "area"
    if not p.get("buys"):
        return "buys"
    if not p.get("deliverTo"):
        return "deliver_to"
    if not p.get("deliverWhen"):
        return "deliver_when"
    if not p.get("caps"):
        return "caps"
    if not p.get("priorities"):
        return "priorities"
    if not p.get("approveAbove"):
        return "approve"
    return None


_ASK = {
    "name": "Hello, I am Toli, an AI that helps you buy together with others nearby. What should I call you?",
    "role": "Nice to meet you, {name}! Who do you buy for: a restaurant or mess, a kirana shop, a housing society, or something else?",
    "business": "Lovely. What is the name of your place?",
    "area": "Which area are you in?",
    "buys": "What do you buy most, and roughly how much in a week?",
    "deliver_to": "Where exactly should the goods be dropped? Tell me the address or a landmark, and which gate.",
    "deliver_when": "And what time must it reach you, and on which days?",
    "caps": "Good. What is the most you would pay for {item}, per kilo?",
    "priorities": "When I pick a seller for you, what matters most: lowest price, quality, on-time delivery, or a trusted seller?",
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
            heard.buys = [w.strip().title() for w in re.split(r",| and ", re.sub(r"\d[\d,]*\s*(kg|kilo|litre|l)?", "", t)) if w.strip()][:1]
            heard.volume = t[:80]
        elif asked == "deliver_to":
            heard.deliver_to = t[:160]
        elif asked == "deliver_when":
            heard.deliver_when = t[:80]
        elif asked == "priorities":
            heard.priorities = priorities_in(t) or [t[:40]]
        elif asked == "caps" and num:
            heard.caps = [Cap(item=(p.get("buys") or ["Item"])[0], price=float(num.group().replace(",", "")), unit="kg")]
        elif asked == "approve" and num:
            heard.approve_above = float(num.group().replace(",", ""))
        merged = {**p, **{k: v for k, v in {"name": heard.name, "role": heard.role, "business": heard.business, "area": heard.area,
                                              "buys": heard.buys, "caps": heard.caps, "approveAbove": heard.approve_above,
                                              "deliverTo": heard.deliver_to, "deliverWhen": heard.deliver_when, "priorities": heard.priorities}.items() if v}}
    else:
        merged = p
    nxt = _missing(merged)
    if nxt is None:
        return TurnOut(reply=f"Thank you, {merged.get('name', '')}! Please check your details on screen and tap Looks right.", heard=heard, done=True)
    item = (merged.get("buys") or ["onion"])[0]
    return TurnOut(reply=_ASK[nxt].format(name=merged.get("name", ""), item=str(item).lower()), heard=heard, done=False)


_HI_WORDS = ("hoon", "hai", "mein", "nahi", "chahiye", "aur", "baje", "pehle", "kilo se", "rupaye", "wale", "haan", "kya", "mera", "meri")
_TA_WORDS = ("naan", "enna", "venum", "irukku", "romba", "vanakkam", "illa", "kilo ku", "panren", "seri", "unga", "enga",
             "peru", "evlo", "evvalavu", "enakku", "enaku", "sollu", "vendum", "kadai", "nalla", "kitta", "theriyum", "pannu", "kudunga", "illai", "aama", "-oda", "-la ")


def speaker_lang(text: str) -> str:
    """Which language the person just spoke, so Toli answers in the same one (not the city's default)."""
    if any("ऀ" <= c <= "ॿ" for c in text):
        return "Hindi"
    if any("஀" <= c <= "௿" for c in text):
        return "Tamil"
    low = f" {text.lower()} "
    hi = sum(f" {w} " in low or f" {w}" in low for w in _HI_WORDS)
    ta = sum(f" {w} " in low or f" {w}" in low for w in _TA_WORDS)
    if hi > ta and hi:
        return "Hindi"
    if ta > hi and ta:
        return "Tamil"
    letters = [c for c in text if c.isalpha()]
    if letters and all(c.isascii() for c in letters) and len(text.split()) >= 2:
        return "English"
    return ""


def _lang_rule(messages) -> str:
    last = next((m.text for m in reversed(messages) if m.role != "toli"), "")
    lang = speaker_lang(last)
    if lang == "Hindi":
        return "\nThey are speaking Hindi: reply ONLY in Hinglish (Hindi in Latin letters, English words mixed in). No Tamil words at all."
    if lang == "Tamil":
        return "\nThey are speaking Tamil: reply in Tanglish (Tamil in Latin letters, English words mixed in)."
    if last:
        return "\nReply in the same language they used in their last message."
    return ""


async def turn(body: TurnIn) -> TurnOut:
    if gemini.mock_mode() or not body.messages:
        return _scripted(body)  # the opening line is fixed and in English: the buyer's language isn't known yet
    convo = "\n".join(f"{'Toli' if m.role == 'toli' else 'Buyer'}: {m.text}" for m in body.messages[-30:]) or "(no messages yet: open the conversation)"
    known = {k: v for k, v in body.profile.items() if v not in ("", [], {}, None, 0) and k not in ("gstin",)}
    rule = _lang_rule(body.messages).strip()
    head = f"LANGUAGE (most important): {rule}\n\n" if rule else ""
    tail = f"\n\nRemember: {rule}" if rule else ""
    prompt = head + f"Profile so far: {known}\n\nConversation:\n{convo}\n\nReply as Toli with your next line, and every field the buyer's LAST message contains, including things said in passing that you did not ask about (a price, a quantity, an area)." + tail
    try:
        out = await gemini.generate_structured(TurnOut, prompt, purpose="onboard", system=SYSTEM, fast=True)
        if out.heard.role:
            out.heard.role = norm_role(out.heard.role)
        out.heard.buys = out.heard.buys[:1]  # one item per buyer for now
        return await _not_done_until_complete(out, TurnOut, prompt, body.profile, _missing, "onboard", SYSTEM)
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
    lead_time: str = Field("", description="How soon after an order they can deliver, and at what hours, e.g. 'next morning, 4-7 am'")
    langs: list[str] = Field(default_factory=list)


class SellerTurnOut(BaseModel):
    reply: str = Field(description="Toli's next line: warm, casual, at most two short sentences, one question")
    heard: SellerHeard
    done: bool = Field(description="True once name, kind, area, what they sell, capacity and delivery timing are known (and, for an intermediary, whom they represent)")


SELLER_SYSTEM = """You are Toli, a friendly AI that brings pooled bulk orders from restaurants, kirana shops and housing
societies in Chennai to sellers. You are meeting a new seller for the first time by voice. Have a relaxed, casual chat
(like a trader friend at the market) and learn, one question at a time, in this order:
1. their name; 2. how they sell: farmer or grower, wholesaler or trader, manufacturer or brand, distributor or stockist,
dealer or retailer, broker, commission agent, sales executive, or something else;
3. if they are a broker, commission agent or sales executive: whose goods they sell (which companies, brands, farmers
or traders) and how they are paid (commission); otherwise their firm or shop name;
4. where they are based (area or market) and where they can deliver; 5. what they sell;
6. how much they can supply and how often, and the smallest order they take; 7. their usual price for the main item
(optional: if they would rather not say, move on); 8. whether they deliver with their own vehicle, how soon after an
order they can deliver and at what hours (buyers such as messes need goods before 6 am; that decides which pools fit).
Rules: say you are an AI in your very first line only, and write that opening line (before they have spoken) in simple English.
After that, always answer in the language of their LAST message, never in a different one. Default to English; switch only when they speak another language. Reply in the seller's own language or mix,
in at most two short sentences, ending with one question. React to what they said first (a warm word, or a useful fact
such as how many buyers in their area pool that item). Never ask for GSTIN, FSSAI, bank details, UPI, PAN or passwords:
those are typed on the next screen. Never invent facts about them. Use the profile so far: do not ask again for what is
already known. When name, kind, area, what they sell, capacity and delivery timing are known (and whom they represent, for an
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
    for k in ("area", "sells", "capacity", "leadTime"):
        if not p.get(k):
            return k
    return None


_SELL_ASK = {
    "name": "Hello, I am Toli, an AI that brings you big pooled orders from buyers nearby. What should I call you?",
    "kind": "Nice to meet you, {name}! How do you sell: are you a farmer, a wholesaler, a brand, a distributor, a dealer, or a broker, commission agent or sales executive?",
    "represents": "Got it. Whose goods do you sell: which companies, brands or farmers, and how is your commission paid?",
    "business": "Lovely. What is the name of your firm or shop?",
    "area": "Where are you based, and which areas can you deliver to?",
    "sells": "What do you sell?",
    "capacity": "How much of {item} can you supply in a week, and what is the smallest order you take?",
    "leadTime": "How soon after an order can you deliver, and at what hours?",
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
        elif asked == "leadTime":
            heard.lead_time = last[:80]
        got = {"name": heard.name, "kind": heard.kind, "represents": heard.represents, "business": heard.business,
               "area": heard.area, "sells": heard.sells, "capacity": heard.capacity, "leadTime": heard.lead_time}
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
    if gemini.mock_mode() or not body.messages:  # fixed English opening line
        return _seller_scripted(body.messages, body.profile)
    convo = "\n".join(f"{'Toli' if m.role == 'toli' else 'Seller'}: {m.text}" for m in body.messages[-30:]) or "(no messages yet: open the conversation)"
    known = {k: v for k, v in body.profile.items() if v not in ("", [], {}, None, 0) and k not in ("gstin", "fssai", "upi")}
    rule = _lang_rule(body.messages).strip()
    head = f"LANGUAGE (most important): {rule}\n\n" if rule else ""
    tail = f"\n\nRemember: {rule}" if rule else ""
    prompt = head + f"Profile so far: {known}\n\nConversation:\n{convo}\n\nReply as Toli with your next line, and every field the seller's LAST message contains, including things said in passing that you did not ask about (a price such as 'big onion 26 a kilo' goes in prices, a vehicle in delivery, a place in reach)." + tail
    try:
        out = await gemini.generate_structured(SellerTurnOut, prompt, purpose="onboard_seller", system=SELLER_SYSTEM, fast=True)
        if out.heard.kind:
            out.heard.kind = norm_kind(out.heard.kind)
        last = next((m.text for m in reversed(body.messages) if m.role == "user"), "")
        if not out.heard.prices and last:
            out.heard.prices = prices_in(last)
        return await _not_done_until_complete(out, SellerTurnOut, prompt, body.profile, _seller_missing, "onboard_seller", SELLER_SYSTEM)
    except gemini.MockMode:
        return _seller_scripted(body.messages, body.profile)
