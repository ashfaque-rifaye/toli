"""Data shapes shared by the API, the agents and the store."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

LineCategory = Literal[
    "ex_showroom",
    "road_tax_rto",
    "registration",
    "insurance",
    "tcs",
    "fastag",
    "accessories",
    "extended_warranty",
    "handling_logistics",
    "coating_treatment",
    "rsa_amc",
    "discount",
    "other_fee",
]
Fuel = Literal["petrol", "diesel", "cng", "electric", "hybrid", "any"]
Transmission = Literal["manual", "automatic", "any"]


class QuoteLine(BaseModel):
    label: str = Field(description="Line text exactly as printed on the quote")
    category: LineCategory
    amount: float = Field(description="Rupees. Discounts are negative numbers.")


class QuoteExtraction(BaseModel):
    dealerName: Optional[str] = None
    city: Optional[str] = None
    brand: Optional[str] = None
    model: Optional[str] = None
    variant: Optional[str] = None
    fuel: Optional[str] = None
    transmission: Optional[str] = None
    quotedTotal: Optional[float] = Field(default=None, description="The on-road total printed on the quote, in rupees")
    lines: list[QuoteLine]
    readability: Literal["clear", "partly_unclear", "unreadable"]


class WantDraft(BaseModel):
    """A buyer's need, parsed from free text or voice. The ceiling is PRIVATE."""

    brand: str
    model: str
    variantHint: Optional[str] = None
    fuel: Fuel
    transmission: Transmission
    colours: list[str]
    city: str
    deliveryBy: str = Field(description="ISO date YYYY-MM-DD")
    ceilingOnRoad: Optional[float] = Field(default=None, description="Max on-road price in rupees, if stated")
    needsFinance: bool
    hasTradeIn: bool
    language: str = Field(description="ISO code of the language the buyer used, e.g. hi, en, mr, ta")


class Want(WantDraft):
    id: str
    buyerName: str
    createdAt: str
    committed: bool = Field(description="True once the refundable UPI block is placed (simulated in dev)")


class OfferInput(BaseModel):
    poolId: str
    dealerName: str
    dealerRating: Optional[float] = Field(default=None, ge=0, le=5)
    variant: str
    lines: list[QuoteLine]
    deliveryBy: str
    unitsAvailable: int = Field(gt=0)
    manufacturingMonth: Optional[str] = Field(default=None, description="YYYY-MM of the stock offered")


class Offer(OfferInput):
    id: str
    submittedAt: str
    round: int = 1  # 2+ after a Toli negotiation call
    note: Optional[str] = None
