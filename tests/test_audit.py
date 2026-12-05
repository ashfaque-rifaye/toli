"""Audit trail: visits, sign-ins and API actions are recorded, masked, and summed up."""

import time

from fastapi.testclient import TestClient

from app import audit
from app.main import app

client = TestClient(app)
UA_PHONE = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36"
UA_DESK = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36"


def ev(kind, vid="visitor-aaaa", sid="s1", path="/", ua=UA_PHONE, **kw):
    r = client.post("/api/audit/event", json={"kind": kind, "vid": vid, "sid": sid, "path": path, **kw},
                    headers={"user-agent": ua, "x-forwarded-for": "103.21.44.9, 10.0.0.1"})
    assert r.status_code == 204, r.text


def test_device_and_masking():
    assert audit.device_of(UA_PHONE) == {"device": "Phone", "os": "Android", "browser": "Chrome", "bot": False}
    assert audit.device_of(UA_DESK)["device"] == "Desktop"
    assert audit.device_of("curl/8.4")["bot"]
    assert audit.mask_ip("103.21.44.9, 10.0.0.1") == "103.21.x.x"
    assert audit.mask_phone("98400 12345") == "+91 ••••• •••45"
    assert audit.area_of("/app/call") == "Buyer app" and audit.area_of("/") == "Website" and audit.area_of("/start/role") == "Sign-in"


def test_visits_actions_and_summary():
    audit.reset_cache()
    ev("view", path="/", ref="https://www.google.com/search?q=toli", lang="en-IN", tz="Asia/Kolkata", screen="412x915", theme="light")
    ev("leave", path="/", ms=4200)
    ev("view", path="/signin")
    ev("identify", path="/signin", phone="98400 12345")
    ev("view", path="/app/need")
    ev("view", path="/app/pool")
    ev("view", vid="visitor-bbbb", sid="s2", path="/", ua=UA_DESK)
    ev("view", vid="bot-cccc", sid="s3", path="/", ua="curl/8.4")
    r = client.post("/api/desk/reset", headers={"x-toli-visitor": "visitor-aaaa", "x-toli-session": "s1", "user-agent": UA_PHONE})
    assert r.status_code == 200
    for _ in range(50):  # the action is written off the request path
        if audit.events(kind="action"):
            break
        time.sleep(0.02)

    s = client.get("/api/audit/summary?days=7").json()
    k = s["kpi"]
    assert k["visitors"] == 2 and k["sessions"] == 2 and k["views"] == 5 and k["signIns"] == 1 and k["actions"] == 1
    assert k["bounceRate"] == 50 and s["botsHidden"] == 1
    assert next(p for p in s["pages"] if p["path"] == "/")["medianSec"] == 4.2
    assert {f["step"]: f["sessions"] for f in s["funnel"]}["Pool"] == 1
    assert {d["k"] for d in s["devices"]} == {"Phone", "Desktop"}
    assert s["referrers"][0]["k"] in ("google.com", "Direct")
    a = next(v for v in s["visitors"] if v["vid"] == "visitor-aaaa")
    assert a["phone"] == "+91 ••••• •••45" and a["actions"] == 1 and a["ip"] == "103.21.x.x" and a["lastPath"] == "/app/pool"
    assert "98400" not in str(s)

    trail = client.get("/api/audit/events?kind=action").json()
    assert trail[0]["detail"] == "Reset the demo desk" and trail[0]["status"] == 200 and trail[0]["vid"] == "visitor-aaaa"
    assert len(client.get("/api/audit/events?vid=visitor-bbbb").json()) == 1
    csv = client.get("/api/audit/export.csv").text
    assert csv.startswith("at,kind,vid") and "Reset the demo desk" in csv


def test_bad_events_are_refused():
    assert client.post("/api/audit/event", json={"kind": "hack", "vid": "visitor-aaaa"}).status_code == 422
    assert client.post("/api/audit/event", json={"kind": "view", "vid": "x"}).status_code == 422


def test_summary_on_a_cold_start():
    """The first call after a restart loads the events while holding the lock (was a deadlock)."""
    audit.reset_cache()
    assert audit.summary(7)["kpi"]["views"] == 0
    assert audit.events(limit=5) == []
