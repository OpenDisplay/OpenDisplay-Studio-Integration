"""The WebSocket commands that give the panel the picture at an address."""

from __future__ import annotations

from base64 import b64encode
from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant

from .images import (
    ImageSourceError,
    ImageTooLargeError,
    async_embedded_picture,
    async_small_picture,
)
from .primitives import DEFAULT_PRIMITIVES
from .svg_pictures import (
    DrawingError,
    async_checked_drawing,
    async_png_address,
    is_drawing,
)
from .validation import MAX_EMBEDDED_LENGTH, DashboardValidationError, size_limit

MAX_ADDRESS_LENGTH = DEFAULT_PRIMITIVES.field("dlimg", "url")["maxLength"]
# As large as an element can be on the largest display.
FRAME_SIDE = vol.All(int, vol.Range(min=1, max=size_limit(4096)))


def _checked_address(
    connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> str | None:
    """Return the address of a command as it can be stored, or answer with an error."""
    try:
        address: str = DEFAULT_PRIMITIVES.normalize_field(
            "dlimg", "url", msg["url"], (1, 1)
        )
    except DashboardValidationError:
        message = f"An address needs 1 to {MAX_ADDRESS_LENGTH} characters"
        connection.send_error(msg["id"], "invalid_address", message)
        return None
    return address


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
    address = _checked_address(connection, msg)
    if address is None:
        return
    try:
        if is_drawing(address):
            address = await async_png_address(hass, address, {})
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


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/embed_image",
        # Not checked here, for the same reason.
        vol.Required("url"): str,
        # The size that the picture is shown at.
        vol.Required("width"): FRAME_SIDE,
        vol.Required("height"): FRAME_SIDE,
        # How many characters the pictures inside the dashboard can still have.
        vol.Required("left"): vol.All(int, vol.Range(min=1, max=MAX_EMBEDDED_LENGTH)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_embed_image(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return an address that holds the picture itself. Nothing is stored."""
    address = _checked_address(connection, msg)
    if address is None:
        return
    try:
        frame = (msg["width"], msg["height"])
        url = await async_embedded_picture(hass, address, frame, msg["left"])
    except ImageTooLargeError as err:
        connection.send_error(msg["id"], "image_too_large", str(err))
        return
    except ImageSourceError as err:
        connection.send_error(msg["id"], "image_failed", str(err))
        return
    connection.send_result(msg["id"], {"url": url})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/check_drawing",
        # Not checked here: Home Assistant would log a refused drawing.
        vol.Required("text"): str,
        # How many characters the pictures inside the dashboard can still have.
        vol.Required("left"): vol.All(int, vol.Range(min=0, max=MAX_EMBEDDED_LENGTH)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_check_drawing(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """
    Return the address of a pasted SVG drawing, and a PNG to show. Nothing is stored.

    `width` and `height` are the size that the drawing asks for, and `ignored` names
    what was left out of it.
    """
    try:
        checked = await async_checked_drawing(hass, msg["text"], msg["left"])
    except ImageSourceError as err:
        code = err.code if isinstance(err, DrawingError) else "image_failed"
        connection.send_error(msg["id"], code, str(err))
        return
    connection.send_result(msg["id"], checked)


def async_register_image_commands(hass: HomeAssistant) -> None:
    """Register the commands for a picture in the panel."""
    websocket_api.async_register_command(hass, websocket_check_drawing)
    websocket_api.async_register_command(hass, websocket_embed_image)
    websocket_api.async_register_command(hass, websocket_image_preview)
