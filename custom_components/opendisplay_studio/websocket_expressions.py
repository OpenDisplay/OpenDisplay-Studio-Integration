"""The WebSocket command about a template that somebody writes."""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

from .expressions import evaluate_template
from .primitives import DEFAULT_PRIMITIVES
from .websocket_basic import DISPLAY_SIDE


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/evaluate_template",
        vol.Required("template"): str,
        vol.Required("field"): str,
        # An Inklet and a container have none.
        vol.Optional("primitive_type", default=""): vol.In(
            {"", *DEFAULT_PRIMITIVES.types}
        ),
        vol.Required("width"): DISPLAY_SIDE,
        vol.Required("height"): DISPLAY_SIDE,
        vol.Required("relative"): bool,
    }
)
@websocket_api.require_admin
@callback
def websocket_evaluate_template(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Tell what a field gets from a template now. Nothing is stored or drawn."""
    answer = evaluate_template(
        hass,
        msg["template"],
        msg["field"],
        msg["primitive_type"],
        (msg["width"], msg["height"]),
        relative=msg["relative"],
    )
    connection.send_result(msg["id"], answer)


def async_register_expression_commands(hass: HomeAssistant) -> None:
    """Register the commands about templates."""
    websocket_api.async_register_command(hass, websocket_evaluate_template)
