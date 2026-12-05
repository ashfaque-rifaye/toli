"""Audit trail and visitor analytics: who opened which screen, when, on what device, and what they did.

Every event is one Firestore document in `audit_events` (or a local JSON-lines file in tests and offline work).
`audit_visitors/{vid}` keeps one summary per visitor (first and last seen, counts, what they told us at sign-in).
The server keeps the recent events in memory (Cloud Run runs one instance), so the analytics screen costs no
Firestore reads when it refreshes; Firestore stays the record.

Privacy: visitors are anonymous ids made in the browser. IP addresses are cut to the first two parts, phone
numbers are masked to the last two digits before anything is stored, and nothing is sent to other services.

Event kinds:
  view      a screen opened (path, referrer, screen size, language, time zone, theme)
  leave     a screen closed (time spent on it)
  identify  the visitor signed in or onboarded (masked phone, role, business name)
  action    a change made through the API (desk tool, approval, phone call, proof photo, reset, ...)
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import uuid
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any

from . import config

log = logging.getLogger("toli.audit")
EVENTS = "audit_events"
VISITORS = "audit_visitors"
KEEP_DAYS = 30  # analytics window held in memory
STORE_DAYS = 90  # Firestore TTL policy on audit_events.expireAt
MAX_EVENTS = 60000
IST = timezone(timedelta(hours=5, minutes=30))
BOT = re.compile(r"bot|crawl|spider|slurp|curl|wget|python|httpx|go-http|headless|lighthouse|preview|monitor|uptime|axios|node-fetch", re.I)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(d: datetime) -> str:
    return d.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _parse(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


# ---------------------------------------------------------------- what the request tells us
def device_of(ua: str) -> dict:
    ua = ua or ""
    if re.search(r"iPad|Tablet", ua) or ("Android" in ua and "Mobile" not in ua):
        kind = "Tablet"
    elif re.search(r"Mobi|iPhone|Android", ua):
        kind = "Phone"
    else:
        kind = "Desktop"
    os_ = next((n for p, n in ((r"Windows", "Windows"), (r"iPhone|iPad|iOS", "iOS"), (r"Android", "Android"), (r"Mac OS X|Macintosh", "macOS"),
                               (r"CrOS", "ChromeOS"), (r"Linux", "Linux")) if re.search(p, ua)), "Other")
    br = next((n for p, n in ((r"Edg/", "Edge"), (r"OPR/|Opera", "Opera"), (r"SamsungBrowser", "Samsung Internet"), (r"Firefox/|FxiOS", "Firefox"),
                              (r"Chrome/|CriOS", "Chrome"), (r"Safari/", "Safari")) if re.search(p, ua)), "Other")
    return {"device": kind, "os": os_, "browser": br, "bot": bool(BOT.search(ua)) or not ua}


def mask_ip(ip: str) -> str:
    ip = (ip or "").split(",")[0].strip()
    if not ip:
        return ""
    if ":" in ip and "." not in ip:  # IPv6: keep the first two groups
        parts = ip.split(":")
        return ":".join(parts[:2]) + ":…"
    parts = ip.split(".")
    return ".".join(parts[:2] + ["x", "x"]) if len(parts) == 4 else ""


def mask_phone(p: str) -> str:
    d = re.sub(r"\D", "", p or "")
    return f"+91 ••••• •••{d[-2:]}" if len(d) >= 10 else ""


def clean(s: Any, n: int = 120) -> str:
    return re.sub(r"[\x00-\x1f]", " ", str(s or ""))[:n]


def ref_host(ref: str) -> str:
    m = re.match(r"https?://([^/]+)", ref or "")
    return m.group(1).removeprefix("www.") if m else ""


# ---------------------------------------------------------------- storage
class _Local:
    name = "json"

    def __init__(self) -> None:
        self.file = os.path.join(config.DATA_DIR, "audit.jsonl")

    def load(self, since: datetime) -> list[dict]:
        out = []
        try:
            with open(self.file, encoding="utf8") as f:
                for line in f:
                    try:
                        e = json.loads(line)
                    except ValueError:
                        continue
                    if e.get("at", "") >= _iso(since):
                        out.append(e)
        except OSError:
            pass
        return out

    def add(self, e: dict, visitor: dict) -> None:
        os.makedirs(os.path.dirname(self.file), exist_ok=True)
        with open(self.file, "a", encoding="utf8") as f:
            f.write(json.dumps(e, ensure_ascii=False) + "\n")

    def clear(self) -> None:
        try:
            os.remove(self.file)
        except OSError:
            pass


class _Firestore:
    name = "firestore"

    def __init__(self) -> None:
        from .desk import persist

        self.db = persist.store().db

    def load(self, since: datetime) -> list[dict]:
        q = self.db.collection(EVENTS).where("at", ">=", _iso(since)).order_by("at").limit(MAX_EVENTS)
        out = []
        for d in q.stream():
            e = d.to_dict()
            e.pop("expireAt", None)
            out.append(e)
        return out

    def add(self, e: dict, visitor: dict) -> None:
        from google.cloud import firestore

        batch = self.db.batch()
        batch.set(self.db.collection(EVENTS).document(e["id"]), {**e, "expireAt": _now() + timedelta(days=STORE_DAYS)})  # Firestore TTL deletes it
        if e.get("vid"):
            v = {k: x for k, x in visitor.items() if x not in (None, "")}
            v["lastSeen"] = e["at"]
            v["events"] = firestore.Increment(1)
            if e["kind"] == "view":
                v["views"] = firestore.Increment(1)
            if e["kind"] == "action":
                v["actions"] = firestore.Increment(1)
            batch.set(self.db.collection(VISITORS).document(e["vid"]), v, merge=True)
        batch.commit()


def _backend() -> _Local | _Firestore:
    name = os.environ.get("TOLI_AUDIT_STORE") or os.environ.get("TOLI_DESK_STORE") or os.environ.get("TOLI_STORE") or "json"
    if name == "firestore":
        try:
            return _Firestore()
        except Exception as e:  # pragma: no cover - falls back so the app still runs
            log.warning("audit: Firestore unavailable (%s); using the local file", e)
    return _Local()


_lock = threading.Lock()
_events: list[dict] | None = None
_store: _Local | _Firestore | None = None


def _ensure() -> list[dict]:
    global _events, _store
    if _events is None:
        with _lock:
            if _events is None:
                _store = _backend()
                try:
                    _events = _store.load(_now() - timedelta(days=KEEP_DAYS))
                except Exception as e:  # pragma: no cover
                    log.warning("audit: load failed: %s", e)
                    _events = []
    return _events


def storage() -> str:
    _ensure()
    return _store.name if _store else "json"


def record(kind: str, *, vid: str = "", sid: str = "", path: str = "", ua: str = "", ip: str = "", detail: str = "",
           extra: dict | None = None) -> dict:
    """Store one event. Called from the request path in a worker thread, so it never slows a screen down."""
    events = _ensure()
    d = device_of(ua)
    e: dict[str, Any] = {
        "id": f"{_now().strftime('%Y%m%d%H%M%S%f')}-{uuid.uuid4().hex[:6]}", "at": _iso(_now()), "kind": kind,
        "vid": clean(vid, 40), "sid": clean(sid, 40), "path": clean(path, 160), "detail": clean(detail, 300),
        "ip": mask_ip(ip), **d,
    }
    for k, v in (extra or {}).items():
        if v not in (None, ""):
            e[k] = clean(v, 160) if isinstance(v, str) else v
    visitor = {"vid": e["vid"], "device": d["device"], "os": d["os"], "browser": d["browser"], "bot": d["bot"], "ip": e["ip"],
               "phone": e.get("phone", ""), "role": e.get("role", ""), "business": e.get("business", ""), "lang": e.get("lang", ""), "tz": e.get("tz", "")}
    with _lock:
        events.append(e)
        cut = _iso(_now() - timedelta(days=KEEP_DAYS))
        if len(events) > MAX_EVENTS or (events and events[0]["at"] < cut):
            events[:] = [x for x in events[-MAX_EVENTS:] if x["at"] >= cut]
    try:
        _store.add(e, visitor)  # type: ignore[union-attr]
    except Exception as ex:  # the screen must never fail because the audit write did
        log.warning("audit: write failed: %s", ex)
    return e


def reset_cache() -> None:
    """Tests: forget the in-memory events and the local file."""
    global _events, _store
    with _lock:
        if _store is None:
            _store = _backend()
        if isinstance(_store, _Local):
            _store.clear()
        _events = None
        _store = None


# ---------------------------------------------------------------- what a POST did, in words
ACTION = [
    (r"^/api/desk/tools/([a-z_]+)$", "tool"), (r"^/api/desk/approvals/", "Decided an approval"), (r"^/api/desk/agent$", "Talked to the Toli agent"),
    (r"^/api/desk/proof$", "Uploaded a delivery photo"), (r"^/api/desk/reset$", "Reset the demo desk"), (r"^/api/phone/call$", "Rang a seller's phone"),
    (r"^/api/phone/plivo/", "Phone provider update (Plivo)"), (r"^/api/phone/exotel/", "Phone provider update (Exotel)"),
    (r"^/api/voice/transcribe$", "Spoke to Toli (voice)"), (r"^/api/tts$", "Toli spoke back"), (r"^/api/wants/parse$", "Described a need"),
    (r"^/api/xray$", "Checked a quote (X-ray)"), (r"^/api/agent$", "Talked to the agent (legacy)"), (r"^/api/payments/", "Payment step"),
    (r"^/api/demo/reset$", "Reset the legacy demo"),
]


def action_label(path: str) -> str:
    for pat, label in ACTION:
        m = re.match(pat, path)
        if m:
            return ("Desk step: " + m.group(1).replace("_", " ")) if label == "tool" else label
    return path


def tracked(method: str, path: str) -> bool:
    return method in ("POST", "PUT", "PATCH", "DELETE") and path.startswith("/api/") and not path.startswith("/api/audit")


# ---------------------------------------------------------------- analytics
FUNNEL = [("Need", "/app/need"), ("Pool", "/app/pool"), ("Bargain", "/app/call"), ("Offers", "/app/offers"), ("Approve", "/app/approve"),
          ("Pay", "/app/pay"), ("Deliver", "/app/track"), ("Proof", "/app/proof"), ("Paid", "/app/paid")]
AREAS = [("Website", ("/", "/how", "/sellers", "/pricing")), ("Sign-in", ("/signin", "/start")), ("Buyer app", ("/app",)),
         ("Seller app", ("/seller",)), ("How the AI works", ("/ai",)), ("Ops and audit", ("/ops",))]


def area_of(path: str) -> str:
    for name, pre in AREAS:
        if any(path == p or (p != "/" and path.startswith(p + "/")) for p in pre):
            return name
    return "Other"


def _pct(xs: list[float], q: float) -> float | None:
    if not xs:
        return None
    s = sorted(xs)
    return s[min(len(s) - 1, int(round(q * (len(s) - 1))))]


def _top(c: Counter, n: int = 8) -> list[dict]:
    rows = [{"k": k or "(none)", "n": v} for k, v in c.most_common()]
    if len(rows) > n:
        rows = rows[: n - 1] + [{"k": "Other", "n": sum(r["n"] for r in rows[n - 1:])}]
    return rows


def summary(days: int = 14, bots: bool = False) -> dict:
    days = max(1, min(KEEP_DAYS, days))
    since = _now() - timedelta(days=days)
    with _lock:
        evs = [e for e in _ensure() if e["at"] >= _iso(since)]
    bot_n = len({e["vid"] or e["ip"] for e in evs if e.get("bot")})
    if not bots:
        evs = [e for e in evs if not e.get("bot")]
    views = [e for e in evs if e["kind"] == "view"]
    leaves = [e for e in evs if e["kind"] == "leave" and isinstance(e.get("ms"), (int, float)) and 0 < e["ms"] < 3 * 3600 * 1000]
    actions = [e for e in evs if e["kind"] == "action"]

    # sessions
    sess: dict[str, list[dict]] = defaultdict(list)
    for e in evs:
        if e.get("sid"):
            sess[e["sid"]].append(e)
    lengths, bounces = [], 0
    for s in sess.values():
        a, b = _parse(s[0]["at"]), _parse(s[-1]["at"])
        last_leave = max((x.get("ms", 0) for x in s if x["kind"] == "leave" and x["at"] == s[-1]["at"]), default=0)
        lengths.append((b - a).total_seconds() + (last_leave or 0) / 1000)
        if sum(1 for x in s if x["kind"] == "view") <= 1:
            bounces += 1

    # visitors
    first_seen_all: dict[str, str] = {}
    with _lock:
        for e in _ensure():
            if e.get("vid"):
                first_seen_all.setdefault(e["vid"], e["at"])
    vis: dict[str, dict] = {}
    for e in evs:
        v = e.get("vid")
        if not v:
            continue
        r = vis.setdefault(v, {"vid": v, "tag": "V-" + v[:5].upper(), "firstSeen": first_seen_all.get(v, e["at"]), "lastSeen": e["at"], "views": 0, "actions": 0,
                               "sessions": set(), "device": e["device"], "os": e["os"], "browser": e["browser"], "ip": e.get("ip", ""), "lastPath": "",
                               "phone": "", "role": "", "business": "", "lang": "", "tz": ""})
        r["lastSeen"] = e["at"]
        if e.get("sid"):
            r["sessions"].add(e["sid"])
        if e["kind"] == "view":
            r["views"] += 1
            r["lastPath"] = e["path"]
            r["lang"] = e.get("lang") or r["lang"]
            r["tz"] = e.get("tz") or r["tz"]
        if e["kind"] == "action":
            r["actions"] += 1
        for k in ("phone", "role", "business"):
            if e.get(k):
                r[k] = e[k]
    visitors = sorted(vis.values(), key=lambda r: r["lastSeen"], reverse=True)
    for r in visitors:
        r["sessions"] = len(r["sessions"])
        r["returning"] = r["firstSeen"] < _iso(since)
    returning = sum(1 for r in visitors if r["sessions"] > 1 or r["returning"])

    # time series, in India time
    today = _now().astimezone(IST).date()
    day_keys = [(today - timedelta(days=i)).isoformat() for i in range(days - 1, -1, -1)]
    by_day = {k: {"views": 0, "visitors": set(), "actions": 0} for k in day_keys}
    by_hour = [0] * 24
    for e in evs:
        t = _parse(e["at"]).astimezone(IST)
        d = by_day.get(t.date().isoformat())
        if d is None:
            continue
        if e["kind"] == "view":
            d["views"] += 1
            by_hour[t.hour] += 1
            if e.get("vid"):
                d["visitors"].add(e["vid"])
        elif e["kind"] == "action":
            d["actions"] += 1

    # pages
    page_views: Counter = Counter(e["path"] for e in views)
    page_vis: dict[str, set] = defaultdict(set)
    for e in views:
        page_vis[e["path"]].add(e.get("vid"))
    page_ms: dict[str, list[float]] = defaultdict(list)
    for e in leaves:
        page_ms[e["path"]].append(e["ms"])
    pages = [{"path": p, "area": area_of(p), "views": n, "visitors": len(page_vis[p]),
              "medianSec": round(_pct(page_ms[p], 0.5) / 1000, 1) if page_ms[p] else None} for p, n in page_views.most_common(25)]
    area_c: Counter = Counter(area_of(e["path"]) for e in views)

    # journey funnel: sessions that reached each step
    sess_paths = {sid: {x["path"] for x in s if x["kind"] == "view"} for sid, s in sess.items()}
    funnel = [{"step": name, "path": p, "sessions": sum(1 for ps in sess_paths.values() if p in ps)} for name, p in FUNNEL]

    act_c: Counter = Counter(e["detail"] for e in actions)
    act_ms = [e["ms"] for e in actions if isinstance(e.get("ms"), (int, float))]
    errors = sum(1 for e in actions if (e.get("status") or 200) >= 400)

    return {
        "storage": storage(), "days": days, "since": _iso(since), "tz": "Asia/Kolkata", "botsHidden": 0 if bots else bot_n,
        "kpi": {
            "visitors": len(visitors), "newVisitors": len(visitors) - returning, "returning": returning, "sessions": len(sess),
            "views": len(views), "viewsPerSession": round(len(views) / len(sess), 1) if sess else 0,
            "medianSessionSec": round(_pct(lengths, 0.5) or 0), "bounceRate": round(100 * bounces / len(sess)) if sess else 0,
            "actions": len(actions), "actionErrors": errors, "actionP50": _pct(act_ms, 0.5), "actionP95": _pct(act_ms, 0.95),
            "signIns": len({e["vid"] for e in evs if e["kind"] == "identify" and e.get("vid")}),
        },
        "byDay": [{"day": k, "views": by_day[k]["views"], "visitors": len(by_day[k]["visitors"]), "actions": by_day[k]["actions"]} for k in day_keys],
        "byHour": by_hour,
        "pages": pages,
        "areas": _top(area_c, 7),
        "funnel": funnel,
        "devices": _top(Counter(e["device"] for e in views)),
        "browsers": _top(Counter(e["browser"] for e in views)),
        "os": _top(Counter(e["os"] for e in views)),
        "languages": _top(Counter(e.get("lang", "") for e in views)),
        "referrers": _top(Counter(ref_host(e.get("ref", "")) or "Direct" for e in views)),
        "themes": _top(Counter(e.get("theme", "") for e in views)),
        "screens": _top(Counter(e.get("screen", "") for e in views), 6),
        "actionsByType": _top(act_c, 10),
        "visitors": visitors[:100],
    }


def events(limit: int = 200, kind: str = "", vid: str = "", bots: bool = False, before: str = "") -> list[dict]:
    with _lock:
        evs = list(_ensure())
    out = []
    for e in reversed(evs):
        if before and e["at"] >= before:
            continue
        if kind and e["kind"] != kind:
            continue
        if vid and e.get("vid") != vid:
            continue
        if not bots and e.get("bot"):
            continue
        out.append(e)
        if len(out) >= limit:
            break
    return out


CSV_COLS = ["at", "kind", "vid", "sid", "path", "detail", "status", "ms", "device", "os", "browser", "ip", "lang", "tz", "screen", "theme", "ref", "phone", "role", "business", "bot"]


def csv_text(days: int = 30) -> str:
    import csv
    import io

    since = _iso(_now() - timedelta(days=days))
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(CSV_COLS)
    with _lock:
        rows = [e for e in _ensure() if e["at"] >= since]
    for e in rows:
        w.writerow([e.get(c, "") for c in CSV_COLS])
    return buf.getvalue()
