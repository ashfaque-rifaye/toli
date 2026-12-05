from fastapi.testclient import TestClient

from app.main import app

c = TestClient(app)


def test_reset_add_reset_cycle():
    c.post("/api/demo/reset")
    pid = "pune|hyundai|creta|petrol|automatic"
    before = c.get(f"/api/dealer/pools/{pid}").json()
    draft = c.post("/api/wants/parse", json={"text": "Creta automatic petrol in Pune under 20 lakh"}).json()["draft"]
    c.post("/api/wants", json={"draft": draft, "buyerName": "Test", "commit": True})
    assert c.get(f"/api/dealer/pools/{pid}").json()["committed"] == before["committed"] + 1
    c.post("/api/demo/reset")
    assert c.get(f"/api/dealer/pools/{pid}").json() == before


def test_pool_detail_ranked():
    c.post("/api/demo/reset")
    body = c.get("/api/pools/pune|hyundai|creta|petrol|automatic").json()
    assert [r["rank"] for r in body["ranked"]] == [1, 2, 3]


def test_usage_reports_vertex_settings():
    u = c.get("/api/usage").json()
    assert u["mode"] == "mock" and u["location"] == "global"


def test_xray_rejects_wrong_type():
    r = c.post("/api/xray", files={"quote": ("x.txt", b"hello", "text/plain")})
    assert r.status_code == 415
