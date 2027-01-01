"""Read the number of visitors, and the most that the integration has counted."""

from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er
from opendisplay_studio.data_providers import DataProvider


class VisitorsProvider(DataProvider):
    """
    Give the renderer plain data.

    It asks Home Assistant for the integration and does not import it. So the package
    also loads for `widget_devkit`, where the integration is not installed.

    A dashboard can name an entity of something else, such as one from another home. The
    record must not be shown beside that, so the entity has to lead to the entry.
    """

    name = "visitors"

    async def async_fetch(
        self,
        hass: HomeAssistant,
        source_id: str,
        params: dict[str, Any],
        language: str,
    ) -> dict[str, Any]:
        """Return the numbers, or that there are none now."""
        state = hass.states.get(source_id)
        entity = er.async_get(hass).async_get(source_id)
        loaded = hass.config_entries.async_loaded_entries("hello_inklet")
        entry_id = entity.config_entry_id if entity else None
        entry = next((one for one in loaded if one.entry_id == entry_id), None)
        if entry is None or state is None or not state.state.isdecimal():
            return self.placeholder(source_id)
        return {
            "missing": False,
            "visitors": int(state.state),
            "most": entry.runtime_data.most,
        }


PROVIDER = VisitorsProvider()
