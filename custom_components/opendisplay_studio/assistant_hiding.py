"""
What an assistant does not get of a dashboard, although the user shares its design.

Those are pictures, addresses, passwords, tokens and settings that only their data
source understands. They are recognized by their usual form, so one that is disguised or
in an ordinary sentence is not found. Nothing here reads a state.
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any, Final

from homeassistant.components.homeassistant.exposed_entities import (
    async_get_entity_settings,
)
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er

from .entity_places import EntityPlaces
from .items import every_item
from .layout_rules import layout_mode
from .primitives import DEFAULT_PRIMITIVES
from .private_errors import ADDRESS_SIGN, BLUETOOTH_ADDRESS
from .validation import is_data_address

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .widgets import WidgetRegistry

    type Element = dict[str, Any]

HIDDEN: Final = "(hidden)"
UNSEEN: Final = "an element that you cannot see"
# For this one the user shares entities, under "Voice assistants" and "Expose".
ASSISTANT: Final = "conversation"
_SECRET: Final = re.compile(
    rf"""
    {ADDRESS_SIGN} | (?:^|["'(])//\w | \\\\\w
    | (?<![\w.-])(?:[\w-]{{1,63}}\.){{1,8}}[a-z]{{2,}}
      (?::\d{{2,5}}\b | (?::\d+)?/(?:[a-z_] | \d+[a-z_/]))
    | (?<![\w.-])[a-z][\w-]{{0,62}}:\d{{2,5}}/[a-z_] | \[[\da-f:]*::[\da-f:]*\](?:/|:\d)
    | (?<![\d.])\d{{1,3}}(?:\.\d{{1,3}}){{3}}(?![\d.])
    # The content of a file, such as a picture.
    | \bdata:[\w/+.-]*[;,]
    # A name with its value, a login before a host, and the code for a wireless network.
    | (?:passw(?:or[dt]|d)|passphrase|pwd|\bpass(?=\s*=)|token|secret|api[ _-]?key
      |user(?:[_-]?name)?|login)["']?\s*[:=]\s*[^\s=]
    | [^\s:@/]{{1,64}}(?<!mailto):[^\s@/]{{1,64}}@\w
    | \bwifi:[a-z]:
    # A token has a usual beginning, or is a long row of letters and digits.
    | \bbearer\s+\S | \bbasic\s+(?=\S*[\d=])[\w+/=]{{4}} | \beyj[\w-]+\.[\w-]+\.
    | (?<![\w.-])(?=[a-z]*\d)(?=\d*[a-z])[a-z\d]{{32,}}
    """,
    re.IGNORECASE | re.VERBOSE,
)


def without_secret(text: str) -> str:
    """Return a text, or what stands for it if a part of it looks like a secret."""
    is_secret = _SECRET.search(text) or any(
        found["address"] for found in BLUETOOTH_ADDRESS.finditer(text)
    )
    return HIDDEN if is_secret else text


def shown_id(item_id: str) -> str:
    """Return what an assistant is told of an element whose id can be hidden."""
    return UNSEEN if without_secret(item_id) == HIDDEN else item_id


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


def leave_out_pictures(design: Element) -> None:
    """Hide the pictures that are inside a design. One can be larger than the rest."""
    for item in every_item(design["items"]):
        primitive = item.get("primitive", {})
        if is_data_address(str(primitive.get("url"))):
            primitive["url"] = HIDDEN


def hide_private(
    design: Element, registry: WidgetRegistry
) -> tuple[Element, list[str]]:
    """Return a validated design without private things, and where they were."""
    places = EntityPlaces(registry, DEFAULT_PRIMITIVES)
    for item in every_item(design["items"]):
        if item["kind"] == "widget":
            _hide_settings(item["widget"], places, registry)
    hidden: list[str] = []
    return _shown(design, "", hidden), hidden


def with_hidden_texts(design: Element, registry: WidgetRegistry) -> set[str]:
    """
    Return the ids of the elements whose size or place could tell a hidden text.

    Those are the elements that have one and, if a container around them is automatic,
    all in it and itself. Changes the design, so give it a copy.
    """
    leave_out_pictures(design)
    found: set[str] = set()
    for place in hide_private(design, registry)[1]:
        # Below it, a setting of an Inklet can be called `items` too.
        way = re.match(r"items\[\d+\](?:\.children\[\d+\])*", place)
        siblings, around = design["items"], []
        for index in re.findall(r"\d+", way[0] if way else ""):
            around.append(siblings[int(index)])
            siblings = around[-1].get("children", [])
        found.update(one["id"] for one in around[-1:])
        for container in around[:-1]:
            if layout_mode(container) is not None:
                found.update(one["id"] for one in every_item([container]))
    return found


def without_secrets(value: Element) -> Element:
    """Return data that somebody else made without what looks like a secret."""
    shown: Element = _shown(value, "", [])
    return shown


def _shown(value: Any, place: str, hidden: list[str]) -> Any:
    """Return a value without the secrets in it, and note where they were."""
    if isinstance(value, list):
        return [
            _shown(one, f"{place}[{index}]", hidden) for index, one in enumerate(value)
        ]
    if isinstance(value, dict):
        return {
            key: _shown(entry, f"{place}.{key}" if place else key, hidden)
            for key, entry in value.items()
        }
    if isinstance(value, str) and without_secret(value) == HIDDEN:
        hidden.append(place)
        return HIDDEN
    return value


def _hide_settings(
    widget: Element, places: EntityPlaces, registry: WidgetRegistry
) -> None:
    """Hide settings that are secret, or that only a data source understands."""
    if widget["type"] not in registry.widget_types:
        # Nobody knows what its settings mean.
        widget.update(sources=HIDDEN, options=HIDDEN)
        return
    for values, key in places.settings_for_sources(widget):
        values[key] = HIDDEN
    for fields, values in places.settings(widget):
        for field in fields:
            key, [(kind, config)] = field["key"], field["selector"].items()
            # The name of a text can tell it too, such as `apiKey`.
            is_secret = kind == "text" and (
                (config or {}).get("type") == "password"
                or without_secret(f"{key}:x") == HIDDEN
            )
            if values.get(key) and is_secret:
                values[key] = HIDDEN
