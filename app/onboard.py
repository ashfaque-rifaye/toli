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
    prompt = f"Profile so far: {known}\n\nConversation:\n{convo}\n\nReply as Toli with your next line, and the fields heard in the buyer's LAST message."
    try:
        out = await gemini.generate_structured(TurnOut, prompt, purpose="onboard", system=SYSTEM, fast=True)
        if out.heard.role:
            out.heard.role = norm_role(out.heard.role)
        return out
    except gemini.MockMode:
        return _scripted(body)
