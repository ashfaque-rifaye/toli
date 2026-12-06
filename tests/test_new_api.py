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
