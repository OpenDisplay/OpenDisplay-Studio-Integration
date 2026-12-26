"""Hello Inklet: a small integration that brings an Inklet for OpenDisplay Studio."""

from __future__ import annotations

from dataclasses import dataclass

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant

PLATFORMS = [Platform.NUMBER]


@dataclass
class Counter:
    """What only this integration knows, and its Inklet shows."""

    most: int = 0


type HelloConfigEntry = ConfigEntry[Counter]


async def async_setup_entry(hass: HomeAssistant, entry: HelloConfigEntry) -> bool:
    """Set up the number of visitors."""
    entry.runtime_data = Counter()
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: HelloConfigEntry) -> bool:
    """Take the number away again."""
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
