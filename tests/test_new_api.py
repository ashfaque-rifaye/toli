from fastapi.testclient import TestClient

from app.main import app

c = TestClient(app)


def test_catalog_has_languages_cars_cities():
    body = c.get("/api/catalog").json()
    assert len(body["languages"]) >= 13 and len(body["cars"]) >= 12 and "Bengaluru" in body["cities"]


def test_fairprice_endpoint():
    body = c.get("/api/fairprice", params={"car": "seltos", "city": "Hyderabad"}).json()
    assert body["indicative"] and body["fairOnRoad"] < body["typicalQuote"]


def test_google_pay_test_block_commits_buyer():
    c.post("/api/demo/reset")
    draft = c.post("/api/wants/parse", json={"text": "Creta automatic petrol in Pune under 20 lakh"}).json()["draft"]
    pd = {"paymentMethodData": {"type": "CARD", "info": {"cardNetwork": "VISA", "cardDetails": "1111"}, "tokenizationData": {"type": "PAYMENT_GATEWAY", "token": "examplePaymentMethodToken"}}}
    r = c.post("/api/payments/googlepay", json={"draft": draft, "buyerName": "Test", "amount": 10000, "paymentData": pd})
    assert r.status_code == 200 and r.json()["block"]["status"] == "authorized_test"
    assert c.post("/api/payments/googlepay", json={"draft": draft, "buyerName": "Test", "amount": 5000, "paymentData": pd}).status_code == 400
    c.post("/api/demo/reset")


def test_usage_never_reveals_key_routing():
    body = c.get("/api/usage").json()
    assert "primary" not in body and "studio" not in str(body.get("mode"))


def test_semantic_match_lands_on_the_right_item():
    r = c.post("/api/ai/match", json={"text": "cooking oil tin"}).json()
    assert r["matches"][0]["key"] == "oil"
    r = c.post("/api/ai/match", json={"text": "vengayam"}).json()
    assert r["matches"][0]["key"] == "onion"


def test_market_check_mock_and_unknown():
    r = c.get("/api/ai/market/onion")
    assert r.status_code == 200 and r.json()["grounded"] is False
    assert c.get("/api/ai/market/gold").status_code == 404


def test_voice_onboarding_collects_profile_turn_by_turn():
    prof, msgs = {}, []
    answers = ["I am Senthil", "I run a mess", "Annapoorna Mess", "Anna Nagar, Chennai", "Onion and rice, 150 kg a week", "31", "50000"]
    r = c.post("/api/onboard/turn", json={"messages": [], "profile": {}}).json()
    assert "AI" in r["reply"] and not r["done"]
    msgs.append({"role": "toli", "text": r["reply"]})
    for a in answers:
        msgs.append({"role": "user", "text": a})
        r = c.post("/api/onboard/turn", json={"messages": msgs, "profile": prof}).json()
        h = r["heard"]
        prof.update({k: v for k, v in {"name": h["name"], "role": h["role"], "business": h["business"], "area": h["area"], "buys": h["buys"],
                                         "caps": h["caps"], "approveAbove": h["approve_above"]}.items() if v})
        msgs.append({"role": "toli", "text": r["reply"]})
    assert r["done"] and prof["name"] == "Senthil" and prof["role"] == "Restaurant or mess" and prof["buys"][0] == "Onion"
    assert prof["caps"][0]["price"] == 31 and prof["approveAbove"] == 50000
