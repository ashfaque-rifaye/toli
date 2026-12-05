"""Agentic dealer calls + live voice: deterministic money, guarded wording, safe fallbacks (mock mode, no AI calls)."""

import asyncio

from fastapi.testclient import TestClient

from app import negotiate, store
from app.main import app
from app.negotiate import DealerCall, Turn, _same_rupees, _template

CRETA = "pune|hyundai|creta|petrol|automatic"
client = TestClient(app)


def setup_function() -> None:
    store.reset()


def test_negotiation_improves_prices_and_never_raises_them() -> None:
    n = asyncio.run(negotiate.negotiate(CRETA))
    assert n.bestAfter <= n.bestBefore
    assert n.groupSaving == (n.bestBefore - n.bestAfter) * n.committed
    for c in n.calls:
        assert c.after <= c.before
        assert c.transcript and c.transcript[0].speaker == "toli"
        assert any(f"{c.after:,}"[-6:].replace(",", "") in t.text.replace(",", "") for t in c.transcript)  # final price is in writing


def test_bundled_addons_are_removed_from_revised_offers() -> None:
    asyncio.run(negotiate.negotiate(CRETA))
    for o in store.list_offers(CRETA):
        assert o.round == 2
        assert not any(l.category in negotiate.ADDON_CATEGORIES for l in o.lines)


def test_one_round_per_toli() -> None:
    first = asyncio.run(negotiate.negotiate(CRETA))
    again = asyncio.run(negotiate.negotiate(CRETA))
    assert again.id == first.id and again.bestAfter == first.bestAfter


def test_same_dealer_same_outcome() -> None:
    a = asyncio.run(negotiate.negotiate(CRETA))
    store.reset()
    b = asyncio.run(negotiate.negotiate(CRETA))
    assert [(c.dealer, c.after) for c in a.calls] == [(c.dealer, c.after) for c in b.calls]


def test_rupee_guard_rejects_changed_numbers() -> None:
    assert _same_rupees("Our offer is ₹19,74,850 per car.", "Hamara offer ₹19,74,850 per car hai.")
    assert not _same_rupees("Our offer is ₹19,74,850 per car.", "Hamara offer ₹19,48,850 per car hai.")
    assert not _same_rupees("₹9,000 off.", "Theek hai.")


def test_template_lines_follow_asks_in_order() -> None:
    c = DealerCall(dealer="X", offerId="o", before=100000, after=90000, saving=10000, asks=[], deliveryBefore="2027-01-01", deliveryAfter="2027-01-01", outcome="improved")
    t = _template(c, "Car", 6, "2027-01-31", None)
    assert t[0].speaker == "toli" and t[-1].speaker == "toli" and "₹90,000" in t[-1].text
    assert all(isinstance(x, Turn) for x in t)


def test_negotiate_api_and_agent_tool() -> None:
    r = client.post(f"/api/pools/{CRETA}/negotiate", json={"language": "en"})
    assert r.status_code == 200 and r.json()["calls"]
    assert client.get(f"/api/pools/{CRETA}/negotiation").json()["id"] == r.json()["id"]
    assert client.post("/api/pools/nowhere/negotiate", json={}).status_code == 404
    reply = client.post("/api/agent", json={"messages": [{"role": "user", "text": "Call the dealers and get a better price"}]}).json()
    assert reply["steps"][0]["tool"] == "negotiate_with_dealers"
    assert reply["cards"][0]["kind"] == "negotiation"


def test_live_call_falls_back_cleanly_without_the_free_key() -> None:
    with client.websocket_connect("/api/live?lang=hi") as ws:
        msg = ws.receive_json()
    assert msg["type"] == "unavailable"
