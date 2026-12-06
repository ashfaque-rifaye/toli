"""Where the Toli Desk keeps its state.

Two backends, picked with TOLI_DESK_STORE (defaults to TOLI_STORE, then "json"):
  * "json"      - one local file, data/desk.json, for tests and offline work;
  * "firestore" - Google Cloud Firestore (Native mode, asia-south1), as in the solution architecture.

Firestore layout, one document per business object so the console and BigQuery export read cleanly:
  desk_pools/{poolId}        a buying pool: buyers, quotes per seller, award, approval, order
  desk_orders/{orderId}      a placed order: price, shares, payment hold, photo proof
  desk_approvals/{id}        a human decision on an out-of-policy deal
  desk_log/{entryId}         every tool call: who (agent, person, code), what, how long
  desk_meta/state            stock per buyer, ledger, undo stack, id sequence

The engine keeps the state in memory and calls save() after each tool. save() writes only the documents
that changed, in one batch, so a tool call costs a handful of writes. Identity is ADC locally and the
Cloud Run service account in production, the same as Gemini on Vertex.
"""

from __future__ import annotations

import hashlib
import json
import os
from typing import Any

from .. import config

COLLS = {"pools": "desk_pools", "orders": "desk_orders", "approvals": "desk_approvals"}
LOG = "desk_log"
META = ("desk_meta", "state")
META_KEYS = ("stock", "ledger", "undo", "seq")


def backend_name() -> str:
    return os.environ.get("TOLI_DESK_STORE") or os.environ.get("TOLI_STORE") or "json"


def _h(doc: Any) -> str:
    return hashlib.sha1(json.dumps(doc, sort_keys=True, ensure_ascii=False, default=str).encode()).hexdigest()


class JsonStore:
    name = "json"

    def __init__(self) -> None:
        self.file = os.path.join(config.DATA_DIR, "desk.json")

    def load(self) -> dict | None:
        try:
            with open(self.file, encoding="utf8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return None

    def save(self, state: dict) -> None:
        os.makedirs(os.path.dirname(self.file), exist_ok=True)
        tmp = self.file + ".tmp"
        with open(tmp, "w", encoding="utf8") as f:
            json.dump(state, f, ensure_ascii=False, indent=1)
        os.replace(tmp, self.file)

    def clear(self) -> None:
        try:
            os.remove(self.file)
        except OSError:
            pass


class FirestoreStore:
    name = "firestore"

    def __init__(self) -> None:
        from google.cloud import firestore

        from .. import identity

        self.db = firestore.Client(project=config.PROJECT, credentials=identity.credentials(), database=os.environ.get("TOLI_FIRESTORE_DB", "(default)"))
        self._seen: dict[tuple[str, str], str] = {}  # (collection, id) -> hash of what Firestore holds

    def load(self) -> dict | None:
        state: dict[str, Any] = {}
        for key, coll in COLLS.items():
            state[key] = {}
            for d in self.db.collection(coll).stream():
                doc = d.to_dict()
                state[key][d.id] = doc
                self._seen[(coll, d.id)] = _h(doc)
        log = []
        for d in self.db.collection(LOG).stream():
            doc = d.to_dict()
            log.append(doc)
            self._seen[(LOG, d.id)] = _h(doc)
        log.sort(key=lambda e: (e.get("at", ""), e.get("id", "")))
        state["log"] = log
        meta = self.db.collection(META[0]).document(META[1]).get()
        if not meta.exists:
            return None
        m = meta.to_dict()
        self._seen[META] = _h(m)
        state.update({k: m.get(k) for k in META_KEYS})
        state["ledger"] = state["ledger"] or []
        state["undo"] = state["undo"] or []
        return state

    def save(self, state: dict) -> None:
        batch = self.db.batch()
        n = 0
        live: set[tuple[str, str]] = set()

        def put(coll: str, doc_id: str, doc: dict) -> None:
            nonlocal n
            k = (coll, doc_id)
            live.add(k)
            h = _h(doc)
            if self._seen.get(k) != h:
                batch.set(self.db.collection(coll).document(doc_id), doc)
                self._seen[k] = h
                n += 1

        for key, coll in COLLS.items():
            for doc_id, doc in state[key].items():
                put(coll, doc_id, doc)
        for e in state["log"]:
            put(LOG, e["id"], e)
        put(META[0], META[1], {k: state[k] for k in META_KEYS})
        for k in [k for k in self._seen if k not in live and k[0] in (*COLLS.values(), LOG)]:
            batch.delete(self.db.collection(k[0]).document(k[1]))
            del self._seen[k]
            n += 1
        if n:
            batch.commit()  # one batch holds up to 500 writes; a tool call makes a few

    def clear(self) -> None:
        for coll in (*COLLS.values(), LOG, META[0]):
            for d in self.db.collection(coll).stream():
                d.reference.delete()
        self._seen.clear()


_store: JsonStore | FirestoreStore | None = None


def store() -> JsonStore | FirestoreStore:
    global _store
    if _store is None:
        _store = FirestoreStore() if backend_name() == "firestore" else JsonStore()
    return _store


# ---- phone calls ---------------------------------------------------------------------------------------
# desk_calls/{callId}: provider, seller, pool, status timeline, transcript, per-turn latency, fallbacks used,
# line noise. Written while the call runs (a few writes per turn), read by the console and /api/metrics.

CALLS = "desk_calls"


class _MemCalls:
    def __init__(self) -> None:
        self.docs: dict[str, dict] = {}

    def put(self, doc: dict) -> None:
        self.docs[doc["id"]] = json.loads(json.dumps(doc, default=str))

    def get(self, call_id: str) -> dict | None:
        return self.docs.get(call_id)

    def recent(self, n: int = 20) -> list[dict]:
        return sorted(self.docs.values(), key=lambda d: d.get("createdAt", ""), reverse=True)[:n]

    def clear(self) -> None:
        self.docs.clear()


class _FsCalls:
    def __init__(self, db, name: str = CALLS) -> None:
        self.db = db
        self.name = name

    def put(self, doc: dict) -> None:
        self.db.collection(self.name).document(doc["id"]).set(json.loads(json.dumps(doc, default=str)))

    def get(self, call_id: str) -> dict | None:
        d = self.db.collection(self.name).document(call_id).get()
        return d.to_dict() if d.exists else None

    def recent(self, n: int = 20) -> list[dict]:
        from google.cloud import firestore

        q = self.db.collection(self.name).order_by("createdAt", direction=firestore.Query.DESCENDING).limit(n)
        return [d.to_dict() for d in q.stream()]

    def clear(self) -> None:
        for d in self.db.collection(self.name).stream():
            d.reference.delete()


_calls: _MemCalls | _FsCalls | None = None


def calls() -> _MemCalls | _FsCalls:
    global _calls
    if _calls is None:
        s = store()
        _calls = _FsCalls(s.db) if isinstance(s, FirestoreStore) else _MemCalls()
    return _calls


# ---- WhatsApp chats --------------------------------------------------------------------------------------
# desk_whatsapp/{chatId}: one buyer's WhatsApp thread with Toli (masked number, turns, message ids seen).
_chats: _MemCalls | _FsCalls | None = None


def chats() -> _MemCalls | _FsCalls:
    global _chats
    if _chats is None:
        s = store()
        _chats = _FsCalls(s.db, "desk_whatsapp") if isinstance(s, FirestoreStore) else _MemCalls()
    return _chats
