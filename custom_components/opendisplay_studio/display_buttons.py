"""The buttons and the touch of a display, which the panel offers to start a rule."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Final

from homeassistant.core import callback
from homeassistant.helpers import entity_registry as er

from .const import DOMAIN
from .devices import OPENDISPLAY_DOMAIN

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

# The event that the entity of a button tells once for each press: that of OpenDisplay
# from HACS, and that of the one in Home Assistant. The latter can miss `button_down`.
# It writes its state only after all news of a message, so of a short press only the end
# is seen, and it tells no begin if another button was pressed before. Touch has other
# words.
PRESS_TYPES: Final = ("press_start", "button_up")


@callback
def is_about_event(event: er.EventEntityRegistryUpdatedData) -> bool:
    """Return whether a change of the registry can be one of a button or of touch."""
    return event["entity_id"].startswith("event.")


def event_entities(hass: HomeAssistant, device_id: str) -> dict[str, er.RegistryEntry]:
    """
    Return the buttons and touch areas of a display, also those turned off.

    The key is the same on every display, as in `button_0_1`. Both OpenDisplay
    integrations put it after the address. `touch` is what Studio itself has.
    """
    entries = er.async_entries_for_device(
        er.async_get(hass), device_id, include_disabled_entities=True
    )
    return {
        entry.unique_id.rpartition("-")[2]: entry
        for entry in entries
        if entry.platform in (OPENDISPLAY_DOMAIN, DOMAIN) and entry.domain == "event"
    }


def describe_buttons(hass: HomeAssistant, device_id: str) -> dict[str, Any]:
    """Return what the panel is told of the buttons and the touch that work, if any."""
    entries = event_entities(hass, device_id)
    touch = entries.pop("touch", None)
    buttons = [
        {
            "entityId": entry.entity_id,
            "name": er.async_get_unprefixed_name(hass, entry) or entry.entity_id,
            "pressType": press_type,
        }
        for entry in sorted(entries.values(), key=lambda entry: entry.unique_id)
        if not entry.disabled and (press_type := _press_type(entry)) is not None
    ]
    told: dict[str, Any] = {"buttons": buttons} if buttons else {}
    if touch and not touch.disabled:
        told["touchEntityId"] = touch.entity_id
    return told


def _press_type(entry: er.RegistryEntry) -> str | None:
    known = (entry.capabilities or {}).get("event_types") or []
    return next((one for one in PRESS_TYPES if one in known), None)
