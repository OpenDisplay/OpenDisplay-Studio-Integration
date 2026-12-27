"""What the WebSocket commands about files of dashboards and groups share."""

from __future__ import annotations

from dataclasses import replace
from typing import TYPE_CHECKING, Any, Final

import voluptuous as vol

from .const import DOMAIN
from .dashboard_import import Choices
from .display_change import Installation
from .entity_choices import MAX_ENTITIES
from .entity_places import entity_configs
from .home_entities import HomeEntities, checked_config
from .primitives import DEFAULT_PRIMITIVES
from .source_slots import MAX_SLOTS
from .web_addresses import MAX_WEB_ADDRESSES
from .widget_conversions import async_checked

if TYPE_CHECKING:
    from collections.abc import Callable

    from homeassistant.core import HomeAssistant

    from .widgets import WidgetRegistry

# The answers every import can give to the report of a file.
FILE_CHOICES: Final = {
    vol.Optional("leaveOut", default=list): vol.All(
        [str], vol.Length(max=MAX_WEB_ADDRESSES)
    ),
    vol.Optional("entities", default=dict): vol.All(
        {str: str}, vol.Length(max=MAX_ENTITIES)
    ),
    vol.Optional("slots", default=dict): vol.All(
        {str: vol.All([str], vol.Length(max=MAX_ENTITIES))}, vol.Length(max=MAX_SLOTS)
    ),
}


def choices_from(raw: dict[str, Any]) -> Choices:
    """Return the answers of the user to the report of a file."""
    return Choices(
        color_map=raw.get("colorMap", {}),
        leave_out=frozenset(raw["leaveOut"]),
        entities=raw["entities"],
        slots=raw["slots"],
    )


async def async_installation(hass: HomeAssistant) -> Installation:
    """Return what is installed here, read from the disk where it has to be."""
    widgets: WidgetRegistry = hass.data[DOMAIN].widgets

    def read_files() -> set[str]:
        for config in entity_configs(widgets):
            checked_config(config)
        names: set[str] = hass.data[DOMAIN].fonts.names()
        return names

    fonts = await hass.async_add_executor_job(read_files)
    return Installation(widgets, DEFAULT_PRIMITIVES, fonts, HomeEntities(hass))


async def async_checked_file[Result](
    hass: HomeAssistant, value: object, check: Callable[[Installation], Result]
) -> Result:
    """Return what `check` makes of a file or a dashboard with what is installed."""
    installation = await async_installation(hass)

    def with_catalog(widgets: WidgetRegistry) -> Result:
        return check(replace(installation, widgets=widgets))

    return (await async_checked(hass, value, with_catalog))[0]
