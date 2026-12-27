"""The WebSocket command that helps to find out which way up a display hangs."""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from .delivery import colors_of_display
from .kept_pictures import KeptPicture, kept_picture
from .orientation_card import async_draw_orientation_card
from .send_checks import available_display
from .websocket_drawn_pictures import async_answer_sending


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/send_orientation_card",
        vol.Required("device_id"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_send_orientation_card(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """
    Send a card with a number in each corner to a display.

    Its size is that of the display, never the one of a dashboard: a dashboard that is
    turned has its width and height swapped.
    """

    async def draw() -> KeptPicture:
        begun_at = dt_util.utcnow()
        device = available_display(hass, msg["device_id"])
        size = (device["width"], device["height"])
        colors = colors_of_display(hass, device["id"], device["palette"])
        card = await async_draw_orientation_card(hass, *size, colors)
        return kept_picture(card, size, rotation=0, at=begun_at)

    await async_answer_sending(hass, connection, msg, "orientation_card", draw)


def async_register_orientation_commands(hass: HomeAssistant) -> None:
    """Register the command about the way a display hangs."""
    websocket_api.async_register_command(hass, websocket_send_orientation_card)
