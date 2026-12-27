"""The WebSocket command that tells the panel whether AI assistants may use Studio."""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

from .assistant_access import is_turned_on


@websocket_api.websocket_command(
    {vol.Required("type"): "opendisplay_studio/assistant_access"}
)
@websocket_api.require_admin
@callback
def websocket_assistant_access(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return the switch. Only the page of the integration can change it."""
    connection.send_result(msg["id"], {"isOn": is_turned_on(hass)})


def async_register_assistant_commands(hass: HomeAssistant) -> None:
    """Register the command for the switch of AI assistants."""
    websocket_api.async_register_command(hass, websocket_assistant_access)
