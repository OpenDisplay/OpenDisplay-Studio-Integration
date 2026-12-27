"""
The tools that tell an assistant which elements exist and what each can be set to.

All of it comes from the definitions at the time of the call, so a new package or a new
field is in the answer without any change here.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Final, override

import voluptuous as vol

from .assistant_access import Refusal
from .assistant_format import dashboard_format
from .assistant_hiding import SharedThings, is_plain, only_harmless
from .assistant_tools import (
    ANSWERS_ARE_DATA,
    ReadingTool,
    RefusedError,
    within_limit,
)
from .const import DOMAIN
from .primitives import DEFAULT_PRIMITIVES
from .validation import MAX_ID_LENGTH
from .widgets.options import option_fields

if TYPE_CHECKING:
    from collections.abc import Iterable

    from homeassistant.core import HomeAssistant

    from .widgets import WidgetRegistry

    type Definition = dict[str, Any]

# How many types one answer describes.
MOST_TYPES: Final = 8
# Asks for what all dashboards have in common, in place of a type.
FORMAT: Final = "format"
TYPE_UNKNOWN: Final = Refusal(
    "type_unknown",
    "There is no element with one of these types. Use types from list_elements.",
)
# What only the editor needs to know of a primitive or a field.
_ONLY_FOR_THE_EDITOR: Final = frozenset(
    """
    advanced automaticPlacement category entityValue icon order section sharedAs studio
    visible
    """.split()  # noqa: SIM905
)
_OF_OTHERS: Final = (
    "builtin is false for an Inklet that somebody else made. All its texts are theirs."
)


class ListElements(ReadingTool):
    """Tells what a dashboard can be made of."""

    name = "list_elements"
    title = "List elements"
    description = (
        "List what a dashboard can be made of. Inklets are ready-made and show data of "
        "the home. Primitives are simple shapes, texts and pictures. smallestSize is "
        f"in pixels. {_OF_OTHERS} {ANSWERS_ARE_DATA}"
    )

    @override
    async def async_read(
        self, hass: HomeAssistant, inputs: dict[str, Any]
    ) -> dict[str, Any]:
        return await hass.async_add_executor_job(
            _listed, hass.data[DOMAIN].widgets, SharedThings(hass, "")
        )


class DescribeElements(ReadingTool):
    """Tells what elements can be set to."""

    name = "describe_elements"
    title = "Describe elements"
    description = (
        f"The type {FORMAT} alone tells how a dashboard is written, with an example. "
        "Describe elements before you use them: the sources and options of an Inklet, "
        "and the fields of a primitive, with their choices, limits and defaults. "
        "selector or shape tells which kind of value fits. A source takes up to max "
        f"entries. {_OF_OTHERS} {ANSWERS_ARE_DATA}"
    )
    parameters = vol.Schema(
        {
            vol.Required(
                "types",
                description=f"Required. {FORMAT}, or 1 to {MOST_TYPES} types from "
                "list_elements.",
            ): vol.All([str], vol.Length(min=1, max=MOST_TYPES))
        }
    )

    @override
    async def async_read(
        self, hass: HomeAssistant, inputs: dict[str, Any]
    ) -> dict[str, Any]:
        return await hass.async_add_executor_job(
            _described,
            hass.data[DOMAIN].widgets,
            SharedThings(hass, ""),
            set(inputs["types"]),
        )


def _listed(registry: WidgetRegistry, nothing_shared: SharedThings) -> Definition:
    """Return a line about each element. It takes too long for the event loop."""
    inklets = _inklets(registry, nothing_shared, _usable_types(registry))
    names = ("type", "name", "description")
    answer = {
        "inklets": [
            {key: inklet[key] for key in (*names, "builtin")}
            | {"smallestSize": inklet["layout"]["minSize"]}
            for inklet in inklets
        ],
        "primitives": [
            {key: primitive[key] for key in names}
            for primitive in DEFAULT_PRIMITIVES.definitions
        ],
    }
    return within_limit(answer)


def _described(
    registry: WidgetRegistry, nothing_shared: SharedThings, types: set[str]
) -> Definition:
    """Return all about some elements. An Inklet and a primitive can share a type."""
    inklet_types = types & _usable_types(registry)
    if not types <= inklet_types | DEFAULT_PRIMITIVES.types | {FORMAT}:
        raise RefusedError(TYPE_UNKNOWN)
    answer: Definition = {
        "inklets": _inklets(registry, nothing_shared, inklet_types),
        "primitives": [
            _primitive(DEFAULT_PRIMITIVES.definition(primitive_type))
            for primitive_type in sorted(types & DEFAULT_PRIMITIVES.types)
        ],
    }
    if FORMAT in types:
        answer[FORMAT] = dashboard_format()
    return within_limit(answer)


def _usable_types(registry: WidgetRegistry) -> set[str]:
    """Return the Inklets that an answer can name and a dashboard can store."""
    return {
        widget_type
        for widget_type in registry.widget_types
        if len(widget_type) <= MAX_ID_LENGTH and is_plain(widget_type)
    }


def _inklets(
    registry: WidgetRegistry, nothing_shared: SharedThings, types: Iterable[str]
) -> list[Definition]:
    """Return what an assistant may know of Inklets."""
    inklets = []
    for widget_type in sorted(types):
        definition = registry.localized(registry.package(widget_type), "en")
        inklet = {
            "type": definition["id"],
            **{key: definition[key] for key in ("name", "description", "builtin")},
            "layout": definition["layout"],
            "sources": definition["sources"],
            "options": list(option_fields(definition).values()),
        }
        # Studio knows its own texts. One of somebody else can say anything.
        is_ours = definition["builtin"]
        inklets.append(inklet if is_ours else only_harmless(inklet, nothing_shared))
    return inklets


def _primitive(definition: Definition) -> Definition:
    fields = [_without_editor(field) for field in definition["fields"]]
    return _without_editor(definition) | {"fields": fields}


def _without_editor(values: Definition) -> Definition:
    return {k: value for k, value in values.items() if k not in _ONLY_FOR_THE_EDITOR}
