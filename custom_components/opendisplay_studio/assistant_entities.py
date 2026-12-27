"""
The tool that finds the entities of the home that the user shares with assistants.

It asks which entities are shared before it looks at anything else of them, and it
searches only what the answer shows. So nothing in an answer depends on something that
is hidden.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Final, override

import voluptuous as vol
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import entity_registry as er

from .assistant_access import Refusal
from .assistant_hiding import HIDDEN, SharedThings, is_shared, only_harmless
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
    from homeassistant.core import HomeAssistant, State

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
# Of the text to search for.
LONGEST_SEARCH: Final = 200


class FindEntities(ReadingTool):
    """Tells which shared entities there are, but never a value."""

    name = "find_entities"
    title = "Find entities"
    description = (
        "Find entities of this home for the sources of Inklets. It searches only those "
        "that the user shares with assistants, and never tells their values. Without "
        f"any input it lists the first {USUAL_LIMIT} by name. If more is true, there "
        f"are others: search for something more exact. {ANSWERS_ARE_DATA}"
    )
    parameters = vol.Schema(
        {
            vol.Optional(
                "text",
                default="",
                description="Optional. Words that all are in the id, name or area.",
            ): vol.All(str, vol.Length(max=LONGEST_SEARCH)),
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
        nothing_shared = SharedThings(hass, "")
        # What fits a filter would tell what the filter hides.
        if only_harmless(config, nothing_shared) != config:
            raise RefusedError(SOURCE_UNKNOWN)
        # The first time, this can read a file.
        checked = await hass.async_add_executor_job(checked_config, config)
        shared = {
            state.entity_id: state
            for state in hass.states.async_all(inputs.get("domain"))
            if is_shared(hass, state.entity_id)
        }
        fitting = HomeEntities(hass, shared.values()).fitting(checked)
        if fitting is None:
            raise RefusedError(SOURCE_UNKNOWN)
        known = [_known(hass, shared[entity_id]) for entity_id in fitting]
        return await hass.async_add_executor_job(
            _found, known, nothing_shared, inputs["text"], inputs["limit"]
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


def _known(hass: HomeAssistant, state: State) -> dict[str, Any]:
    """Return what a shared entity has, before any check, in the event loop."""
    entry = er.async_get(hass).async_get(state.entity_id)
    area_id = er.async_get_effective_area_id(hass, entry) if entry else None
    area = ar.async_get(hass).async_get_area(area_id) if area_id else None
    return {
        "id": state.entity_id,
        "name": state.name,
        "area": area.name if area else None,
        "unit": state.attributes.get("unit_of_measurement"),
        "device_class": state.attributes.get("device_class"),
    }


def _found(
    known: list[dict[str, Any]], nothing_shared: SharedThings, text: str, limit: int
) -> dict[str, Any]:
    """Return the entities with all words. It takes too long for the event loop."""
    words = set(text.casefold().split())
    entities = [_shown(entity, nothing_shared) for entity in known]
    found = [entity for entity in entities if _has_words(entity, words)]
    found.sort(key=by_name)
    answer = {
        "entities": found[:limit],
        "more": len(found) > limit,
        "note": HOW_TO_SHARE,
    }
    return within_limit(answer)


def _shown(entity: dict[str, Any], nothing_shared: SharedThings) -> Entity:
    """Return what is plain of an entity, and leave out what it does not have."""
    shown = {"id": entity["id"], "name": HIDDEN}
    for key in ("name", "area", "unit", "device_class"):
        text = entity[key]
        # An integration can give anything as an attribute.
        if isinstance(text, str) and text:
            shown[key] = shown_text(nothing_shared.text(text), MAX_NAME_SHOWN)
    return shown


def _has_words(entity: Entity, words: set[str]) -> bool:
    """Return whether every word is in a text that the answer shows."""
    texts = [entity["id"], entity["name"], entity.get("area", HIDDEN)]
    searched = "\n".join(text for text in texts if text != HIDDEN).casefold()
    return all(word in searched for word in words)
