"""
What an assistant may read of a dashboard: only what is recognized as harmless.

The definitions tell which values are entities, numbers or texts. A text can hold
anything, so it is shown only if it is as plain as `is_plain` says, and a template only
if every part of it is understood. In doubt a value is hidden. Nothing here reads a
state.
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any, Final
from unicodedata import category, normalize

from homeassistant.components.homeassistant.exposed_entities import (
    async_get_entity_settings,
)
from homeassistant.components.sensor.const import DEVICE_CLASS_UNITS
from homeassistant.const import (
    CURRENCY_CENT,
    CURRENCY_DOLLAR,
    CURRENCY_EURO,
    UnitOfEnergy,
    UnitOfVolume,
)
from homeassistant.exceptions import HomeAssistantError
from homeassistant.generated.currencies import ACTIVE_CURRENCIES
from homeassistant.helpers import entity_registry as er
from jinja2 import Environment, TemplateSyntaxError
from odl_renderer.colors import COLOR_TOKEN_PATTERN  # type: ignore[import-untyped]

from .bindings import BINDINGS
from .entity_places import (
    OPEN_SELECTORS,
    SAME_IN_EVERY_HOME,
    VALUE_SELECTORS,
    EntityPlaces,
)
from .fonts import BUNDLED_FONTS
from .home_entities import ENTITY_SELECTOR
from .icons import ICON_NAMES, MDI_PREFIX, icon_name
from .items import every_item
from .primitives import DEFAULT_PRIMITIVES
from .validation import is_data_address

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .widgets import WidgetRegistry

    type Element = dict[str, Any]

HIDDEN: Final = "(hidden)"
# For this one the user shares entities, under "Voice assistants" and "Expose".
ASSISTANT: Final = "conversation"
# Every place in a text where an entity id may begin.
_ENTITY_ID: Final = re.compile(r"(?<![a-z0-9_])(?=([a-z0-9_]+\.[a-z0-9_]+))")
# The random id that the editor gives an element.
_ELEMENT_ID: Final = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
)
# What a plain text has beside letters, digits and blanks. The letters are those that a
# reader sees, so no accent of its own and no blank that is a letter.
_PUNCTUATION: Final = frozenset(
    "\n!\"#$%&'()*+,-.:;<>?[]_{|}°€£§„“”‚‘’«»–—×−→←↑↓•✓"  # noqa: RUF001
)
_LETTERS: Final = frozenset(["Ll", "Lo", "Lu", "Nd", "Zs"])
_UNSEEN_LETTERS: Final = frozenset("\u115f\u1160")
# `[red]` and `[/red]`. Either can be alone, with the value of an entity between them.
_COLOR_MARK: Final = re.compile(rf"\[/?(?:{COLOR_TOKEN_PATTERN})\]")
# A day, a time, a version, a number, or an abbreviation such as "e.g.".
_ORDINARY_PARTS: Final = (
    r"(?:\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d)?)?|\d{1,2}:\d\d(?::\d\d)?"
    r"|\d{1,2}\.\d{1,2}\.\d{1,4}|\d{1,3}\.\d{3}\.\d{3}|\d{1,6}\.\d{1,3})"
    r"(?![\d_]|[.:]+\w)|\b[a-z]\.[a-z]\.(?!\w)"
)
# A letter before it makes it a part of an entity id or an address, such as `esp32.123`.
_ORDINARY: Final = re.compile(rf"(?<![\w.:])(?:{_ORDINARY_PARTS})", re.IGNORECASE)
# Without the line breaks, the letter can be the end of the line before.
_ORDINARY_IN_ONE_LINE: Final = re.compile(
    rf"(?<![\d_.:])(?:{_ORDINARY_PARTS})", re.IGNORECASE
)
# Parts that belong together, as in an address or an entity id, an escaped character of
# an address, six bytes, such as a Bluetooth address, and the number of a phone.
_NOT_PLAIN: Final = re.compile(
    r"\w[.:]+\w|:[^\s)%]|%[0-9a-f]{2}|[0-9a-f]{2}(?:[ _:.-]?[0-9a-f]{2}){5}"
    r"|\d(?:[ ()\u2013-]{0,3}\d){6}",
    re.IGNORECASE,
)
_MONEY: Final = (*ACTIVE_CURRENCIES, CURRENCY_CENT, CURRENCY_DOLLAR, CURRENCY_EURO)
# Many have a slash. Money is there for prices, such as that of energy.
_UNITS: Final = frozenset(
    [
        *(str(unit) for units in DEVICE_CLASS_UNITS.values() for unit in units if unit),
        *(f"{one}/{per}" for one in _MONEY for per in (*UnitOfEnergy, *UnitOfVolume)),
    ]
)
_JINJA: Final = Environment()  # noqa: S701  # never renders
_STATE_PATH: Final = re.compile(r"\bstates\.(\w+\.\w+)\.state\b")
# Functions that read an entity. Each has to begin with the id of one, written out.
_READING: Final = frozenset({"has_value", "is_state", "state_attr", "states"})
# All other names and signs that a template can have and still be understood.
_TEMPLATE_CODE: Final = frozenset(
    """
    is_number now rounded with_unit
    abs capitalize default float int lower round title trim upper
    if elif else endif and or not in true false none True False None
    ( ) , = | == != < > <= >= + - * / {{ }} {% %} {{- -}} {%- -%}
    """.split()  # noqa: SIM905
)


def is_plain(text: str) -> bool:
    """Return whether a text has nothing but words, numbers, times and the like."""
    # Without its color marks, because the picture shows what is left as one text.
    text = normalize("NFKC", _COLOR_MARK.sub("", text))
    is_ordinary = _NOT_PLAIN.search(_ORDINARY.sub(",", text)) is None
    return is_ordinary and _is_plain_in_one_line(text)


def _is_plain_in_one_line(text: str) -> bool:
    """Return whether a text is plain after a letter or a line that nobody knows."""
    # A label can break a line anywhere, also in an address.
    line = "".join(map(str.strip, text.split("\n")))
    return (
        all(char in _PUNCTUATION or category(char) in _LETTERS for char in text)
        and _UNSEEN_LETTERS.isdisjoint(text)
        and not _NOT_PLAIN.search(_ORDINARY_IN_ONE_LINE.sub(",", line))
    )


def shown_name(name: str) -> str:
    """Return a name, such as that of a dashboard or an area, if it is plain."""
    return name if is_plain(name) else HIDDEN


def is_shared(hass: HomeAssistant, entity_id: str) -> bool:
    """
    Return whether an entity exists and the user shares it, in the event loop.

    `async_should_expose` would store a choice for an entity that has none. This only
    reads, and such an entity is not shared, as the page of Home Assistant shows it.
    """
    registered = er.async_get(hass).entities
    if entity_id not in registered and hass.states.get(entity_id) is None:
        return False
    try:
        settings = async_get_entity_settings(hass, entity_id)
    except HomeAssistantError:
        return False
    return settings.get(ASSISTANT, {}).get("should_expose") is True


class SharedThings:
    """Tells which entities in a design the user shares with assistants."""

    def __init__(self, hass: HomeAssistant, design: str) -> None:
        """Look only at the entities that a design as text names, in the event loop."""
        self._shared = {
            entity_id
            for entity_id in {match[1] for match in _ENTITY_ID.finditer(design)}
            if is_shared(hass, entity_id)
        }
        self._understood: set[str] = set()

    def entity(self, entity_id: str) -> str:
        """Return the id of an entity if it is shared."""
        return entity_id if entity_id in self._shared else HIDDEN

    def text(self, text: str) -> str:
        """Return a text if it is harmless, or a template that was understood."""
        is_icon = text.startswith(MDI_PREFIX) and icon_name(text) in ICON_NAMES
        is_known = is_icon or text in self._shared | self._understood
        is_known = is_known or text in BUNDLED_FONTS or text in _UNITS
        return text if is_known or is_plain(text) else HIDDEN

    def template(self, template: str) -> str:
        """Return a template if every part of it is understood and harmless."""
        try:
            tokens = _JINJA.lex(_STATE_PATH.sub(r"states('\1')", template))
            code = [(kind, part) for _, kind, part in tokens if kind != "whitespace"]
        except TemplateSyntaxError:
            return HIDDEN
        texts = []
        entities = set()
        for index, (kind, part) in enumerate(code):
            if kind == "name" and part in _READING:
                match [text for _, text in code[index + 1 : index + 4]]:
                    case ["(", entity_id, "," | ")"] if entity_id[1:-1] in self._shared:
                        entities.add(index + 2)
                    case _:
                        return HIDDEN
            elif kind in {"data", "string"}:
                if index not in entities:
                    texts.append(part if kind == "data" else part[1:-1])
            elif part.replace(".", "").isdecimal():
                texts.append(_written_number(code, index))
            elif part.strip() not in _TEMPLATE_CODE:
                return HIDDEN
        # Each stands beside something else, and in the picture they come together.
        if not is_plain("".join(texts)) or not all(
            _is_plain_in_one_line(normalize("NFKC", _COLOR_MARK.sub("", f"x{one}x")))
            for one in texts
        ):
            return HIDDEN
        self._understood.add(template)
        return template


def _written_number(code: list[tuple[str, str]], index: int) -> str:
    """Return a number of a template as a text, apart if it is only calculated with."""
    before = index - 1
    while code[before][1] in {"(", "+", "-"}:
        before -= 1
    is_shown = code[before][0] == "variable_begin" or code[before][1] in {"else", "or"}
    number = code[index][1]
    return number if is_shown else f",{number.replace('.', '')},"


def leave_out_pictures(design: Element) -> None:
    """Hide the pictures that are inside a design. One can be larger than the rest."""
    for item in every_item(design["items"]):
        primitive = item.get("primitive", {})
        if is_data_address(str(primitive.get("url"))):
            primitive["url"] = HIDDEN


def hide_private(
    shared: SharedThings, design: Element, registry: WidgetRegistry
) -> tuple[Element, list[str]]:
    """Return a validated design without private things, and where they were."""
    design["name"] = shown_name(design["name"])
    items = design["items"]
    places = EntityPlaces(registry, DEFAULT_PRIMITIVES)
    places.visit(
        items,
        lambda entity_id, _config, _item: shared.entity(entity_id),
        lambda template, _item: shared.template(template),
    )
    for item in every_item(items):
        _hide_driven_fields(item)
        if item["kind"] == "widget":
            _hide_settings(item["widget"], places, registry, shared)
    hidden: list[str] = []
    return _shown(design, "", shared, hidden), hidden


def only_harmless(value: Element, shared: SharedThings) -> Element:
    """Return data that somebody else made with only its harmless texts."""
    harmless: Element = _shown(value, "", shared, [])
    return harmless


def _shown(value: Any, place: str, shared: SharedThings, hidden: list[str]) -> Any:
    """Return a value with only its harmless texts, and note where others were."""
    if isinstance(value, list):
        return [
            _shown(one, f"{place}[{index}]", shared, hidden)
            for index, one in enumerate(value)
        ]
    if isinstance(value, dict):
        result = {}
        for key, entry in value.items():
            if not is_plain(key):
                hidden.append(place)
            elif key == "id" and "kind" in value and _ELEMENT_ID.fullmatch(str(entry)):
                result[key] = entry
            else:
                where = f"{place}.{key}" if place else key
                result[key] = _shown(entry, where, shared, hidden)
        return result
    if isinstance(value, str):
        value = shared.text(value)
        if value == HIDDEN:
            hidden.append(place)
    return value


def _hide_driven_fields(item: Element) -> None:
    """Hide what a hidden entity drives, with the value that is stored beside it."""
    for binding_key, binding in item.get(BINDINGS, {}).items():
        if binding["entity"] == HIDDEN:
            item[BINDINGS][binding_key] = HIDDEN
    driven = {**item.get("expressions", {}), **item.get(BINDINGS, {})}
    primitive = item.get("primitive", {})
    for key, driver in driven.items():
        if driver == HIDDEN and key in primitive:
            primitive[key] = HIDDEN


def _hide_settings(
    widget: Element,
    places: EntityPlaces,
    registry: WidgetRegistry,
    shared: SharedThings,
) -> None:
    """Hide what only the home of the user has, and what may tell of a hidden entity."""
    if widget["type"] not in registry.widget_types:
        # Nobody knows which of its texts are entities.
        widget.update(sources=HIDDEN, options=HIDDEN)
        return
    # Another integration can use a text for anything, such as the id of a device.
    is_ours = registry.package(widget["type"]).builtin
    harmless = SAME_IN_EVERY_HOME if is_ours else VALUE_SELECTORS
    (option_fields, options), *picks = places.settings(widget)
    is_any_hidden = False
    for fields, pick in picks:
        is_any_hidden |= _hide_values(fields, pick, harmless, shared)
    _hide_values(
        option_fields, options, harmless, shared, is_about_hidden=is_any_hidden
    )


def _hide_values(
    fields: list[dict[str, Any]],
    values: Element,
    harmless: frozenset[str],
    shared: SharedThings,
    *,
    is_about_hidden: bool = False,
) -> bool:
    """Hide values that belong together, and return whether any of them is hidden."""
    kinds = {field["key"]: next(iter(field["selector"])) for field in fields}
    # What a provider of data gets can be the id of anything, whatever edits it.
    ids = {field["key"] for field in fields if "data" in field}
    for key, kind in kinds.items():
        is_harmless = kind in harmless and key not in ids
        if values.get(key) and kind != ENTITY_SELECTOR and not is_harmless:
            values[key] = shared.entity(str(values[key]))
    is_hidden = is_about_hidden or any(
        HIDDEN in value for value in values.values() if isinstance(value, str | list)
    )
    if is_hidden:
        for key, kind in kinds.items():
            if values.get(key) and kind in OPEN_SELECTORS:
                values[key] = HIDDEN
    return is_hidden
