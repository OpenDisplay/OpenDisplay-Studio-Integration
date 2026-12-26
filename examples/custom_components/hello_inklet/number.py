"""The number of visitors, which the user changes in Home Assistant."""

from __future__ import annotations

from homeassistant.components.number import RestoreNumber
from homeassistant.core import HomeAssistant
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import HelloConfigEntry


async def async_setup_entry(
    hass: HomeAssistant,
    entry: HelloConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Add the only entity."""
    async_add_entities([Visitors(entry)])


class Visitors(RestoreNumber):
    """How many people are here now."""

    # The name is in `translations`. Home Assistant puts that of the device before it.
    _attr_has_entity_name = True
    _attr_translation_key = "visitors"
    _attr_icon = "mdi:account-group"
    _attr_native_min_value = 0
    _attr_native_max_value = 999
    _attr_should_poll = False

    def __init__(self, entry: HelloConfigEntry) -> None:
        """Begin with nobody."""
        self._attr_unique_id = entry.entry_id
        self._attr_device_info = DeviceInfo(
            identifiers={("hello_inklet", entry.entry_id)},
            name="Hello Inklet",
            entry_type=DeviceEntryType.SERVICE,
        )
        self._counter = entry.runtime_data
        self._attr_native_value = 0

    async def async_added_to_hass(self) -> None:
        """Go on with the number from before the restart."""
        await super().async_added_to_hass()
        last = await self.async_get_last_number_data()
        if last is not None and last.native_value is not None:
            self._count(last.native_value)

    async def async_set_native_value(self, value: float) -> None:
        """Take a new number from the user."""
        self._count(value)
        self.async_write_ha_state()

    def _count(self, value: float) -> None:
        self._attr_native_value = int(value)
        # First this and then the state, because the new state redraws the Inklet.
        self._counter.most = max(self._counter.most, int(value))
