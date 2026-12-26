"""Rules that assign categories to entries."""

import json
from dataclasses import dataclass, replace

from tinyledger.model import Entry
from tinyledger.money import parse_amount

REQUIRED = ("category", "contains")
OPTIONAL = ("min", "max")


class RulesError(ValueError):
    """The rules file was refused."""


@dataclass(frozen=True)
class Rule:
    category: str
    contains: str
    min_cents: int | None = None
    max_cents: int | None = None

    def matches(self, entry: Entry) -> bool:
        if self.contains.casefold() not in entry.description.casefold():
            return False
        size = abs(entry.cents)
        if self.min_cents is not None and size < self.min_cents:
            return False
        return self.max_cents is None or size <= self.max_cents


def _limit(raw: dict, key: str) -> int | None:
    if key not in raw:
        return None
    if not isinstance(raw[key], str):
        raise ValueError(f"{key} must be a text such as \"100.00\"")
    return parse_amount(raw[key])


def _rule(raw: object) -> Rule:
    if not isinstance(raw, dict):
        raise ValueError("must be an object")
    unknown = sorted(set(raw) - {*REQUIRED, *OPTIONAL})
    if unknown:
        raise ValueError(f"unknown key {unknown[0]!r}")
    for key in REQUIRED:
        if not isinstance(raw.get(key), str) or not raw[key].strip():
            raise ValueError(f"{key} is required")
    low, high = _limit(raw, "min"), _limit(raw, "max")
    if low is not None and high is not None and low > high:
        raise ValueError("min is above max")
    return Rule(raw["category"].strip(), raw["contains"].strip(), low, high)


def load_rules(text: str) -> list[Rule]:
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise RulesError(f"rules file is not valid JSON: {exc}") from None
    if not isinstance(data, list):
        raise RulesError("rules file must be a JSON list")
    rules = []
    for number, raw in enumerate(data, start=1):
        try:
            rules.append(_rule(raw))
        except ValueError as exc:
            raise RulesError(f"rule {number}: {exc}") from None
    return rules


def apply_rules(entries: list[Entry], rules: list[Rule], overwrite: bool = False) -> tuple[list[Entry], int]:
    """All entries, in the same order, and how many changed category."""
    result = []
    changed = 0
    for entry in entries:
        rule = None
        if overwrite or not entry.category:
            rule = next((r for r in rules if r.matches(entry)), None)
        if rule is not None and rule.category != entry.category:
            entry = replace(entry, category=rule.category)
            changed += 1
        result.append(entry)
    return result, changed
