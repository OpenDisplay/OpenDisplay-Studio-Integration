"""The WebSocket command for the test pictures of a display."""

from __future__ import annotations

from functools import partial
from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant

from .calibration_pictures import KINDS, async_draw_calibration_picture
from .native_colors import color_library
from .send_checks import available_display
from .websocket_drawn_pictures import async_answer, async_answer_sending
from .websocket_thumbnails import png_data_url


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/calibration_picture",
        vol.Required("device_id"): str,
        vol.Required("picture"): vol.In(KINDS),
        vol.Optional("language", default="en"): str,
        # Show the edges beside what the frame hides. No other picture has any.
        vol.Optional("beside_frame", default=False): bool,
        # Send it to the display. Without this, only answer how it looks there.
        vol.Optional("send", default=False): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_calibration_picture(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """
    Return a test picture as the display would get it, or send exactly that.

    `rotation` is how far it is turned. `fullColor` says why Studio cannot make the
    colors of this display, None if it can. A failure is only in the log.
    """
    wanted = (msg["device_id"], msg["picture"], msg["language"])
    draw = partial(
        async_draw_calibration_picture, hass, *wanted, beside_frame=msg["beside_frame"]
    )
    if msg["send"]:
        await async_answer_sending(hass, connection, msg, "calibration_picture", draw)
        return

    async def show() -> dict[str, Any]:
        picture = await draw()
        reason = available_display(hass, msg["device_id"])["fullColorReason"]
        return {
            "picture": png_data_url(picture.png),
            "rotation": picture.rotation,
            "fullColor": "no_library" if color_library() is None else reason,
        }

    await async_answer(hass, connection, msg, show)


def async_register_calibration_commands(hass: HomeAssistant) -> None:
    """Register the command about the test pictures."""
    websocket_api.async_register_command(hass, websocket_calibration_picture)
