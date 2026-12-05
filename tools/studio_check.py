"""Confirms the free AI Studio key works (one tiny call per model). Prints no secrets."""

import asyncio
import time

from app import config, gemini


async def main() -> None:
    c = gemini.studio_client()
    if c is None:
        print("No GEMINI_API_KEY in toli/.env")
        return
    for model in [config.MODEL_REASONING, config.MODEL_FAST]:
        t0 = time.perf_counter()
        try:
            r = await c.aio.models.generate_content(model=model, contents="Reply with the single word: ok")
            u = r.usage_metadata
            print(f"studio model={model} reply={(r.text or '').strip()!r} tokens={u.total_token_count if u else '?'} ms={int((time.perf_counter()-t0)*1000)}")
        except Exception as e:  # noqa: BLE001
            print(f"studio model={model} FAILED {type(e).__name__}: {str(e)[:160]}")


asyncio.run(main())
