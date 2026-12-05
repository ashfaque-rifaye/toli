"""Quote X-Ray: Gemini reads a dealer quotation; code decides what each line means for the buyer."""

from __future__ import annotations

from typing import Literal, Optional

from google.genai import types
from pydantic import BaseModel

from . import gemini
from .models import LineCategory, QuoteExtraction, QuoteLine

Verdict = Literal["required", "compare", "optional", "question", "refundable", "discount"]

RULES: dict[str, dict[str, str]] = {
    "ex_showroom": {"verdict": "required", "why": "The car's price. Check it matches the brand's official ex-showroom price for your city."},
    "road_tax_rto": {"verdict": "required", "why": "State road tax, set by the RTO. It should match the state formula, not a dealer estimate."},
    "registration": {"verdict": "required", "why": "Registration and number-plate fees are mandatory."},
    "insurance": {
        "verdict": "compare",
        "why": "Insurance is mandatory, but you don't have to buy the dealer's policy. Own-damage cover can be bought elsewhere.",
        "say": "Please send me the insurance quote separately. I'll compare it and may bring my own policy.",
    },
    "tcs": {"verdict": "refundable", "why": "Tax collected at source can be claimed back when you file your income tax return. It's not a dealer charge."},
    "fastag": {"verdict": "required", "why": "FASTag is required, and it's a small amount."},
    "accessories": {
        "verdict": "optional",
        "why": "Accessory packs are optional and are often priced above market rates.",
        "say": "Please remove the accessory pack. I'll choose accessories separately.",
    },
    "extended_warranty": {
        "verdict": "optional",
        "why": "Extended warranty is optional. Decide on it separately from the car deal.",
        "say": "Please quote the car without the extended warranty.",
    },
    "handling_logistics": {
        "verdict": "question",
        "why": "'Handling' or 'logistics' charges are widely contested. Ask what they cover and ask for them to be removed.",
        "say": "What exactly is this handling charge for? Please remove it from the on-road price.",
    },
    "coating_treatment": {
        "verdict": "optional",
        "why": "Coatings and treatments (Teflon, ceramic, anti-rust) are optional add-ons.",
        "say": "Please remove the coating. I don't need it.",
    },
    "rsa_amc": {
        "verdict": "optional",
        "why": "Roadside assistance and maintenance packs are optional.",
        "say": "Please quote without the RSA or maintenance pack.",
    },
    "discount": {"verdict": "discount", "why": "A discount or offer already applied."},
    "other_fee": {
        "verdict": "question",
        "why": "This fee isn't a standard item. Ask for a written breakdown.",
        "say": "Can you explain this charge in writing? Otherwise please remove it.",
    },
}


class XrayLine(QuoteLine):
    verdict: Verdict
    why: str
    say: Optional[str] = None


class XrayReport(BaseModel):
    source: Literal["gemini", "sample"]
    extraction: QuoteExtraction
    lines: list[XrayLine]
    sumOfLines: int
    quotedTotal: Optional[float]
    arithmeticMismatch: Optional[int]
    avoidable: int
    toQuestion: int
    refundable: int
    requiredTotal: int
    headline: str


def inr(n: float) -> str:
    """Indian digit grouping: 2087400 -> ₹20,87,400."""
    neg, n = n < 0, abs(int(round(n)))
    s = str(n)
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        s = ",".join(groups) + "," + tail
    return ("-" if neg else "") + "₹" + s


def analyse(extraction: QuoteExtraction, source: Literal["gemini", "sample"]) -> XrayReport:
    """Pure, deterministic analysis of an extracted quote."""
    lines = [XrayLine(**l.model_dump(), **RULES[l.category]) for l in extraction.lines]

    def total(verdicts: set[str]) -> int:
        return round(sum(l.amount for l in lines if l.verdict in verdicts))

    sum_of_lines = round(sum(l.amount for l in lines))
    avoidable = total({"optional"})
    to_question = total({"question"})
    mismatch = None
    if extraction.quotedTotal is not None and abs(extraction.quotedTotal - sum_of_lines) >= 1:
        mismatch = round(extraction.quotedTotal - sum_of_lines)
    headline = (
        f"{inr(avoidable + to_question)} of this quote is optional or questionable."
        if avoidable + to_question > 0
        else "No optional add-ons found. Compare the insurance and check the ex-showroom price."
    )
    return XrayReport(
        source=source,
        extraction=extraction,
        lines=lines,
        sumOfLines=sum_of_lines,
        quotedTotal=extraction.quotedTotal,
        arithmeticMismatch=mismatch,
        avoidable=avoidable,
        toQuestion=to_question,
        refundable=total({"refundable"}),
        requiredTotal=total({"required", "compare", "discount"}),
        headline=headline,
    )


SYSTEM = """You read Indian car dealer quotations (on-road price sheets, proforma invoices, WhatsApp photos).
Extract EVERY priced line exactly as printed. Put each line in exactly one category:
ex_showroom, road_tax_rto, registration, insurance, tcs, fastag, accessories, extended_warranty,
handling_logistics, coating_treatment, rsa_amc, discount, other_fee.
Amounts are rupees as plain numbers ("1.2 L" = 120000). Discounts, offers and exchange bonuses are negative.
Do not invent lines or totals. If something is unreadable, leave it out and set readability accordingly.
Never judge whether a charge is fair; only extract and categorise."""


async def xray_quote(data: bytes, mime_type: str) -> XrayReport:
    if gemini.mock_mode():
        return analyse(SAMPLE_QUOTE, "sample")
    extraction = await gemini.generate_structured(
        QuoteExtraction,
        [types.Part.from_bytes(data=data, mime_type=mime_type), "Extract this quotation."],
        purpose="quote_xray",
        system=SYSTEM,
    )
    return analyse(extraction, "gemini")


# Illustrative sample (not a real dealer's quote). Its printed total is ₹500 off its own lines on purpose.
SAMPLE_QUOTE = QuoteExtraction(
    dealerName="Sample Motors (illustrative)",
    city="Pune",
    brand="Hyundai",
    model="Creta",
    variant="SX(O) 1.5 Petrol IVT",
    fuel="petrol",
    transmission="automatic",
    quotedTotal=2087400,
    readability="clear",
    lines=[
        QuoteLine(label="Ex-Showroom Price", category="ex_showroom", amount=1745000),
        QuoteLine(label="Road Tax (RTO)", category="road_tax_rto", amount=227000),
        QuoteLine(label="Registration + HSRP", category="registration", amount=4500),
        QuoteLine(label="Insurance (1yr OD + 3yr TP)", category="insurance", amount=68900),
        QuoteLine(label="TCS @1%", category="tcs", amount=17450),
        QuoteLine(label="FASTag", category="fastag", amount=600),
        QuoteLine(label="Accessories Kit (Premium)", category="accessories", amount=24500),
        QuoteLine(label="Extended Warranty 2yrs", category="extended_warranty", amount=14900),
        QuoteLine(label="Handling & Logistics", category="handling_logistics", amount=9500),
        QuoteLine(label="Teflon Coating", category="coating_treatment", amount=8500),
        QuoteLine(label="Corporate Discount", category="discount", amount=-15000),
        QuoteLine(label="Exchange Bonus", category="discount", amount=-18950),
    ],
)
