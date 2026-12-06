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
    answers = ["I am Senthil", "I run a mess", "Annapoorna Mess", "Anna Nagar, Chennai", "Onion and rice, 150 kg a week",
               "Back gate, 12 2nd Avenue, Anna Nagar", "Every day before 6 am", "31", "Quality first, then price", "50000"]
    r = c.post("/api/onboard/turn", json={"messages": [], "profile": {}}).json()
    assert "AI" in r["reply"] and not r["done"]
    msgs.append({"role": "toli", "text": r["reply"]})
    for a in answers:
        msgs.append({"role": "user", "text": a})
        r = c.post("/api/onboard/turn", json={"messages": msgs, "profile": prof}).json()
        h = r["heard"]
        prof.update({k: v for k, v in {"name": h["name"], "role": h["role"], "business": h["business"], "area": h["area"], "buys": h["buys"],
                                         "caps": h["caps"], "approveAbove": h["approve_above"],
                                         "deliverTo": h["deliver_to"], "deliverWhen": h["deliver_when"], "priorities": h["priorities"]}.items() if v})
        msgs.append({"role": "toli", "text": r["reply"]})
    assert r["done"] and prof["name"] == "Senthil" and prof["role"] == "Restaurant or mess" and prof["buys"][0] == "Onion"
    assert prof["caps"][0]["price"] == 31 and prof["approveAbove"] == 50000
    assert "Back gate" in prof["deliverTo"] and "6 am" in prof["deliverWhen"]
    assert prof["priorities"] == ["Quality and grade", "Lowest price"]


def _seller_chat(answers):
    msgs, prof, out = [], {}, None
    out = c.post("/api/onboard/seller-turn", json={"messages": [], "profile": {}}).json()
    msgs.append({"role": "toli", "text": out["reply"]})
    for a in answers:
        msgs.append({"role": "user", "text": a})
        out = c.post("/api/onboard/seller-turn", json={"messages": msgs, "profile": prof}).json()
        h = out["heard"]
        prof.update({("leadTime" if k == "lead_time" else k): v for k, v in h.items() if v})
        msgs.append({"role": "toli", "text": out["reply"]})
    return out, prof


def test_seller_onboarding_wholesaler():
    out, prof = _seller_chat(["I am Murugan", "Wholesale onion trader", "Murugan Onion Traders", "Koyambedu, Chennai", "Onion and potato", "2 tonnes a day, minimum 50 kg", "Next morning, 4 to 7 am"])
    assert out["done"] and prof["kind"] == "Wholesaler or trader" and prof["sells"][0] == "Onion"


def test_seller_onboarding_commission_agent_asks_whom_they_represent():
    out, prof = _seller_chat(["I'm Ravi", "I am a commission agent"])
    assert prof["kind"] == "Commission agent" and not out["done"]
    assert "whose goods" in out["reply"].lower()
    out, prof = _seller_chat(["I'm Ravi", "I am a commission agent", "Three onion farmers in Krishnagiri, 3% from them", "Krishnagiri", "Onion", "5 tonnes a week", "Same day if ordered by noon"])
    assert out["done"] and "Krishnagiri" in prof["represents"]


def test_prices_said_in_passing_are_caught():
    from app.onboard import prices_in
    got = prices_in("Big onion 26 a kilo. Sunflower oil 2200 per tin")
    assert [(c.item.lower(), c.price, c.unit) for c in got] == [("big onion", 26, "kg"), ("sunflower oil", 2200, "tin")]
