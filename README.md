# Toli

**Buy together. Pay on proof.**

Toli is Collective Commerce Intelligence for India's phone-first trade. Kitchens, kiranas, housing societies and offices say what they need, by voice, in Tamil, Hindi, English or a mix: in the app, on WhatsApp, or on a phone call. Toli pools buyers nearby who want the same thing. Gemini Live then phones the sellers on a real line, bargains in their language and brings back offers at the pooled price. Code, not the model, guards every rupee. Anything outside the buyer's rules waits for a person's yes. Payment is released only after Gemini has checked the delivery photo.

Built for **Build with Gemini** (YourStory × Google Cloud × Hack2skill), problem statement PS 04 · Open Innovation: Real-World Voice AI with Google Gemini. Shortlisted 4 Dec 2026.

- **Live prototype:** https://toli-163580532635.asia-south1.run.app
- **Demo sign-in:** Buy or Sell asks if you already have an account. New: register with any mobile number. Returning: sign in with your number and Toli recognises whether you are a buyer or a seller. Demo accounts: **98400 12345** (buyer), **98410 54321** (seller). The code is **any six digits**; no SMS is sent.
- People, sellers and prices in the demo are fictional or indicative, and labelled so.

---

## What you can try

| Journey | Where |
|---|---|
| **Website**: what Toli is, how it works, for sellers, pricing | `/`, `/how`, `/sellers`, `/pricing`, `/agents` |
| **Buyer sign-in and onboarding**: talk to Toli instead of filling forms | `/signin` → `/start/code` → `/start/talk` → `/start/review` |
| **Buyer app**: speak a need → pool on a live map → Toli bargains → approve → pay into safe hold → track → photo proof → paid | `/app`, `/app/need`, `/app/match`, `/app/pool`, `/app/call`, `/app/offers`, `/app/approve`, `/app/pay`, `/app/track`, `/app/proof`, `/app/paid`, `/app/insights`, `/app/calls` |
| **Seller sign-in and app**: onboarding by voice, requests, dispatch, payouts | `/sell` → `/sell/code` → `/sell/talk`, then `/seller`, `/seller/request`, `/seller/dispatch`, `/seller/payouts` |
| **AI desk** (open to everyone, for judges): the ADK agent team, live tool log, prices, pools, rules | `/ai/team`, `/ai/agent`, `/ai/prices`, `/ai/pools`, `/ai/rules` |
| **Ops**: approvals, undo, reset, audit and analytics | `/ops`, `/ops/audit` |
| **Architecture**: every part by layer, with a live health check | `/architecture` |

**Sign-in and access.**
- Signed in: Buy and Sell go straight into the buyer or seller app.
- Signed out: they first ask "Do you have a Toli account?". Yes means sign in with your number; the account is looked up by number, so you land in the right app. No means register as a buyer or a seller, based on the button you pressed.
- A number with no account is offered registration as a buyer or a seller.
- Buyer pages need a buyer sign-in and seller pages a seller sign-in.
- The homepage has an account icon beside Sell; other screens show **Sign in** or **Signed in · Sign out** at the top right.
- Names, photos, alerts and settings appear only when you are signed in. Signed out, the side rail shows only the light and dark switch.

**After sign-in.**
- The buyer home shows **Your pools in progress**, **Finished** pools and **Open pools near you**, for every good from onions to cars.
- Toli speaks up with one line about what matters now, such as a deal waiting for your yes, the next step in your pool, or finding a pool for the item you gave it, with a one-tap action.
- Every inner page has a **Back** button and a breadcrumb (Home › Savings).
- First-time buyers talk to Toli once to set up. They can skip straight to the pools, and **Looks right, find my pool** sends their item to Toli, which starts finding a pool.
- Onboarding finishes only when code confirms every detail is known; otherwise Toli asks for what is missing. It never asks whether you are a business: anyone can buy for themselves.
- One item per buyer for now; switching to another item needs your yes.

**Voice.**
- Toli opens in English and then answers in the language you speak: English, Tamil or Tanglish, Hindi or Hinglish, and more.
- Words appear on screen live as you speak, using the browser's recogniser. Gemini Flash then writes the accurate final transcript, using what Toli just asked to spell names, goods and numbers right.
- The language is detected from the audio, never assumed from the city.
- The mic learns the room's noise level and waits for a natural pause before sending.
- After Toli speaks, it listens again (hands-free). Tapping the orb interrupts Toli, and typing in the box stops the mic so nothing you type is lost.
- The intro logo plays once per visit, for about 2 seconds.

**Guidance.**
- A few seconds after a page opens, Toli offers a short tour in the bottom corner. It never starts on its own.
- If you sit idle on a page, Toli suggests what to do next.
- Deeper screens have a clear **Back** button.
- The pool map shows Snap-style heat bubbles: tap one to see what is pooling there.

## Channels

| Channel | How it works | Code |
|---|---|---|
| **App (PWA)** | React + Vite, the "Frame Glass" design: frosted glass over real and Google Flow photos, light and dark, desktop and phone. Installable. | `web/` |
| **Voice in the browser** | Mic ↔ Gemini Live over WebSocket, with the desk tools | `app/live.py`, `web/src/live.ts` |
| **Phone calls** | Gemini Live on a real phone line. Plivo and Twilio media streams (μ-law 8 kHz ⇄ 16/24 kHz), Exotel ready. Noise gate for market noise, barge-in, session resumption. Per-turn latency (p50/p95) is stored for each call. Only allowlisted numbers can be rung. | `app/phone.py` |
| **WhatsApp** | Two-way through Twilio, or the Meta Cloud API. Signed webhooks; voice notes are transcribed. Each chat is answered in order. The desk agent replies and sends an approve link. Allowlisted numbers only. | `app/whatsapp.py` |

## Architecture

> A real phone line into Gemini Live, an ADK agent team, and code that holds the money. Runs on Cloud Run (asia-south1, Mumbai), with state in Firestore.

| Part | In this repo | Status |
|---|---|---|
| **Gemini Flash** (3.8 Flash for reasoning and tools, 3.5 Flash-Lite for high volume) | `app/gemini.py`, `app/desk/agent.py`: function calling over the desk tools | Built |
| **Free AI Studio key first, Vertex AI fallback** | `app/gemini.py`: short timeout on the free key; skips it for an hour once its daily quota runs out; daily cap `TOLI_DAILY_LLM_CAP` | Built |
| **Gemini Live**, voice | `app/live.py` (browser), `app/phone.py` (phone line) | Built |
| **ADK agent team over A2A** | `app/adk/`: Google ADK `LlmAgent`s (Fusion, Caller, Deal, Vision, Pay, Credit, Human) under an orchestrator. Credit and Vision also run as A2A servers. A `ToliGuard` plugin traces every step and blocks out-of-scope tools, release without photo proof, and prompt injection. Runs pause for a person and resume. | Built |
| **Code holds the money** | `app/desk/engine.py`: price caps, terms, approval gate, payment hold and release are plain code. The model never sets a price, approves its own deal or moves money. | Built |
| **Human in the loop** | `request_approval` → `/api/desk/approvals/{id}` (a person only) → `place_order` | Built |
| **Vision proof** | `app/desk/proof.py`: Gemini reads the delivery photo; `verify_delivery` (code) decides | Built |
| **Firestore** state | `app/desk/persist.py`: pools, orders, approvals, tool log, calls, audit, ADK runs | Built |
| **Cloud Storage** proof photos | `app/desk/photos.py`: private bucket | Built |
| **Audit trail and analytics** | `app/audit.py`, `web/src/fg/track.ts`: screens, time on screen, sign-ins and API changes, tied to an anonymous visitor id. Phones and IPs are masked. No outside analytics service. | Built |
| **Cloud Run + Secret Manager** | Service `toli`, own service account; keys come from Secret Manager | Live |
| **UPI Reserve Pay** | `secure_payment` / `release_payment` | Mocked |
| **Model Armor, evaluation gates** | – | Planned |

## Run locally

```bash
python -m venv .venv && .venv/Scripts/pip install -r requirements-dev.txt   # on macOS/Linux use .venv/bin/
cd web && npm install && npm run build && cd ..
.venv/Scripts/python -m uvicorn app.main:app --app-dir . --port 8000      # http://localhost:8000
.venv/Scripts/python -m pytest -q                                        # mock AI, local JSON store
```

Copy `.env.example` to `.env` (git-ignored) and fill in what you need:

- **AI:** `GEMINI_API_KEY`, `GOOGLE_CLOUD_PROJECT`, `TOLI_MODEL`, `TOLI_FAST_MODEL`, `TOLI_DAILY_LLM_CAP`
- **Storage:** `TOLI_STORE` (`json` or `firestore`), `TOLI_PROOF_BUCKET`
- **Phone:** Plivo / Twilio / Exotel keys, `CALL_ONLY_TO` (allowlist)
- **WhatsApp:** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`, `WHATSAPP_ONLY_TO`, or the Meta `WHATSAPP_*` keys

Never commit keys.

## Deploy

```bash
gcloud run deploy toli --source . --region asia-south1 --project <your-project>
```

The `Dockerfile` builds the web app and serves it from the same FastAPI service. In production the secrets are mounted from Secret Manager.

## Layout

```
app/            FastAPI service: desk engine, agents (app/adk), Gemini routing, Live voice, phone, WhatsApp, audit
web/            React + Vite PWA (web/src/fg = Frame Glass screens, Guide tour, store)
tests/          pytest suite (88 tests; mock AI and a local JSON store)
```

## Images and credits

- **Real photos:** credited in `web/public/art/fg/credits.json`. Car photos come from Wikimedia Commons, credited in `web/public/art/cars/credits.json`.
- **AI images:** some scenes were made with Google Flow (Nano Banana 2.1, Omni). They are listed with their prompts in `web/public/art/flow/README.md`, and the app labels them "AI-generated image · Google Flow".
- **Logo:** the Toli logo is a 3D wordmark modelled in Blender.
