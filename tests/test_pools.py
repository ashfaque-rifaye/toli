from datetime import date

from app import seed
from app.pools import build_pools, dealer_view, pool_key, rank_offers

WANTS = [w for w in seed.wants() if w.city == "Pune"]
POOLS = build_pools(WANTS, 5)
CRETA = next(p for p in POOLS if p.model == "Creta")


def test_groups_by_city_car_powertrain():
    assert len(build_pools(seed.wants(), 5)) == 9 and len(POOLS) == 2
    assert (CRETA.members, CRETA.committed, CRETA.ready) == (8, 6, True)
    assert not next(p for p in POOLS if p.model == "Nexon").ready


def test_earliest_deadline_wins():
    assert CRETA.deliveryBy == "2027-01-15"


def test_pool_key_normalises():
    assert pool_key(" pune", "HYUNDAI", "creta", "petrol", "automatic") == CRETA.id


def test_dealer_view_never_exposes_ceilings():
    v = dealer_view(CRETA).model_dump_json()
    assert "ceiling" not in v.lower()
    for w in WANTS:
        if w.ceilingOnRoad:
            assert str(int(w.ceilingOnRoad)) not in v


RANKED = rank_offers([o for o in seed.offers() if o.poolId == CRETA.id], CRETA, [w for w in WANTS if w.model == "Creta"], date(2026, 11, 11))


def test_deadline_first_then_cheapest():
    meeting = [r for r in RANKED if r.meetsDeadline]
    assert RANKED[: len(meeting)] == meeting
    assert [r.trueOnRoad for r in meeting] == sorted(r.trueOnRoad for r in meeting)


def test_bundled_addons_excluded_but_reported():
    assert next(r for r in RANKED if r.offer.id == "seed_offer_a").addOnsIncluded == 18000


def test_old_stock_flagged():
    assert next(r for r in RANKED if r.offer.id == "seed_offer_b").monthsOld == 8


def test_only_committed_members_whose_ceiling_fits():
    assert all(r.eligibleMembers <= 6 for r in RANKED)
