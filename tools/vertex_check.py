"""Confirms Gemini on Vertex AI works for this project with TWO tiny labelled calls. Prints no secrets.

Run:  .venv/Scripts/python -m tools.vertex_check
"""

import asyncio
import time

from google.genai import types

from app import config, gemini


async def main() -> None:
    for name, c, model in [("primary", gemini.client(), config.MODEL_REASONING), ("fast", gemini.fast_client(), config.MODEL_FAST)]:
        t0 = time.perf_counter()
        resp = await c.aio.models.generate_content(
            model=model,
            contents="Reply with the single word: ok",
            config=types.GenerateContentConfig(labels=gemini.labels("setup_check"), max_output_tokens=50),
        )
        u = resp.usage_metadata
        print(f"{name:7s} project={config.PROJECT} location={c._api_client.location} model={model} "
              f"reply={(resp.text or '').strip()!r} tokens={u.total_token_count if u else '?'} ms={int((time.perf_counter()-t0)*1000)}")


asyncio.run(main())
