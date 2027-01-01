"""Give the fields that depend on an entity without a template their value of now."""

from __future__ import annotations

from dataclasses import dataclass, field
from math import isfinite
from typing import TYPE_CHECKING, Any, Final

from .bindings import (
    ABOVE,
    AS_REPORTED,
    BINDINGS,
    EQUAL,
    NO_UNIT,
    NOT_EQUAL,
    RULES_KIND,
    VISIBLE,
    Binding,
)
from .data_providers.entity_state import EntityStateProvider
from .items import every_item
from .render_warnings import WarningCode, item_warning
from .sdk.readings import format_value, number_of

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .expressions import Resolution

# What the Inklets show for an entity without a value.
NO_VALUE: Final = "—"


@dataclass(slots=True)
class BoundValues:
    """The item tree with plain values instead of its bindings, and where they are."""

    # Still with the templates, but without `bindings`.
    items: list[dict[str, Any]]
    # The first field that reads each entity of an item, by the id of the item. The one
    # for the visibility comes before all others.
    fields: dict[str, dict[str, str]] = field(default_factory=dict)
    # Those of them that Home Assistant does not have.
    missing: set[str] = field(default_factory=set)


def bound_values(
    hass: HomeAssistant, items: list[dict[str, Any]], language: str
) -> BoundValues:
    """
    Return the tree with a plain value in every field with a binding.

    All states are read now, without waiting, so the layout, the picture and the Code
    view show the same. Nothing is read for what the user or a condition has hidden.
    This is the only place that reads a state for a binding. `without_values_of_home`
    stands in for it where no state may be read.
    """
    bound = BoundValues(items=items)
    if any(item.get(BINDINGS) for item in every_item(items)):
        reader = _Reader(hass, language, bound)
        bound.items = [reader.item(item) for item in items]
    return bound


def note_bound_values(resolution: Resolution, bound: BoundValues) -> None:
    """
    Add the entities that decide what is shown to what a picture depends on.

    Each element warns once of one that is missing. `resolution` has the values of the
    templates. What is hidden is left out: nobody sees it, so it must not wake a
    display. Only the condition that hides an element counts, because it can show it
    again.
    """
    if bound.fields:
        _note(resolution.items, resolution, bound)


def _note(
    items: list[dict[str, Any]], resolution: Resolution, bound: BoundValues
) -> None:
    for item in items:
        for entity, key in bound.fields.get(item["id"], {}).items():
            if item["hidden"] and key != VISIBLE:
                continue
            resolution.entities.add(entity)
            if entity in bound.missing:
                resolution.warnings.append(
                    item_warning(
                        item, WarningCode.ENTITY_MISSING, field=key, entity=entity
                    )
                )
        if not item["hidden"]:
            _note(item.get("children", []), resolution, bound)


class _Reader:
    """Writes what the entities decide into copies of the items that depend on them."""

    def __init__(self, hass: HomeAssistant, language: str, bound: BoundValues) -> None:
        self._hass = hass
        self._language = language
        self._bound = bound
        self._provider = EntityStateProvider()
        self._read: dict[str, dict[str, Any]] = {}

    def item(self, item: dict[str, Any]) -> dict[str, Any]:
        """Return an item without bindings; what is hidden keeps its literals."""
        written = {key: value for key, value in item.items() if key != BINDINGS}
        if item["hidden"]:
            return written
        fields = dict(item.get(BINDINGS, {}))
        condition = fields.pop(VISIBLE, None)
        if condition and not _fits(condition["when"], self._data(item, VISIBLE)):
            return written | {"hidden": True}
        if "children" in item:
            written["children"] = [self.item(child) for child in item["children"]]
        if fields:
            values = {key: self._field_value(item, key) for key in fields}
            written["primitive"] = item["primitive"] | values
        return written

    def _data(self, item: dict[str, Any], key: str) -> dict[str, Any]:
        """Read the entity of a field, and note that the picture depends on it."""
        entity = item[BINDINGS][key]["entity"]
        self._bound.fields.setdefault(item["id"], {}).setdefault(entity, key)
        if entity not in self._read:
            data = self._provider.current(self._hass, entity, self._language)
            self._read[entity] = data
            if data["missing"]:
                self._bound.missing.add(entity)
        return self._read[entity]

    def _field_value(self, item: dict[str, Any], key: str) -> str | None:
        binding = item[BINDINGS][key]
        data = self._data(item, key)
        if binding["kind"] == RULES_KIND:
            color: str | None = item["primitive"][key]
            return _color(binding["rules"], data, color)
        return self._text(binding, data)

    def _text(self, binding: Binding, data: dict[str, Any]) -> str:
        value = self._value(binding, data) if data["available"] else NO_VALUE
        text: str = binding["before"] + value + binding["after"]
        return text

    def _value(self, binding: Binding, data: dict[str, Any]) -> str:
        """Return a state with its unit; one that is an empty text has none."""
        state = data["state"]
        if not state:
            return ""
        value = format_value(
            state, data["display_state"], str(binding["decimals"]), self._language
        )
        unit = _unit(binding["unit"], data["unit"])
        return f"{value} {unit}" if unit else value


def _color(
    rules: list[dict[str, Any]], data: dict[str, Any], normal: str | None
) -> str | None:
    """Return the color of the first rule that fits, or else the normal one."""
    return next((rule["color"] for rule in rules if _fits(rule, data)), normal)


def _fits(comparison: dict[str, Any], data: dict[str, Any]) -> bool:
    """Return whether a state fits; without one nothing does, also not `not_equal`."""
    if not data["available"]:
        return False
    state, wanted = data["state"], comparison["value"]
    if comparison["is"] == EQUAL:
        return bool(state == wanted)
    if comparison["is"] == NOT_EQUAL:
        return bool(state != wanted)
    number = number_of(state)
    if number is None or not isfinite(number):
        return False
    return bool(number > wanted if comparison["is"] == ABOVE else number < wanted)


def _unit(choice: str | dict[str, str], reported: str) -> str:
    if isinstance(choice, dict):
        return choice["text"]
    return {AS_REPORTED: reported, NO_UNIT: ""}[choice]
