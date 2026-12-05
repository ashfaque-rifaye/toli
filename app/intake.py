"""Want intake: any Indian language or Hinglish -> structured WantDraft."""

from __future__ import annotations

import re
from datetime import date, timedelta

from . import gemini
from .models import WantDraft


def _system() -> str:
    return f"""You turn an Indian car buyer's message (any Indian language or Hinglish) into a structured want.
- brand and model as commonly written in India (e.g. "Hyundai", "Creta"; "Maruti Suzuki", "Brezza"; "Tata", "Nexon").
  model is the BASE model name only: "Nexon EV" -> model "Nexon" with fuel "electric"; "Creta N Line" -> "Creta" (variant in variantHint).
- Prices: "17 lakh" = 1700000, "17L" = 1700000. ceilingOnRoad only if the buyer states a max on-road or budget.
- deliveryBy: ISO date. A month means the last day of that month's next occurrence. Unknown means 60 days from today.
- fuel/transmission: "any" if not stated. colours: what they accept, [] if not stated.
- language: ISO code of the language they used ("hi" for Hinglish).
Today is {date.today().isoformat()}."""


async def parse_want(text: str) -> tuple[WantDraft, str]:
    if gemini.mock_mode():
        return sample_parse(text), "sample"
    draft = await gemini.generate_structured(WantDraft, text, purpose="want_intake", system=_system(), fast=True)
    return draft, "gemini"


CITIES = ["pune", "mumbai", "bengaluru", "bangalore", "delhi", "hyderabad", "chennai", "kolkata", "ahmedabad", "jaipur", "kochi"]


def sample_parse(text: str) -> WantDraft:
    """Keyword parse used only in mock mode, so the UI works with no model calls."""
    t = text.lower()
    lakh = re.search(r"(\d+(?:\.\d+)?)\s*(?:lakh|lac|l\b)", t)
    city = next((c for c in CITIES if c in t), "pune")
    nexon = "nexon" in t
    return WantDraft(
        brand="Tata" if nexon else "Hyundai",
        model="Nexon" if nexon else "Creta",
        fuel="diesel" if "diesel" in t else "electric" if ("ev" in t.split() or "electric" in t) else "petrol",
        transmission="automatic" if re.search(r"auto|ivt|dct|amt", t) else "manual" if "manual" in t else "any",
        colours=[c for c in ["white", "grey", "black", "red", "blue"] if c in t],
        city="Bengaluru" if city == "bangalore" else city.capitalize(),
        deliveryBy=(date.today() + timedelta(days=60)).isoformat(),
        ceilingOnRoad=round(float(lakh.group(1)) * 100000) if lakh else None,
        needsFinance=bool(re.search(r"loan|emi|finance", t)),
        hasTradeIn=bool(re.search(r"exchange|trade", t)),
        language="hi" if re.search(r"[ऀ-ॿ]|chahiye|mujhe|tak\b", t) else "en",
    )
