# Toli

**Buy together. Pay on proof.** Chennai kitchens, kiranas and housing societies pool what they buy. Toli phones the phone-only wholesalers at Koyambedu, bargains in Tamil and English, stops for a person's yes on anything outside the buyer's rules, holds the money in each buyer's own bank, and pays the seller only when Gemini has checked the delivery photo.

Built for **Build with Gemini** (shortlisted 4 Dec 2026). Live: https://toli-163580532635.asia-south1.run.app People, sellers and prices in the demo are fictional or indicative, and labelled so.

## The journey (what runs today)
Need, spoken in Tanglish → Gemini turns it into an order → join a pool of 38 kitchens → Toli calls 3 sellers and counters → best quote → **out-of-policy, so a person approves** → order → UPI Reserve Pay block (mock) → delivery → **Gemini reads the photo, code checks it** → payment released → receipt.

| Screens | Route |
|---|---|
| Website | `/`, `/how`, `/sellers`, `/pricing` |
| Sign-in and onboarding (demo: no SMS is sent) | `/signin`, `/start/code`, `/start/role`, `/start/business`, `/start/voice`, `/start/rules` |
| Buyer | `/app`, `/app/need`, `/app/pools`, `/app/pool`, `/app/call`, `/app/offers`, `/app/approve`, `/app/pay`, `/app/track`, `/app/proof`, `/app/paid`, `/app/insights`, `/app/calls`, `/app/problem` |
| Seller (Murugan, Koyambedu) | `/seller`, `/seller/request`, `/seller/dispatch`, `/seller/payouts` |
| How the AI works | `/ai/agent` (live tool log), `/ai/prices`, `/ai/pools`, `/ai/rules` |
| Ops desk | `/ops`: approvals, undo, reset |
| Audit and analytics | `/ops/audit`: who visited when, device, every action, journey funnel, top screens, CSV export |
| Architecture | `/architecture`: all 35 parts by layer, each with its status and a live check from the running service (`/api/architecture`) |
| Agent team | `/ai/team`: run the seven ADK agents on a real order and watch every delegation, tool call, A2A hop and guard |

The UI is the "Frame Glass" design: frosted glass over real Chennai market photos, light and dark, desktop and phone.

## Architecture (from the solution-architecture slide)
> A real phone line into Gemini Live, an ADK agent team, and code that holds the money. Services run on Cloud Run (asia-south1, Mumbai); state in Firestore; every AI call routed through Vertex AI with daily caps, evaluation gates and Model Armor.

| Slide box | In this repo | Status |
|---|---|---|
| **Gemini 3.8 Flash**, reasoning and tools | `app/desk/agent.py`, `app/gemini.py`: function calling over the desk tools | Built |
| **Gemini 3.5 Flash-Lite**, high volume | `app/gemini.py` fast client | Built |
| **Gemini Live**, voice | `app/live.py`: browser mic ↔ Live API over WebSocket, with the tools | Built (browser). Phone leg: next |
| **Vision Proof** | `app/desk/proof.py`: Gemini reads the photo, then `verify_delivery` (code) decides | Built |
| **AI Studio key first, Vertex AI fallback, daily cap** | `app/gemini.py`, `TOLI_DAILY_LLM_CAP` | Built |
| **Firestore**, state | `app/desk/persist.py`: `desk_pools`, `desk_orders`, `desk_approvals`, `desk_log`, `desk_meta`, `desk_calls`, `audit_events`, `audit_visitors`, `adk_runs` (Native mode, asia-south1) | Built |
| **Cloud Storage**, proof photos | `app/desk/photos.py`: private bucket, `proof/{order}/{time}.jpg` | Built |
| **Code holds the money** | `app/desk/engine.py`: price caps, terms, approval gate, payment hold and release are plain code. The model never sets a price or approves. | Built |
| **Human in the loop** | `request_approval` → `/api/desk/approvals/{id}` (a person only) → `place_order` | Built |
| **UPI Reserve Pay** | `secure_payment` / `release_payment` | Mocked |
| **Exotel / Plivo phone line** | `app/phone.py`: Plivo first (Indian number, stream URL per call), Exotel as fallback. 8 kHz audio ↔ Gemini Live over WebSocket. Only allowlisted demo phones can be rung. | Built |
| **Market noise** | High-pass + adaptive noise gate on the 8 kHz line; Gemini Live activity detection at low start sensitivity; line noise logged per call | Built |
| **Measured call latency** | Per turn: seller stops talking → Toli's first audio. p50/p95 per call in Firestore `desk_calls`, totals at `/api/metrics` | Built |
| **Fallbacks** | Provider → other provider; no answer → next phone and next seller; Live drop → session resumption with "one moment"; barge-in clears Toli's audio | Built |
| **Audit trail and analytics** | `app/audit.py`, `web/src/fg/track.ts`: each screen opened, time on it, sign-ins and every API change, tied to an anonymous visitor id. Firestore `audit_events` (90-day TTL) and `audit_visitors`; phones and IPs masked; no outside analytics service | Built |
| **Cloud Run** (asia-south1) + **Secret Manager** | Service `toli`, 2 vCPU / 2 GiB, gen2, one warm instance, own service account `toli-run` (Firestore, Vertex AI, logging, bucket writes only). Gemini and phone keys come from Secret Manager. | Live |
| **ADK agent team over A2A** (Orchestrator, Fusion, Caller, Deal, Human, Credit, Pay, Vision) | `app/adk/`: Google ADK 2.16 `LlmAgent`s; the orchestrator delegates with `AgentTool`; Credit and Vision run as their own A2A servers (`/a2a/credit`, `/a2a/vision`, agent cards at `.well-known/agent-card.json`) and are called through `RemoteA2aAgent`. A `ToliGuard` plugin traces every step and blocks out-of-scope tools, releases without photo proof, and prompt injection. Runs pause for a person's approval and a delivery photo, then resume; saved in Firestore `adk_runs`. Screen: `/ai/team`; API: `/api/adk/*` | Built |
| **Model Armor**, evaluation gates | – | Planned |

Run locally with `TOLI_STORE=json`, or point at Firestore with `TOLI_STORE=firestore` (uses your gcloud Application Default Credentials).

## Run
```bash
python -m venv .venv && .venv/Scripts/pip install -r requirements-dev.txt
cd web && npm install && npm run build && cd ..
.venv/Scripts/python -m uvicorn app.main:app --app-dir . --port 8000     # http://localhost:8000
.venv/Scripts/python -m pytest -q                                       # mock AI, local JSON store
```
Copy `.env.example` to `.env` (git-ignored) and set `GEMINI_API_KEY`, `GOOGLE_CLOUD_PROJECT`, `TOLI_STORE`, `TOLI_PROOF_BUCKET`. Never commit keys.

## Rules
- No generated images or art. Graphics are drawn in code; photos are real and credited (`web/public/art/fg/credits.json`, `web/public/art/cars/`).
- The model never sets a price, approves its own deal or moves money.
- Earlier screens (car pooling, quote X-ray) still run at `/legacy`, `/cars`, `/xray`, `/tolis`, `/dealer`.
