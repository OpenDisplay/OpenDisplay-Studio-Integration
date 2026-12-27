"""
Validate what depends on an entity in the `bindings` of an element, without a template.

A binding shows the value of the entity in a text, picks a color by its state, or shows
the element only in some states. The literal stays beside it, and `bound_values.py`
turns it into a plain value whenever the dashboard is drawn.
"""

from __future__ import annotations

from collections.abc import Callable, Collection, Mapping
from dataclasses import dataclass
from typing import Any, Final

from .primitives import PrimitiveRegistry, entity_id
from .validation import color, decimal, fail, string

type Binding = dict[str, Any]

BINDINGS: Final = "bindings"
# Every kind of element can be shown or hidden.
VISIBLE: Final = "visible"
ENTITY_KIND: Final = "entity"
# The color of the first rule that fits the state, or else the literal.
RULES_KIND: Final = "rules"
# Shown only while the state fits.
CONDITION_KIND: Final = "condition"
# Decimals and unit as the entity has them.
AS_REPORTED: Final = "auto"
NO_UNIT: Final = "none"
MAX_PART_LENGTH: Final = 100
MAX_DECIMALS: Final = 3
MAX_KIND_LENGTH: Final = 64
MAX_COLOR_RULES: Final = 4
# The longest state that Home Assistant has.
MAX_STATE_LENGTH: Final = 255
# JavaScript and Python have the same whole numbers up to here.
MAX_LIMIT: Final = 10**15

# How a state is compared: as a number with a limit, or as it is with a word.
ABOVE: Final = "above"
BELOW: Final = "below"
EQUAL: Final = "equal"
NOT_EQUAL: Final = "not_equal"
_COMPARED_WITH_NUMBER: Final = (ABOVE, BELOW)
_COMPARED_WITH_STATE: Final = (EQUAL, NOT_EQUAL)


@dataclass(frozen=True, slots=True)
class BindableField:
    """What a field can have in the `bindings` of its element."""

    kind: str
    # A color can be none, as the fill of a shape.
    nullable: bool = False


def bindable_fields(
    primitives: PrimitiveRegistry, primitive_type: str | None = None
) -> dict[str, BindableField]:
    """Return the fields of an element, or of a primitive, that can have a binding."""
    fields = {VISIBLE: BindableField(CONDITION_KIND)}
    if primitive_type is not None:
        nullable = primitives.nullable_keys(primitive_type)
        for key in primitives.keys_of_shape(primitive_type, "color"):
            fields[key] = BindableField(RULES_KIND, key in nullable)
        for key in primitives.keys_with_entity_value(primitive_type):
            fields[key] = BindableField(ENTITY_KIND)
    return fields


def validate_bindings(
    value: dict[str, Any],
    allowed: Mapping[str, BindableField],
    expressed: Collection[str],
) -> dict[str, Binding]:
    """
    Return the bindings of an element, each as a copy with all its keys in one order.

    Only fields in `allowed` can have one, and none that has a template (`expressed`).
    """
    raw = value.get(BINDINGS, {})
    if not isinstance(raw, dict):
        fail(f"{BINDINGS} must be an object")
    result: dict[str, Binding] = {}
    for key, binding in raw.items():
        name = f"{BINDINGS}.{key}"
        if key not in allowed:
            fail(f"{name} is not a field that can depend on an entity")
        if key in expressed:
            fail(f"{name}: a field has a template or a binding, not both")
        result[key] = _binding(binding, allowed[key], name)
    return result


def _binding(value: object, field: BindableField, name: str) -> Binding:
    if not isinstance(value, dict):
        fail(f"{name} must be an object")
    kind = value.get("kind")
    if not isinstance(kind, str) or kind not in _KINDS:
        text = string(kind, f"{name}.kind", MAX_KIND_LENGTH)
        fail(f'{name}.kind "{text}" is not one this version of Studio knows')
    if kind != field.kind:
        fail(f"{name}.kind must be {field.kind}")
    keys, read_settings = _KINDS[kind]
    _refuse_unknown(value, ("kind", "entity", *keys), name)
    entity = entity_id(value.get("entity"), f"{name}.entity")
    return {"kind": kind, "entity": entity, **read_settings(value, field, name)}


def _shown_value(value: Binding, _field: BindableField, name: str) -> Binding:
    return {
        "decimals": _decimals(value.get("decimals", AS_REPORTED), f"{name}.decimals"),
        "unit": _unit(value.get("unit", AS_REPORTED), f"{name}.unit"),
        "before": _part(value.get("before", ""), f"{name}.before"),
        "after": _part(value.get("after", ""), f"{name}.after"),
    }


def _color_rules(value: Binding, field: BindableField, name: str) -> Binding:
    rules = value.get("rules")
    if not isinstance(rules, list) or not 1 <= len(rules) <= MAX_COLOR_RULES:
        fail(f"{name}.rules must be a list of 1 to {MAX_COLOR_RULES} rules")
    return {
        "rules": [
            _color_rule(rule, field, f"{name}.rules[{index}]")
            for index, rule in enumerate(rules)
        ]
    }


def _color_rule(value: object, field: BindableField, name: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        fail(f"{name} must be an object")
    _refuse_unknown(value, ("is", "value", "color"), name)
    if "color" not in value:
        fail(f"{name}.color is missing")
    chosen = color(value["color"], f"{name}.color", allow_none=field.nullable)
    return {**_comparison(value, name), "color": chosen}


def _condition(value: Binding, _field: BindableField, name: str) -> Binding:
    name = f"{name}.when"
    when = value.get("when")
    if not isinstance(when, dict):
        fail(f"{name} must be an object")
    _refuse_unknown(when, ("is", "value"), name)
    return {"when": _comparison(when, name)}


def _comparison(value: dict[str, Any], name: str) -> dict[str, Any]:
    comparison = value.get("is")
    compared = value.get("value")
    if comparison in _COMPARED_WITH_STATE:
        state = _text(compared, f"{name}.value", MAX_STATE_LENGTH)
        return {"is": comparison, "value": state}
    if comparison not in _COMPARED_WITH_NUMBER:
        fail(f"{name}.is must be {ABOVE}, {BELOW}, {EQUAL} or {NOT_EQUAL}")
    limit = decimal(compared, f"{name}.value", -MAX_LIMIT, MAX_LIMIT)
    return {"is": comparison, "value": limit}


def _refuse_unknown(value: dict[str, Any], known: Collection[str], name: str) -> None:
    for key in value:
        if key not in known:
            fail(f"{name}.{key} is not a field")


def _decimals(value: object, name: str) -> str | int:
    if value == AS_REPORTED:
        return AS_REPORTED
    is_whole = isinstance(value, int) and not isinstance(value, bool)
    if not is_whole or value not in range(MAX_DECIMALS + 1):
        fail(f"{name} must be auto or a whole number from 0 to {MAX_DECIMALS}")
    assert isinstance(value, int)
    return value


def _unit(value: object, name: str) -> str | dict[str, str]:
    if isinstance(value, str) and value in {AS_REPORTED, NO_UNIT}:
        return value
    if not isinstance(value, dict):
        fail(f"{name} must be auto, none or an object with a text")
    _refuse_unknown(value, ("text",), name)
    return {"text": _part(value.get("text"), f"{name}.text")}


def _part(value: object, name: str) -> str:
    """Return a text around a value, whose spaces keep it apart from the value."""
    return _text(value, name, MAX_PART_LENGTH)


def _text(value: object, name: str, maximum: int) -> str:
    """Return a text exactly as written, which can be empty."""
    if not isinstance(value, str):
        fail(f"{name} must be a string")
    if len(value) > maximum:
        fail(f"{name} must contain at most {maximum} characters")
    if "\0" in value:
        fail(f"{name} must not contain a NUL character")
    return value


type _ReadSettings = Callable[[Binding, BindableField, str], Binding]

# The keys of each kind beside `kind` and `entity`, and what reads them.
_KINDS: Final[dict[str, tuple[tuple[str, ...], _ReadSettings]]] = {
    ENTITY_KIND: (("decimals", "unit", "before", "after"), _shown_value),
    RULES_KIND: (("rules",), _color_rules),
    CONDITION_KIND: (("when",), _condition),
}
