"""The WebSocket commands that copy the schedule of a display to another one."""

from __future__ import annotations

from typing import Any, Final

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

from .const import DOMAIN
from .schedule_copies import CopyRequest, async_copy_schedule, review_copy
from .websocket_displays import answered_errors

COPY_FIELDS: Final[dict[Any, object]] = {
    vol.Required("from_device_id"): str,
    vol.Required("to_device_id"): str,
    # Only if the turns of the list need another one than the display has. Checked where
    # it is used, like a schedule.
    vol.Optional("minimum_minutes"): object,
}


def _request(msg: dict[str, Any]) -> CopyRequest:
    return CopyRequest(
        msg["from_device_id"], msg["to_device_id"], msg.get("minimum_minutes")
    )


@websocket_api.websocket_command(
    {vol.Required("type"): "opendisplay_studio/review_schedule_copy", **COPY_FIELDS}
)
@websocket_api.require_admin
@callback
def websocket_review_schedule_copy(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Tell what a copy would change, and what stands in its way. Nothing is stored."""
    with answered_errors(connection, msg, "invalid_schedule"):
        connection.send_result(msg["id"], review_copy(hass, _request(msg)).as_dict())


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/copy_display_schedule",
        **COPY_FIELDS,
        # What the review came with, so that nobody confirms what he did not see.
        vol.Required("token"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_copy_display_schedule(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Replace the schedule of a display with that of another one, all or nothing."""
    request = _request(msg)
    with answered_errors(connection, msg, "invalid_schedule"):
        await async_copy_schedule(hass, request, msg["token"])
        schedule = hass.data[DOMAIN].schedules.get(request.target_id)
        connection.send_result(msg["id"], {"schedule": schedule and schedule.as_dict()})


def async_register_schedule_copy_commands(hass: HomeAssistant) -> None:
    """Register the commands about copies of a schedule."""
    websocket_api.async_register_command(hass, websocket_review_schedule_copy)
    websocket_api.async_register_command(hass, websocket_copy_display_schedule)
