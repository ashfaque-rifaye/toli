"""Vision Proof from a photo: Gemini reads what the camera shows; code decides pass or fail.

Gemini only describes (grade, visible defects, VIN and odometer text). The quantity comes from the
weighbridge or the person's count, never from guessing sacks in a photo.
"""

from __future__ import annotations

from typing import Literal, Optional

from google.genai import types
from pydantic import BaseModel, Field

from .. import gemini


class ProofReading(BaseModel):
    what: str = Field(description="One short sentence: what the photo shows")
    grade: Literal["A", "B", "unclear"] = Field(description="Produce: A = firm, clean, no sprouting/rot/mould; B = visible defects. Use 'unclear' for non-produce or if you can't tell.")
    defects: list[str] = Field(description="Visible problems, e.g. sprouting, rot, mould, dents, leaks, scratches, torn seal. Empty if none.")
    vin: Optional[str] = Field(default=None, description="Vehicle VIN exactly as printed, if a VIN plate is visible")
    odometer_km: Optional[float] = Field(default=None, description="Odometer reading in km, if an instrument cluster is visible")
    matches_order: bool = Field(description="Does the photo plausibly show the ordered item?")


SYSTEM = ("You are Toli's delivery inspector. Describe only what is visible in the photo. Never guess numbers you can't read. "
          "Be strict about produce quality: any sprouting, soft or rotten patches, or mould means grade B.")


async def read_photo(image: bytes, mime: str, good_name: str) -> tuple[ProofReading, str]:
    try:
        reading = await gemini.generate_structured(
            ProofReading,
            [types.Part.from_bytes(data=image, mime_type=mime), f"The order was: {good_name}. Inspect this delivery photo."],
            purpose="desk_proof",
            system=SYSTEM,
        )
        return reading, "gemini"
    except gemini.MockMode:
        return ProofReading(what=f"Sample reading: {good_name}, looks fresh and clean.", grade="A", defects=[], matches_order=True), "sample"
