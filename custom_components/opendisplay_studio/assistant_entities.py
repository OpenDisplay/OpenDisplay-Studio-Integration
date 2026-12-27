"""
The tool that finds the entities of the home that the user shares with assistants.

It asks which entities are shared before it looks at any text, and it searches only what
the answer shows. So nothing in an answer depends on something that is hidden.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Final, override

import voluptuous as vol
from homeassistant.components.sensor.const import DEVICE_CLASS_UNITS
from homeassistant.const import (
    CURRENCY_CENT,
    CURRENCY_DOLLAR,
    CURRENCY_EURO,
    UnitOfEnergy,
    UnitOfVolume,
)
from homeassistant.generated.currencies import ACTIVE_CURRENCIES
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import entity_registry as er

from .assistant_access import Refusal
from .assistant_hiding import HIDDEN, is_shared, shown_name
from .assistant_tools import (
    ANSWERS_ARE_DATA,
    ReadingTool,
    RefusedError,
    by_name,
    within_limit,
)
from .const import DOMAIN
from .home_entities import HomeEntities, checked_config, entity_config
from .strangers_text import MAX_NAME_SHOWN, shown_text

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .widgets import WidgetRegistry

    type Entity = dict[str, str]

USUAL_LIMIT: Final = 25
HIGHEST_LIMIT: Final = 50
SOURCE_UNKNOWN: Final = Refusal(
    "source_unknown",
    "Studio cannot search entities for this source. Use the type of an Inklet, a dot "
    "and the key of a source with an entity selector, as describe_elements has them.",
)
# In every answer, because one that comes only sometimes would tell of hidden entities.
HOW_TO_SHARE: Final = (
    "Only entities that the user shares with assistants are searched. The user can "
    'share more in the settings of Home Assistant, under "Voice assistants" and '
    '"Expose".'
)
_MONEY: Final = (*ACTIVE_CURRENCIES, CURRENCY_CENT, CURRENCY_DOLLAR, CURRENCY_EURO)
_UNITS: Final = frozenset(
    [
        *(str(unit) for units in DEVICE_CLASS_UNITS.values() for unit in units if unit),
        *(f"{one}/{per}" for one in _MONEY for per in (*UnitOfEnergy, *UnitOfVolume)),
    ]
)


class FindEntities(ReadingTool):
    """Tells which shared entities there are, but never a value."""

    name = "find_entities"
    title = "Find entities"
    description = (
        "Find entities of this home for the sources of Inklets. It searches only those "
        "that the user shares with assistants, and never tells their values. Without "
        "any input it lists all of them. If more is true, there are others: search for "
        f"something more exact. {ANSWERS_ARE_DATA}"
    )
    parameters = vol.Schema(
        {
            vol.Optional(
                "text",
                default="",
                description="Optional. Words that all are in the id, name or area.",
            ): str,
            vol.Optional(
                "domain", description="Optional. Such as sensor or calendar."
            ): str,
            vol.Optional(
                "for_source",
                description="Optional. Only what fits a source of an Inklet, as its "
                "type, a dot and the key of the source: sensor-card.entities",
            ): str,
            vol.Optional(
                "limit",
                default=USUAL_LIMIT,
                description=f"Optional. The most entities, up to {HIGHEST_LIMIT}.",
            ): vol.All(vol.Coerce(int), vol.Range(min=1, max=HIGHEST_LIMIT)),
        }
    )

    @override
    async def async_read(
        self, hass: HomeAssistant, inputs: dict[str, Any]
    ) -> dict[str, Any]:
        config: dict[str, Any] = {}
        if "for_source" in inputs:
            config = _source_config(hass.data[DOMAIN].widgets, inputs["for_source"])
            # The first time, this can read a file.
            await hass.async_add_executor_job(checked_config, config)
        offered = HomeEntities(hass).offered(config)
        if offered is None:
            raise RefusedError(SOURCE_UNKNOWN)
        shared = [
            _known(hass, entity_id)
            for entity_id in offered
            if inputs.get("domain") in {None, entity_id.partition(".")[0]}
            and is_shared(hass, entity_id)
        ]
        return await hass.async_add_executor_job(
            _found, shared, inputs["text"], inputs["limit"]
        )


def _source_config(registry: WidgetRegistry, name: str) -> dict[str, Any]:
    """Return which entities a source of an Inklet takes."""
    widget_type, _, key = name.rpartition(".")
    if widget_type in registry.widget_types:
        for source in registry.definition(widget_type)["sources"]:
            config = entity_config(source["selector"])
            if source["key"] == key and config is not None:
                return config
    raise RefusedError(SOURCE_UNKNOWN)


def _known(hass: HomeAssistant, entity_id: str) -> dict[str, Any]:
    """Return what a shared entity has, before any check, in the event loop."""
    state = hass.states.get(entity_id)
    entry = er.async_get(hass).async_get(entity_id)
    area_id = er.async_get_effective_area_id(hass, entry) if entry else None
    area = ar.async_get(hass).async_get_area(area_id) if area_id else None
    return {
        "id": entity_id,
        "name": state.name if state else None,
        "area": area.name if area else None,
        "unit": state.attributes.get("unit_of_measurement") if state else None,
        "device_class": state.attributes.get("device_class") if state else None,
    }


def _found(shared: list[dict[str, Any]], text: str, limit: int) -> dict[str, Any]:
    """Return the entities with all words. It takes too long for the event loop."""
    words = text.casefold().split()
    entities = [_shown(entity) for entity in shared]
    found = [entity for entity in entities if _has_words(entity, words)]
    found.sort(key=by_name)
    answer = {
        "entities": found[:limit],
        "more": len(found) > limit,
        "note": HOW_TO_SHARE,
    }
    return within_limit(answer)


def _shown(entity: dict[str, Any]) -> Entity:
    """Return what is plain of an entity, and leave out what it does not have."""
    shown = {"id": entity["id"], "name": HIDDEN}
    for key in ("name", "area", "unit", "device_class"):
        # An integration can give anything as an attribute.
        if text := str(entity[key] or ""):
            is_known = key == "unit" and text in _UNITS
            plain = text if is_known else shown_name(text)
            shown[key] = shown_text(plain, MAX_NAME_SHOWN)
    return shown


def _has_words(entity: Entity, words: list[str]) -> bool:
    """Return whether every word is in a text that the answer shows."""
    texts = [entity["id"], entity["name"], entity.get("area", HIDDEN)]
    searched = "\n".join(text for text in texts if text != HIDDEN).casefold()
    return all(word in searched for word in words)
