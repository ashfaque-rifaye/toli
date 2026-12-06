"""Toli Desk: the collective-buying engine, policy guards and API (mock mode, no model calls)."""

import pytest
from fastapi.testclient import TestClient

from app.desk import engine as e
from app.desk.goods import GOODS
from app.main import app


@pytest.fixture(autouse=True)
def fresh():
    e.reset()
    yield


def ok(tool, **args):
    r, s, good = e.run(tool, args)
    assert good, s
    return r


def no(tool, **args):
    r, s, good = e.run(tool, args)
    assert not good
    return s


def onion_pool():
    return ok("find_or_create_pool", buyer_id="annapoorna", good="onion", qty=200)["pool"]["id"]


def test_inr_grouping():
    assert e.inr(163097.95) == "₹1,63,097.95"
    assert e.inr(1654300) == "₹16,54,300"
    assert e.inr(34) == "₹34"


def test_benchmark_prices_match_the_deck():
    assert e.benchmark_price(GOODS["onion"], 5557) == 29.35
    assert e.benchmark_price(GOODS["purifier"], 30) == 12990
    assert e.benchmark_price(GOODS["purifier"], 1) == 14999  # no tier: list price, never rounded up


def test_joining_a_pool_reaches_the_big_buyer_tier():
    r = ok("find_or_create_pool", buyer_id="annapoorna", good="onion", qty=200)
    assert r["pool"]["members"] == 38 and r["pool"]["qty"] == 5557
    assert r["poolTargetPrice"] == 29.35 and r["aloneYouWouldPay"] == 34.0


def test_full_restaurant_journey_saves_25840():
    p = onion_pool()
    for s in ("murugan", "selvi", "royal"):
        ok("call_seller", pool_id=p, seller_id=s)
        ok("counter_offer", pool_id=p, seller_id=s)
    best = ok("best_quote", pool_id=p)["best"]
    assert best["seller"] == "murugan" and best["price"] == 29.35
    assert "cash in advance" in no("place_order", pool_id=p, seller_id="royal")
    assert "approval" in no("place_order", pool_id=p, seller_id="murugan")
    a = ok("request_approval", pool_id=p, seller_id="murugan")["approval"]
    e.decide_approval(a["id"], True, "Senthil")
    o = ok("place_order", pool_id=p, seller_id="murugan")["order"]
    assert round(o["saving"]) == 25840
    ok("secure_payment", order_id=o["id"])
    assert "verified" in no("release_payment", order_id=o["id"])
    ok("verify_delivery", order_id=o["id"], observed_qty=5540, grade="A")
    ok("release_payment", order_id=o["id"])
    st = e.snapshot()
    assert st["stock"]["annapoorna"]["onion"] == 240
    assert st["ledger"][-1]["kind"] == "verified_trade"


def test_seller_without_reach_counters_at_its_floor():
    p = onion_pool()
    ok("call_seller", pool_id=p, seller_id="selvi")
    r = ok("counter_offer", pool_id=p, seller_id="selvi")
    assert r["quote"]["outcome"] == "countered" and r["quote"]["price"] > 29.35


def test_rejected_approval_blocks_the_order():
    p = onion_pool()
    ok("call_seller", pool_id=p, seller_id="murugan")
    ok("counter_offer", pool_id=p, seller_id="murugan")
    a = ok("request_approval", pool_id=p, seller_id="murugan")["approval"]
    e.decide_approval(a["id"], False)
    no("place_order", pool_id=p, seller_id="murugan")


def test_bad_delivery_keeps_money_blocked():
    p = onion_pool()
    ok("call_seller", pool_id=p, seller_id="murugan")
    ok("counter_offer", pool_id=p, seller_id="murugan")
    e.decide_approval(ok("request_approval", pool_id=p, seller_id="murugan")["approval"]["id"], True)
    o = ok("place_order", pool_id=p, seller_id="murugan")["order"]["id"]
    ok("secure_payment", order_id=o)
    assert not ok("verify_delivery", order_id=o, observed_qty=5557, grade="B")["proof"]["ok"]
    no("release_payment", order_id=o)


def test_car_pool_vin_and_odometer():
    p = ok("find_or_create_pool", buyer_id="techpark", good="suv", qty=1)["pool"]["id"]
    ok("call_seller", pool_id=p, seller_id="speedauto")
    assert ok("counter_offer", pool_id=p, seller_id="speedauto")["quote"]["price"] == 1654300
    e.decide_approval(ok("request_approval", pool_id=p, seller_id="speedauto")["approval"]["id"], True)
    o = ok("place_order", pool_id=p, seller_id="speedauto")["order"]["id"]
    ok("secure_payment", order_id=o)
    assert not ok("verify_delivery", order_id=o, vin="BAD", odometer_km=12)["proof"]["ok"]
    assert ok("verify_delivery", order_id=o, vin="MA3EWDE1S00123456", odometer_km=12)["proof"]["ok"]
    assert ok("credit_risk_check", buyer_id="techpark", amount=1654300)["decision"] == "pre-approved"


def test_undo_join_and_refused_step_changes_nothing():
    onion_pool()
    ok("undo_last")
    assert not next(p for p in e.snapshot()["pools"] if p["good"] == "onion")["buyers"]
    before = e.snapshot()["pools"]
    no("call_seller", pool_id="nope", seller_id="murugan")
    assert e.snapshot()["pools"] == before


def test_action_log_records_latency_and_failures():
    onion_pool()
    no("call_seller", pool_id="nope", seller_id="murugan")
    log = e.snapshot()["log"]
    assert log[-2]["tool"] == "find_or_create_pool" and log[-2]["ok"] and log[-2]["ms"] >= 0
    assert not log[-1]["ok"]


def test_api_tools_approvals_and_agent():
    c = TestClient(app)
    c.post("/api/desk/reset")
    r = c.post("/api/desk/tools/find_or_create_pool", json={"args": {"buyer_id": "annapoorna", "good": "onion", "qty": 200}}).json()
    assert r["ok"]
    p = r["result"]["pool"]["id"]
    c.post("/api/desk/tools/call_seller", json={"args": {"pool_id": p, "seller_id": "murugan"}})
    a = c.post("/api/desk/tools/request_approval", json={"args": {"pool_id": p, "seller_id": "murugan"}}).json()["result"]["approval"]
    assert c.post(f"/api/desk/approvals/{a['id']}", json={"approve": True}).json()["status"] == "approved"
    assert c.post(f"/api/desk/approvals/{a['id']}", json={"approve": True}).status_code == 409
    assert c.post("/api/desk/tools/decide_approval", json={"args": {}}).status_code == 404  # never a tool
    st = c.get("/api/desk").json()
    assert st["indicative"] and st["log"]
    reply = c.post("/api/desk/agent", json={"buyer": "annapoorna", "messages": [{"role": "user", "text": "Indha vaaram 200 kilo vengayam venum"}]}).json()
    assert reply["steps"][0]["tool"] == "find_or_create_pool"


def test_google_pay_test_token_holds_the_order():
    p = onion_pool()
    ok("call_seller", pool_id=p, seller_id="murugan")
    ok("counter_offer", pool_id=p, seller_id="murugan")
    a = ok("request_approval", pool_id=p, seller_id="murugan")["approval"]
    e.decide_approval(a["id"], True, "buyer")
    o = ok("place_order", pool_id=p, seller_id="murugan")["order"]
    c = TestClient(app)
    assert c.post("/api/desk/pay/googlepay", json={"order_id": o["id"], "paymentData": {}}).status_code == 400
    pd = {"paymentMethodData": {"tokenizationData": {"token": "examplePaymentMethodToken"}, "info": {"cardNetwork": "VISA", "cardDetails": "1111"}}}
    r = c.post("/api/desk/pay/googlepay", json={"order_id": o["id"], "paymentData": pd})
    assert r.status_code == 200
    pay = e.snapshot()["orders"][o["id"]]["payment"] if isinstance(e.snapshot()["orders"], dict) else next(x for x in e.snapshot()["orders"] if x["id"] == o["id"])["payment"]
    assert pay["status"] == "blocked" and pay["rail"].startswith("Google Pay (TEST)") and "1111" in pay["rail"]
    assert c.post("/api/desk/pay/googlepay", json={"order_id": o["id"], "paymentData": pd}).status_code == 409
