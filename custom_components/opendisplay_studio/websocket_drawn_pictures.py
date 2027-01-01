"""The answers of the commands that draw a picture of no dashboard for a display."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from homeassistant.exceptions import HomeAssistantError

from .const import LOGGER
from .devices import listed_display
from .private_errors import without_addresses
from .rendering import OdlRenderError
from .send_history import Cause, CauseKind
from .sending import SendRequest, async_send_picture

if TYPE_CHECKING:
    from collections.abc import Awaitable, Callable

    from homeassistant.components.websocket_api import ActiveConnection
    from homeassistant.core import HomeAssistant

    from .kept_pictures import KeptPicture


async def async_answer(
    hass: HomeAssistant,
    connection: ActiveConnection,
    msg: dict[str, Any],
    make: Callable[[], Awaitable[dict[str, Any] | None]],
) -> None:
    """Answer with what `make` returns for a display, or why there is nothing."""
    if listed_display(hass, msg["device_id"]) is None:
        connection.send_error(msg["id"], "no_device", "The display is not available")
        return
    try:
        answer = await make()
    except OdlRenderError as err:
        connection.send_error(msg["id"], "render_failed", without_addresses(err))
        return
    except HomeAssistantError as err:
        LOGGER.warning("No picture for the display: %s", err)
        connection.send_error(msg["id"], "send_failed", str(err))
        return
    connection.send_result(msg["id"], answer)


async def async_answer_sending(
    hass: HomeAssistant,
    connection: ActiveConnection,
    msg: dict[str, Any],
    cause: CauseKind,
    draw: Callable[[], Awaitable[KeptPicture]],
) -> None:
    """
    Send what `draw` returns, also if the display shows it already.

    The answer is empty, unless a newer picture took the place of this one.
    """
    device_id = msg["device_id"]
    context = connection.context(msg)
    request = SendRequest("person", force=True, context=context, cause=Cause(cause))

    async def send() -> dict[str, Any] | None:
        # The panel knows the card by its empty name, and a test picture by this one.
        name = "" if cause == "orientation_card" else cause
        shown: dict[str, str] = {"id": "", "name": name}
        sent = await async_send_picture(hass, device_id, draw, request, shown)
        sent.delivery_to(device_id)
        return {"isReplaced": True} if sent.is_replaced(device_id) else None

    await async_answer(hass, connection, msg, send)
