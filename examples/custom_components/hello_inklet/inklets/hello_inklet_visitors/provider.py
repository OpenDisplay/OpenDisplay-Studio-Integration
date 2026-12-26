"""Read the number of visitors, and the most that the integration has counted."""

from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant
from opendisplay_studio.data_providers import DataProvider


class VisitorsProvider(DataProvider):
    """
    Give the renderer plain data.

    It asks Home Assistant for the integration and does not import it. So the package
    also loads for `widget_devkit`, where the integration is not installed.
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
        entries = hass.config_entries.async_loaded_entries("hello_inklet")
        if state is None or not state.state.isdecimal() or not entries:
            return self.placeholder(source_id)
        return {
            "missing": False,
            "visitors": int(state.state),
            "most": entries[0].runtime_data.most,
        }


PROVIDER = VisitorsProvider()
