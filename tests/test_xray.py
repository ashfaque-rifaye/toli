from app.xray import SAMPLE_QUOTE, analyse, inr

r = analyse(SAMPLE_QUOTE, "sample")


def test_optional_addons_total():
    assert r.avoidable == 24500 + 14900 + 8500


def test_handling_is_questioned():
    assert r.toQuestion == 9500
    assert next(l for l in r.lines if l.category == "handling_logistics").verdict == "question"


def test_tcs_is_refundable_not_padding():
    assert r.refundable == 17450


def test_arithmetic_mismatch_detected_and_cleared():
    assert r.arithmeticMismatch == SAMPLE_QUOTE.quotedTotal - r.sumOfLines == 500
    fixed = analyse(SAMPLE_QUOTE.model_copy(update={"quotedTotal": r.sumOfLines}), "sample")
    assert fixed.arithmeticMismatch is None


def test_parts_add_up():
    assert r.avoidable + r.toQuestion + r.refundable + r.requiredTotal == r.sumOfLines


def test_indian_number_format():
    assert inr(2087400) == "₹20,87,400"
    assert inr(500) == "₹500"
    assert inr(-15000) == "-₹15,000"
