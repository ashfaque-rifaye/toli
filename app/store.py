"""Storage with two interchangeable backends:
  * "json"      — local file for development (default);
  * "firestore" — Google Cloud Firestore (Native mode) in production: collections `wants`, `offers`, `blocks`.
Pick with TOLI_STORE. Firestore uses the same identity as Gemini on Vertex (ADC / Cloud Run service account)."""

from __future__ import annotations

import json
import os
import threading
import uuid
from datetime import datetime, timezone
from typing import Any

from . import config, identity, seed
from .models import Offer, OfferInput, Want, WantDraft
from .pools import Pool, build_pools, want_key

BACKEND = os.environ.get("TOLI_STORE", "json")
_FILE = os.path.join(config.DATA_DIR, "db.json")
_lock = threading.Lock()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _seed() -> dict[str, list[dict]]:
    return {"wants": [w.model_dump() for w in seed.wants()], "offers": [o.model_dump() for o in seed.offers()], "blocks": [], "negotiations": []}


class _Json:
    def _load(self) -> dict:
        try:
            with open(_FILE, encoding="utf-8") as f:
                db = json.load(f)
                db.setdefault("blocks", [])
                db.setdefault("negotiations", [])
                return db
        except FileNotFoundError:
            return _seed()

    def _save(self, db: dict) -> None:
        os.makedirs(config.DATA_DIR, exist_ok=True)
        tmp = _FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(db, f, ensure_ascii=False, indent=1)
        os.replace(tmp, _FILE)

    def all(self, coll: str) -> list[dict]:
        return self._load()[coll]

    def add(self, coll: str, doc: dict) -> None:
        with _lock:
            db = self._load()
            db[coll].append(doc)
            self._save(db)

    def put(self, coll: str, doc: dict) -> None:
        """Insert or replace by id."""
        with _lock:
            db = self._load()
            db[coll] = [d for d in db[coll] if d.get("id") != doc["id"]] + [doc]
            self._save(db)

    def reset(self) -> None:
        with _lock:
            self._save(_seed())


class _Firestore:
    def __init__(self) -> None:
        from google.cloud import firestore

        self.db = firestore.Client(project=config.PROJECT, credentials=identity.credentials())

    def all(self, coll: str) -> list[dict]:
        docs = [d.to_dict() for d in self.db.collection(coll).stream()]
        if not docs and coll in ("wants", "offers") and not self.db.collection("meta").document("seeded").get().exists:
            self.reset()
            docs = [d.to_dict() for d in self.db.collection(coll).stream()]
        return docs

    def add(self, coll: str, doc: dict) -> None:
        self.db.collection(coll).document(doc["id"]).set(doc)

    def put(self, coll: str, doc: dict) -> None:
        self.db.collection(coll).document(doc["id"]).set(doc)

    def reset(self) -> None:
        for coll in ("wants", "offers", "blocks", "negotiations"):
            for d in self.db.collection(coll).stream():
                d.reference.delete()
        for coll, docs in _seed().items():
            for doc in docs:
                self.db.collection(coll).document(doc["id"]).set(doc)
        self.db.collection("meta").document("seeded").set({"at": _now()})


_backend: Any = None


def backend():
    global _backend
    if _backend is None:
        _backend = _Firestore() if BACKEND == "firestore" else _Json()
    return _backend


# ---- Public API (unchanged for callers) ----------------------------------------------------------


def list_wants() -> list[Want]:
    return [Want(**w) for w in backend().all("wants")]


def add_want(draft: WantDraft, buyer_name: str, committed: bool) -> Want:
    want = Want(**draft.model_dump(), id=f"want_{uuid.uuid4().hex[:8]}", buyerName=buyer_name, committed=committed, createdAt=_now())
    backend().add("wants", want.model_dump())
    return want


def list_pools() -> list[Pool]:
    return build_pools(list_wants(), config.POOL_MIN_MEMBERS)


def pool_with_members(pool_id: str) -> tuple[Pool | None, list[Want]]:
    wants = list_wants()
    pool = next((p for p in build_pools(wants, config.POOL_MIN_MEMBERS) if p.id == pool_id), None)
    return pool, [w for w in wants if want_key(w) == pool_id]


def list_offers(pool_id: str) -> list[Offer]:
    return [Offer(**o) for o in backend().all("offers") if o["poolId"] == pool_id]


def add_offer(data: OfferInput) -> Offer:
    offer = Offer(**data.model_dump(), id=f"offer_{uuid.uuid4().hex[:8]}", submittedAt=_now())
    backend().add("offers", offer.model_dump())
    return offer


def add_block(block: dict) -> dict:
    block = {"id": f"blk_{uuid.uuid4().hex[:10]}", "createdAt": _now(), **block}
    backend().add("blocks", block)
    return block


def list_blocks() -> list[dict]:
    return backend().all("blocks")


def replace_offer(offer: Offer) -> Offer:
    backend().put("offers", offer.model_dump())
    return offer


def add_negotiation(doc: dict) -> None:
    backend().add("negotiations", doc)


def list_negotiations(pool_id: str) -> list[dict]:
    return [n for n in backend().all("negotiations") if n.get("poolId") == pool_id]


def reset() -> None:
    backend().reset()
