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

from homeassistant.components.homeassistant import async_should_expose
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

if TYPE_CHECKING:
    from collections.abc import Callable

    from homeassistant.core import HomeAssistant

    from .widgets import WidgetRegistry

    type Element = dict[str, Any]

HIDDEN: Final = "(hidden)"
# For this one the user shares entities, under "Voice assistants" and "Expose".
ASSISTANT: Final = "conversation"
_TEMPLATES: Final = "expressions"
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
# A time, a number, a date, a version, or an abbreviation such as "e.g.".
_ORDINARY: Final = re.compile(
    r"(?<![\w.:])(?:\d{1,2}:\d{2}(?::\d{2})?(?:[ap]m|h)?|\d+\.\d+(?:\.\d+)?|[a-z]\.[a-z]\.)"
    r"(?![.:]*\w)",
    re.IGNORECASE,
)
# Parts that belong together, as in an address or an entity id, an escaped character of
# an address, and six bytes, such as a Bluetooth address.
_NOT_PLAIN: Final = re.compile(
    r"\w[.:]+\w|:[^\s)%]|%[0-9a-f]{2}|[0-9a-f]{2}(?:[ _:.-]?[0-9a-f]{2}){5}",
    re.IGNORECASE,
)
_JINJA: Final = Environment()  # noqa: S701  # never renders
_STATE_PATH: Final = re.compile(r"\bstates\.(\w+\.\w+)\.state\b")
_NUMBERS: Final = frozenset({"float", "integer", "whitespace"})
# All names and signs that a template can have and still be understood.
_TEMPLATE_CODE: Final = frozenset(
    """
    states is_state state_attr has_value is_number now rounded with_unit
    abs capitalize default float int lower round title trim upper
    if elif else endif and or not in true false none True False None
    ( ) [ ] , = | == != < > <= >= - * / {{ }} {% %} {{- -}} {%- -%}
    """.split()  # noqa: SIM905
)


def is_plain(text: str) -> bool:
    """Return whether a text has nothing but words, numbers, times and the like."""
    # Without its color marks, because the picture shows what is left as one text.
    text = normalize("NFKC", _COLOR_MARK.sub("", text))
    return (
        all(char in _PUNCTUATION or category(char) in _LETTERS for char in text)
        and _UNSEEN_LETTERS.isdisjoint(text)
        and _NOT_PLAIN.search(_ORDINARY.sub(" ", text)) is None
    )


def shown_name(name: str) -> str:
    """Return the name of a dashboard or a display if it is plain."""
    return name if is_plain(name) else HIDDEN


class SharedThings:
    """Tells which entities in a design the user shares with assistants."""

    def __init__(self, hass: HomeAssistant, design: str) -> None:
        """Look only at the entities that a design as text names, in the event loop."""
        registered = er.async_get(hass).entities
        self._shared = {
            entity_id
            for entity_id in {match[1] for match in _ENTITY_ID.finditer(design)}
            # Home Assistant would share some that do not exist, by their domain.
            if (entity_id in registered or hass.states.get(entity_id) is not None)
            and async_should_expose(hass, ASSISTANT, entity_id)
        }

    def entity(self, entity_id: str) -> str:
        """Return the id of an entity if it is shared."""
        return entity_id if entity_id in self._shared else HIDDEN

    def text(self, text: str) -> str:
        """Return a text if it is harmless."""
        is_icon = text.startswith(MDI_PREFIX) and icon_name(text) in ICON_NAMES
        is_known = is_icon or text in self._shared or text in BUNDLED_FONTS
        return text if is_known or is_plain(text) else HIDDEN

    def template(self, template: str) -> str:
        """Return a template if every part of it is understood and harmless."""
        code = _STATE_PATH.sub(r"states('\1')", template)
        texts = []
        try:
            for _, kind, part in _JINJA.lex(code):
                if kind == "data":
                    texts.append(part)
                elif kind == "string":
                    if part[1:-1] not in self._shared:
                        texts.append(part[1:-1])
                elif kind not in _NUMBERS and part.strip() not in _TEMPLATE_CODE:
                    return HIDDEN
        except TemplateSyntaxError:
            return HIDDEN
        # Each stands beside something else, and in the picture they come together.
        is_harmless = all(is_plain(f"x{text}x") for text in texts)
        return template if is_harmless and is_plain("".join(texts)) else HIDDEN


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
            _hide_settings(item["widget"], places, registry)
    hidden: list[str] = []
    return _shown(design, "", shared.text, shared, hidden), hidden


def _shown(
    value: Any,
    place: str,
    show: Callable[[str], str],
    shared: SharedThings,
    hidden: list[str],
) -> Any:
    """Return a value with only its harmless texts, and note where others were."""
    if isinstance(value, list):
        return [
            _shown(one, f"{place}[{index}]", show, shared, hidden)
            for index, one in enumerate(value)
        ]
    if isinstance(value, dict):
        result = {}
        for key, entry in value.items():
            if not is_plain(key):
                hidden.append(place)
            elif key == "id" and _ELEMENT_ID.fullmatch(str(entry)):
                result[key] = entry
            else:
                where = f"{place}.{key}" if place else key
                how = shared.template if key == _TEMPLATES else show
                result[key] = _shown(entry, where, how, shared, hidden)
        return result
    if isinstance(value, str):
        value = show(value)
        if value == HIDDEN:
            hidden.append(place)
    return value


def _hide_driven_fields(item: Element) -> None:
    """Hide what a hidden entity drives, with the value that is stored beside it."""
    for binding_key, binding in item.get(BINDINGS, {}).items():
        if binding["entity"] == HIDDEN:
            item[BINDINGS][binding_key] = HIDDEN
    driven = {**item.get(_TEMPLATES, {}), **item.get(BINDINGS, {})}
    primitive = item.get("primitive", {})
    for key, driver in driven.items():
        if driver == HIDDEN and key in primitive:
            primitive[key] = HIDDEN


def _hide_settings(
    widget: Element, places: EntityPlaces, registry: WidgetRegistry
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
        is_any_hidden |= _hide_values(fields, pick, harmless)
    _hide_values(option_fields, options, harmless, is_about_hidden=is_any_hidden)


def _hide_values(
    fields: list[dict[str, Any]],
    values: Element,
    harmless: frozenset[str],
    *,
    is_about_hidden: bool = False,
) -> bool:
    """Hide values that belong together, and return whether any of them is hidden."""
    kinds = {field["key"]: next(iter(field["selector"])) for field in fields}
    for key, kind in kinds.items():
        if values.get(key) and kind not in {ENTITY_SELECTOR, *harmless}:
            values[key] = HIDDEN
    is_hidden = is_about_hidden or any(
        HIDDEN in value for value in values.values() if isinstance(value, str | list)
    )
    if is_hidden:
        for key, kind in kinds.items():
            if values.get(key) and kind in OPEN_SELECTORS:
                values[key] = HIDDEN
    return is_hidden
