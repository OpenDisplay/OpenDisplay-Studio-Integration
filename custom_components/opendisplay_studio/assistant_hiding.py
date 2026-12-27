"""
What an assistant may read of a dashboard: all but what the user did not share with it.

First the definitions tell which values are entities, pictures or the like. What is then
still a text can hold anything, so each is looked through. In doubt a value is hidden.
Nothing here reads a state.
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any, Final

from homeassistant.components.homeassistant import async_should_expose
from homeassistant.helpers import entity_registry as er

from .bindings import BINDINGS
from .entity_places import EntityPlaces
from .home_entities import ENTITY_SELECTOR
from .items import every_item
from .primitives import DEFAULT_PRIMITIVES
from .private_attributes import may_name_a_login
from .private_errors import hide_addresses
from .template_entities import TemplateReader
from .validation import MAX_TEXT_LENGTH
from .widgets.options import FONT_SELECTOR, RANGES_SELECTOR

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .widgets import WidgetRegistry

    type Element = dict[str, Any]

HIDDEN: Final = "(hidden)"
# For this one the user shares entities, under "Voice assistants" and "Expose".
ASSISTANT: Final = "conversation"
# Selectors whose value is a number or one of a few choices, so it tells nothing.
_CLOSED: Final = frozenset(
    [
        "boolean",
        "date",
        "number",
        "opendisplay_color",
        "select",
        FONT_SELECTOR,
        RANGES_SELECTOR,
    ]
)
# These can tell of an entity beside them, but are no private thing by themselves.
_ABOUT_ENTITY: Final = frozenset({"attribute", "icon", "state", "text"})
# Every place in a text where an entity id may begin.
_ENTITY_ID: Final = re.compile(r"(?<![a-z0-9_])(?=([a-z0-9_]+\.[a-z0-9_]+))")
_TEMPLATE: Final = re.compile(r"\{[{%#]")
# What `hide_addresses` leaves in an error, but nobody would call public.
_PRIVATE: Final = re.compile(
    r"""
    \w\.\w+(?::\d|/) | //[a-z] | \w:\d{4,5}\b | \.(?:lan|local)\b  # a server
    | \d(?:\.\d+){3} | [0-9a-f]::[0-9a-f] | (?:[0-9a-f]{1,4}:){3}  # a computer
    | \b[0-9a-f]{12}\b  # a Bluetooth address without its colons
    | data:[^\s,]*[;,/] | media-source:  # a picture
    | wifi:\w+:  # a QR code with the password of a network
    """,
    re.IGNORECASE | re.VERBOSE,
)


def hide_private(
    shared: SharedThings, items: list[Element], registry: WidgetRegistry
) -> None:
    """Hide what the definitions of validated elements tell to be private."""
    places = EntityPlaces(registry, DEFAULT_PRIMITIVES)
    places.visit(
        items,
        lambda entity_id, _config, _item: shared.entity(entity_id),
        lambda template, _item: shared.text(template),
    )
    for item in every_item(items):
        _hide_driven_fields(item)
        if item["kind"] == "primitive":
            _hide_images(item["primitive"], shared)
        elif item["kind"] == "widget":
            _hide_settings(item["widget"], places, registry)


def hide_private_texts(
    shared: SharedThings, design: Element
) -> tuple[Element, list[str]]:
    """Return a design without private texts, and all places that are hidden in it."""
    hidden: list[str] = []

    def shown(value: Any, place: str) -> Any:
        if isinstance(value, dict):
            return {
                key: shown(entry, f"{place}.{key}" if place else key)
                for key, entry in value.items()
            }
        if isinstance(value, list):
            return [shown(one, f"{place}[{index}]") for index, one in enumerate(value)]
        if isinstance(value, str):
            value = shared.text(value)
            if value == HIDDEN:
                hidden.append(place)
        return value

    return shown(design, ""), hidden


class SharedThings:
    """Tells what the user shares with assistants."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Look at the entities of this home, but not at their states."""
        self._hass = hass
        registered = er.async_get(hass).entities
        self._entity_ids = {*hass.states.async_entity_ids(), *registered}
        domains = {entity_id.partition(".")[0] for entity_id in self._entity_ids}
        self._reader = TemplateReader(domains)

    def _is_shared(self, entity_id: str) -> bool:
        # Home Assistant would share some that do not exist, by their domain.
        return entity_id in self._entity_ids and async_should_expose(
            self._hass, ASSISTANT, entity_id
        )

    def entity(self, entity_id: str) -> str:
        """Return the id of an entity if it is shared."""
        return entity_id if self._is_shared(entity_id) else HIDDEN

    def text(self, text: str) -> str:
        """Return a text or a template if nothing in it can be private."""
        return HIDDEN if self._may_be_private(text) else text

    def _may_be_private(self, text: str) -> bool:
        if (
            len(text) > MAX_TEXT_LENGTH
            or may_name_a_login(text)
            or _PRIVATE.search(text)
            or hide_addresses(text) != text
        ):
            return True
        named = {match[1] for match in _ENTITY_ID.finditer(text.lower())}
        entities = {one for one in named if self._reader.knows_domain_of(one)}
        if _TEMPLATE.search(text):
            read = self._reader.read(text)
            if read.unclear:
                return True
            entities.update(read.found)
        return not all(map(self._is_shared, entities))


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


def _hide_images(primitive: Element, shared: SharedThings) -> None:
    for key in DEFAULT_PRIMITIVES.keys_of_shape(primitive["type"], "image"):
        primitive[key] = shared.entity(primitive[key])


def _hide_settings(
    widget: Element, places: EntityPlaces, registry: WidgetRegistry
) -> None:
    """Hide what only the home of the user has, and what may tell of a hidden entity."""
    if widget["type"] not in registry.widget_types:
        # Nobody knows which of its texts are entities.
        widget.update(sources=HIDDEN, options=HIDDEN)
        return
    (option_fields, options), *picks = places.settings(widget)
    is_any_hidden = False
    for fields, pick in picks:
        is_any_hidden |= _hide_values(fields, pick)
    _hide_values(option_fields, options, is_about_hidden=is_any_hidden)


def _hide_values(
    fields: list[dict[str, Any]], values: Element, *, is_about_hidden: bool = False
) -> bool:
    """Hide values that belong together, and return whether any of them is hidden."""
    kinds = {field["key"]: next(iter(field["selector"])) for field in fields}
    for key, kind in kinds.items():
        is_known = kind == ENTITY_SELECTOR or kind in _CLOSED | _ABOUT_ENTITY
        if values.get(key) and not is_known:
            values[key] = HIDDEN
    is_hidden = is_about_hidden or any(
        HIDDEN in value for value in values.values() if isinstance(value, str | list)
    )
    if is_hidden:
        for key, kind in kinds.items():
            if values.get(key) and kind in _ABOUT_ENTITY:
                values[key] = HIDDEN
    return is_hidden
