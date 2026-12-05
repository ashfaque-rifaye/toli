from app.catalog import CARS, CITIES
from app.fairprice import estimate


def test_every_car_and_city_estimates():
    for car in CARS:
        for city in CITIES:
            f = estimate(car.key, city)
            assert f.fairOnRoad < f.typicalQuote
            assert f.report.avoidable + f.report.toQuestion > 0


def test_ev_has_no_road_tax_in_maharashtra():
    f = estimate("nexon-ev", "Pune")
    assert f.roadTaxRate == 0.0


def test_karnataka_taxes_more_than_gujarat():
    assert estimate("creta", "Bengaluru").fairOnRoad > estimate("creta", "Ahmedabad").fairOnRoad
