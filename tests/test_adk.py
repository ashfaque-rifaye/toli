"""The ADK agent team end to end, with the code planner (no model calls) and real A2A calls in-process."""

import asyncio

from fastapi.testclient import TestClient

from app.adk import team
from app.desk import engine
from app.main import app

client = TestClient(app)


def run(coro):
    return asyncio.run(coro)


def kinds(r, kind):
    return [s for s in r["steps"] if s["kind"] == kind]


def test_team_card_and_a2a_agent_cards():
    t = client.get("/api/adk/team").json()
    names = [a["name"] for a in t["agents"]]
    assert t["framework"] == "Google ADK" and names[0] == "orchestrator" and len(names) == 8
    assert {a["name"] for a in t["agents"] if a["via"] == "a2a"} == {"credit_agent", "vision_agent"}
    card = client.get("/a2a/credit/.well-known/agent-card.json").json()
    assert card["name"] == "credit_agent" and any(s.get("id") == "credit_risk_check" for s in card["skills"])


def test_full_journey_with_a_person_and_a_photo():
    engine.reset()
    team.RUNS.clear()
    r = run(team.start("annapoorna", "onion", 150, wait=True))
    r = run(team.get(r["id"]))
    assert r["status"] == "waiting_person", (r.get("error"), r["text"])
    delegated = [s["to"] for s in kinds(r, "delegate")]
    assert delegated == ["fusion_agent", "caller_agent", "deal_agent", "human_agent"]
    tools = {s["name"] for s in kinds(r, "tool")}
    assert {"find_or_create_pool", "search_sellers", "call_seller", "counter_offer", "best_quote", "check_policy", "request_approval"} <= tools
    assert not any(s["name"] == "place_order" for s in kinds(r, "tool"))  # nothing ordered without a person
    by = {e.get("by") for e in engine.snapshot()["log"]}
    assert {"fusion_agent", "caller_agent", "deal_agent", "human_agent"} <= by

    # the person says yes on screen; the team resumes: place, credit over A2A, block the money
    pool = engine.pool_status(r["poolId"])
    engine.decide_approval(pool["approval"]["id"], True, "Senthil")
    r = run(team.resume(r["id"], wait=True))
    r = run(team.get(r["id"]))
    assert r["status"] == "waiting_photo", (r.get("error"), r["text"])
    assert any(s["kind"] == "agent" and s["agent"] == "credit_agent" and s["via"] == "a2a-server" for s in r["steps"])  # really crossed A2A
    order = engine.pool_status(r["poolId"])["order"]
    assert order["status"] == "paid_blocked"

    # release is refused by the plugin before the photo passes
    r = run(team.resume(r["id"], wait=True))
    r = run(team.get(r["id"]))
    assert r["status"] == "waiting_photo" and "photo" in r["text"].lower()

    # the photo passes; the team checks proof over A2A and releases
    engine.run("verify_delivery", {"order_id": order["id"], "observed_qty": engine.snapshot_order(order["id"])["qty"], "grade": "A"}, actor="code")
    r = run(team.resume(r["id"], wait=True))
    r = run(team.get(r["id"]))
    assert r["status"] == "done", (r.get("error"), r["text"])
    assert any(s["kind"] == "agent" and s["agent"] == "vision_agent" and s["via"] == "a2a-server" for s in r["steps"])
    assert engine.pool_status(r["poolId"])["stage"] == "settled"


def test_guards():
    g = team.ToliGuard()

    class T:
        name = "release_payment"

    class Ctx:
        agent_name = "pay_agent"
        function_call_id = "x"

    out = run(g.before_tool_callback(tool=T(), tool_args={"order_id": "nope"}, tool_context=Ctx()))
    assert out and out["ok"] is False and "verified" in out["error"]
    Ctx.agent_name = "caller_agent"
    out = run(g.before_tool_callback(tool=T(), tool_args={}, tool_context=Ctx()))
    assert out and "not caller_agent's job" in out["error"]


def test_one_run_at_a_time():
    team._active["id"] = "busy"
    try:
        r = client.post("/api/adk/runs", json={"good": "onion", "qty": 100})
        assert r.status_code == 409
    finally:
        team._active["id"] = ""
