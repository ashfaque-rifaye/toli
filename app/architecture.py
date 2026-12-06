"""Every part of Toli in one place, for the Architecture screen (/architecture) and /api/architecture.

Each component says what it does, where it lives in the code, and how far along it is (live, built, mocked, planned).
A few carry a live check read from the running service (store, bucket, Gemini route, phone line, Cloud Run revision),
so the screen shows what is actually switched on, not only what the slide says. No secrets or numbers leave here.
"""

from __future__ import annotations

import os

from . import config, gemini

# layer id, title, one-line role
LAYERS = [
    ("people", "People and channels", "Who uses Toli, and how they reach it"),
    ("voice", "Voice", "A real phone line and the browser mic, into Gemini Live"),
    ("ai", "Gemini models", "Understanding orders, bargaining, reading delivery photos"),
    ("agents", "Agent team (Google ADK)", "Seven agents with one job each, two of them over A2A"),
    ("trust", "Trust core (plain code)", "Prices, rules, approvals and money are decided by code, never by the model"),
    ("cloud", "Google Cloud", "Where it runs and where data is kept"),
    ("ops", "Operations", "Watching, auditing and recovering"),
]

# id, layer, name, what it does, where in the repo, status, google product?
COMPONENTS = [
    ("buyer_app", "people", "Buyer app", "Speak a need, join a pool, approve, pay on proof. Web app that installs like a phone app.", "web/src/fg/pages", "built", False),
    ("seller_app", "people", "Seller app", "Requests, dispatch with photo, payouts. Tamil first.", "web/src/fg/pages/Seller.tsx", "built", False),
    ("phone_sellers", "people", "Phone-only sellers", "Wholesalers with no app are reached on an ordinary phone call.", "app/phone.py", "built", False),
    ("website", "people", "Website", "Home, how it works, sellers, pricing, the agent team.", "web/src/fg/pages/Home.tsx", "live", False),

    ("phone_line", "voice", "Phone line (Plivo, Exotel)", "Indian number, 8 kHz audio streamed both ways. Plivo first, Exotel if it fails. Only allowlisted demo phones ring.", "app/phone.py", "built", False),
    ("gemini_live", "voice", "Gemini Live", "Hears and speaks Tamil, English and the mix, with the desk tools. Browser mic and phone line.", "app/live.py, app/phone.py", "built", True),
    ("noise", "voice", "Market noise filter", "High-pass and an adaptive noise gate before Gemini hears the line.", "app/phone.py (LineFilter)", "built", False),
    ("latency", "voice", "Measured latency", "Seller stops talking to Toli's first audio, per turn; p50 and p95 per call.", "app/phone.py, /api/metrics", "built", False),
    ("fallbacks", "voice", "Call fallbacks", "Other provider, next phone, next seller; session resumption with \"one moment\"; barge-in.", "app/phone.py", "built", False),

    ("model_reasoning", "ai", "Gemini 3.8 Flash", "Reasoning and function calling over the desk tools.", "app/gemini.py, app/desk/agent.py", "built", True),
    ("model_fast", "ai", "Gemini 3.5 Flash-Lite", "High-volume steps: parsing orders, short replies.", "app/gemini.py", "built", True),
    ("vision", "ai", "Vision proof", "Gemini reads the delivery photo; code compares it with the order before money moves.", "app/desk/proof.py", "built", True),
    ("embedding", "ai", "Gemini Embedding", "Matches what a buyer types in their own words (\"vengayam\", \"cooking oil tin\") to the right pool.", "app/semantic.py, /api/ai/match", "built", True),
    ("search", "ai", "Grounding with Google Search", "Checks today's public price for an item and shows the sources next to the pool price.", "app/semantic.py, /api/ai/market", "built", True),
    ("router", "ai", "Model router", "Free AI Studio key first, Vertex AI on limits, a daily cap on billed calls, every call traced.", "app/gemini.py, /api/usage", "built", True),

    ("orchestrator", "agents", "Orchestrator", "Reads the request and hands each step to the right agent.", "app/adk/team.py", "built", True),
    ("fusion", "agents", "Fusion agent", "Pools a need with nearby buyers.", "app/adk/team.py", "built", True),
    ("caller", "agents", "Caller agent", "Finds sellers, calls, counters.", "app/adk/team.py", "built", True),
    ("deal", "agents", "Deal agent", "Ranks quotes and checks the buyer's rules.", "app/adk/team.py", "built", True),
    ("human", "agents", "Human agent", "Asks a person. It cannot say yes itself.", "app/adk/team.py", "built", True),
    ("credit", "agents", "Credit agent (A2A)", "A partner lender's check, as its own A2A server.", "/a2a/credit", "built", True),
    ("pay", "agents", "Pay agent", "Blocks and releases each buyer's money.", "app/adk/team.py", "built", True),
    ("vision_agent", "agents", "Vision agent (A2A)", "Checks the delivery photo, as its own A2A server.", "/a2a/vision", "built", True),
    ("guard", "agents", "ToliGuard plugin", "Traces every step; blocks out-of-scope tools, release without proof, prompt injection.", "app/adk/team.py", "built", True),

    ("engine", "trust", "Desk engine", "Price caps, terms, the approval gate, payment hold and release. The model never sets a price.", "app/desk/engine.py", "built", False),
    ("approval", "trust", "Human approval", "Anything outside the buyer's rules waits for a person's yes or no.", "/api/desk/approvals/{id}", "built", False),
    ("upi", "trust", "UPI Reserve Pay", "Each buyer's share is blocked in their own bank, released on proof.", "secure_payment / release_payment", "mocked", False),
    ("gpay", "trust", "Google Pay (TEST)", "Google Pay API for the web in the TEST environment: a real Google Pay sheet, a test token, the order held until proof.", "web/src/components/GooglePay.tsx, /api/desk/pay/googlepay", "built", True),
    ("pooling", "trust", "Pooling and fair price", "Groups buyers by goods, area and date; computes the big-buyer price.", "app/pools.py, app/fairprice.py", "built", False),

    ("cloud_run", "cloud", "Cloud Run", "The service, asia-south1 (Mumbai). 2 vCPU, 2 GiB, one warm instance, its own service account.", "Dockerfile", "live", True),
    ("firestore", "cloud", "Firestore", "Pools, orders, approvals, calls, agent runs, audit. Native mode, asia-south1.", "app/desk/persist.py", "live", True),
    ("storage", "cloud", "Cloud Storage", "Delivery photos in a private bucket.", "app/desk/photos.py", "live", True),
    ("secrets", "cloud", "Secret Manager", "Gemini and phone keys; nothing in the code or the image.", "Cloud Run settings", "live", True),
    ("vertex", "cloud", "Vertex AI", "Fallback for Gemini on the project's Google Cloud credits, with a daily cap and labels per purpose.", "app/gemini.py", "live", True),
    ("logging", "cloud", "Cloud Logging", "Service logs and errors.", "Cloud Run", "live", True),

    ("maps", "cloud", "Google Maps embed", "The pool's delivery area on a Google map. Keyless embed today; Maps JavaScript and Places need an API key.", "web/src/fg/pages/Buyer.tsx", "built", True),
    ("audit", "ops", "Audit and analytics", "Who visited when, device, every action, the journey funnel. Phones and IPs masked; no outside analytics.", "app/audit.py, /ops/audit", "built", False),
    ("desk_ops", "ops", "Ops desk", "Approvals, undo and reset for demos.", "/ops", "built", False),
    ("model_armor", "ops", "Model Armor and eval gates", "Screening prompts and answers, and gates before a model change ships.", "", "planned", True),
]

# how a request flows, for the diagram: from, to, label
FLOW = [
    ("buyer_app", "gemini_live", "speaks a need"), ("gemini_live", "orchestrator", "order"), ("orchestrator", "fusion", "pool"),
    ("orchestrator", "caller", "bargain"), ("caller", "phone_line", "rings"), ("phone_line", "phone_sellers", "call"),
    ("orchestrator", "deal", "rank"), ("deal", "human", "outside rules"), ("human", "approval", "asks a person"),
    ("orchestrator", "credit", "A2A"), ("orchestrator", "pay", "block money"), ("pay", "upi", "hold"),
    ("seller_app", "vision_agent", "delivery photo"), ("vision_agent", "engine", "proof"), ("engine", "upi", "release"),
]


def _checks() -> dict[str, dict]:
    """What is switched on in this running copy. Booleans and names only."""
    from .desk import persist, photos
    from . import phone

    u = gemini.usage()
    ph = phone.status()
    on_run = bool(os.environ.get("K_SERVICE"))
    store = persist.backend_name()
    return {
        "cloud_run": {"ok": on_run, "note": f"revision {os.environ.get('K_REVISION', '')}" if on_run else "running locally"},
        "firestore": {"ok": store == "firestore", "note": "connected" if store == "firestore" else f"local {store} store"},
        "storage": {"ok": bool(photos.bucket()), "note": "proof bucket set" if photos.bucket() else "photos checked, not kept"},
        "secrets": {"ok": bool(config.STUDIO_API_KEY) or on_run, "note": "keys present" if config.STUDIO_API_KEY else "no key in this copy"},
        "router": {"ok": u["mode"] == "live", "note": f"{u['mode']} · {sum(u['callsByBackend'].values())} calls · Vertex {u['vertexCallsToday']}/{u['vertexDailyCap']} today"},
        "model_reasoning": {"ok": u["mode"] == "live", "note": u["models"]["reasoning"]},
        "model_fast": {"ok": u["mode"] == "live", "note": u["models"]["fast"]},
        "phone_line": {"ok": bool(ph["providers"]), "note": " then ".join(ph["providers"]) if ph["providers"] else "no provider keys in this copy"},
        "embedding": {"ok": u["mode"] == "live", "note": "gemini-embedding-001, 768 dims"},
        "search": {"ok": u["mode"] == "live", "note": "google_search tool on " + u["models"]["reasoning"]},
        "gemini_live": {"ok": True, "note": ph["liveModels"][0] if ph.get("liveModels") else config.MODEL_LIVE},
    }


def architecture() -> dict:
    checks = _checks()
    comps = [{"id": i, "layer": l, "name": n, "what": w, "where": where, "status": s, "google": g, "check": checks.get(i)}
             for i, l, n, w, where, s, g in COMPONENTS]
    count = {s: sum(1 for c in comps if c["status"] == s) for s in ("live", "built", "mocked", "planned")}
    return {"layers": [{"id": i, "title": t, "role": r} for i, t, r in LAYERS], "components": comps,
            "flow": [{"from": a, "to": b, "label": lab} for a, b, lab in FLOW], "count": count,
            "google": sum(1 for c in comps if c["google"])}
