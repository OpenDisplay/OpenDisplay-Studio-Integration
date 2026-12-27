"""The buttons of a display, which the panel offers as the start of a rule."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Final

from homeassistant.core import callback
from homeassistant.helpers import entity_registry as er

from .devices import OPENDISPLAY_DOMAIN

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

# What the entity of a button tells when somebody presses it: that of OpenDisplay from
# HACS, and that of the one in Home Assistant. Letting go is another event, so a rule
# for only this one starts once for each press. Touch has other words.
PRESS_TYPES: Final = ("press_start", "button_down")


@callback
def is_about_event(event: er.EventEntityRegistryUpdatedData) -> bool:
    """Return whether a change of the registry can be one of a button."""
    return event["entity_id"].startswith("event.")


def describe_buttons(hass: HomeAssistant, device_id: str) -> dict[str, Any]:
    """Return what the panel is told of the buttons that work, nothing without any."""
    entries = sorted(
        er.async_entries_for_device(er.async_get(hass), device_id),
        key=lambda entry: entry.unique_id,
    )
    buttons = [
        {
            "entityId": entry.entity_id,
            "name": er.async_get_unprefixed_name(hass, entry) or entry.entity_id,
            "pressType": press_type,
        }
        for entry in entries
        if entry.platform == OPENDISPLAY_DOMAIN and entry.domain == "event"
        if (press_type := _press_type(entry)) is not None
    ]
    return {"buttons": buttons} if buttons else {}


def _press_type(entry: er.RegistryEntry) -> str | None:
    known = (entry.capabilities or {}).get("event_types") or []
    return next((one for one in PRESS_TYPES if one in known), None)
