import json
from datetime import date

import pytest

from tinyledger.model import Entry
from tinyledger.rules import Rule, RulesError, apply_rules, load_rules


def entry(description, cents=-1000, category=""):
    return Entry(date(2026, 3, 2), description, cents, category)


def test_load_rules():
    text = json.dumps([{"category": "a", "contains": "x", "min": "1", "max": "2.50"}, {"category": "b", "contains": "y"}])
    assert load_rules(text) == [Rule("a", "x", 100, 250), Rule("b", "y")]


def test_match_ignores_case_and_first_rule_wins():
    rules = [Rule("transport", "UBER"), Rule("food", "uber eats")]
    assert apply_rules([entry("Uber Eats 12"), entry("Rent")], rules) == (
        [entry("Uber Eats 12", category="transport"), entry("Rent")],
        1,
    )


@pytest.mark.parametrize(
    ("cents", "expected"),
    [(-999, ""), (-1000, "c"), (1500, "c"), (-2000, "c"), (-2001, "")],
)
def test_limits_are_inclusive_and_ignore_the_sign(cents, expected):
    [result], _ = apply_rules([entry("shop", cents)], [Rule("c", "shop", 1000, 2000)])
    assert result.category == expected


def test_one_limit_alone():
    entries = [entry("shop", -100), entry("shop", -900)]
    assert [e.category for e in apply_rules(entries, [Rule("c", "shop", min_cents=500)])[0]] == ["", "c"]
    assert [e.category for e in apply_rules(entries, [Rule("c", "shop", max_cents=500)])[0]] == ["c", ""]


def test_existing_category_is_kept_unless_overwriting():
    entries = [entry("shop", category="old"), entry("shop", category="c")]
    rules = [Rule("c", "shop")]
    assert apply_rules(entries, rules) == (entries, 0)
    assert apply_rules(entries, rules, overwrite=True) == ([entries[1], entries[1]], 1)


@pytest.mark.parametrize("text", ["{", "{}", '"x"'])
def test_file_that_is_not_a_list(text):
    with pytest.raises(RulesError):
        load_rules(text)


@pytest.mark.parametrize(
    "bad",
    [
        "x",
        {"category": "c"},
        {"category": " ", "contains": "x"},
        {"category": "c", "contains": "x", "other": 1},
        {"category": "c", "contains": "x", "min": "abc"},
        {"category": "c", "contains": "x", "max": 10},
        {"category": "c", "contains": "x", "min": "2", "max": "1"},
    ],
)
def test_bad_rule_is_named_by_position(bad):
    with pytest.raises(RulesError, match="^rule 2: "):
        load_rules(json.dumps([{"category": "c", "contains": "x"}, bad]))
