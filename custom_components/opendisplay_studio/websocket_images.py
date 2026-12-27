"""The WebSocket command for the photo in which the user chooses the visible part."""

from __future__ import annotations

from base64 import b64encode
from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant

from .images import ImageSourceError, async_small_picture
from .primitives import DEFAULT_PRIMITIVES
from .validation import DashboardValidationError

MAX_ADDRESS_LENGTH = DEFAULT_PRIMITIVES.field("dlimg", "url")["maxLength"]


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/image_preview",
        # Not checked here: Home Assistant would repeat and log a refused address, which
        # can hold a password.
        vol.Required("url"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_image_preview(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """
    Return the whole picture at an address, small and upright, and its real size.

    The browser never loads the address itself: it can be a camera or need a password.
    """
    try:
        address = DEFAULT_PRIMITIVES.normalize_field("dlimg", "url", msg["url"], (1, 1))
    except DashboardValidationError:
        message = f"An address needs 1 to {MAX_ADDRESS_LENGTH} characters"
        connection.send_error(msg["id"], "invalid_address", message)
        return
    try:
        small = await async_small_picture(hass, address)
    except ImageSourceError as err:
        connection.send_error(msg["id"], "image_failed", str(err))
        return
    connection.send_result(
        msg["id"],
        {
            "picture": f"data:image/jpeg;base64,{b64encode(small.jpeg).decode()}",
            "width": small.width,
            "height": small.height,
        },
    )


def async_register_image_commands(hass: HomeAssistant) -> None:
    """Register the command for the small picture of a photo."""
    websocket_api.async_register_command(hass, websocket_image_preview)
