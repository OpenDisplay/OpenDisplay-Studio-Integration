"""The action `opendisplay_studio.show_message` for automations and scripts."""

from __future__ import annotations

from datetime import timedelta
from typing import TYPE_CHECKING, Any, Final

import voluptuous as vol
from homeassistant.core import SupportsResponse, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import config_validation as cv
from homeassistant.util import dt as dt_util

from .const import DOMAIN
from .message_picture import message_text
from .running_rules import TooManyMessagesError
from .send_action import error_for_all, local_text, paused_result
from .send_checks import check_display, known_name, ready_dashboard, refusal
from .send_history import Cause
from .validation import DashboardValidationError
from .what_runs import MESSAGE_PREFIX

if TYPE_CHECKING:
    from datetime import datetime

    from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse

    from . import OpenDisplayStudioData

SERVICE_SHOW_MESSAGE: Final = "show_message"
SHORTEST: Final = timedelta(minutes=1)
LONGEST: Final = timedelta(days=7)


def _text(value: str) -> str:
    try:
        return message_text(value)
    except DashboardValidationError as err:
        raise vol.Invalid(str(err)) from err


SHOW_MESSAGE_SCHEMA: Final = vol.Schema(
    {
        vol.Required("device_id"): vol.All(
            cv.ensure_list, vol.Length(min=1), [cv.string]
        ),
        vol.Required("message"): vol.All(cv.string, _text),
        vol.Optional("duration", default=timedelta(minutes=10)): vol.All(
            cv.time_period, vol.Range(min=SHORTEST, max=LONGEST)
        ),
    }
)


@callback
def _show_messages(call: ServiceCall) -> ServiceResponse:
    """
    Show a text on displays for a while, and say until when.

    It is drawn and sent after this answer. Every display is tried. If any of them
    cannot show it, the action fails after the last one.
    """
    studio: OpenDisplayStudioData = call.hass.data[DOMAIN]
    if not studio.running_rules.is_open:
        raise refusal("studio_turned_off")
    device_ids = list(dict.fromkeys(call.data["device_id"]))
    errors: list[HomeAssistantError] = []
    results: dict[str, Any] = {}
    for device_id in device_ids:
        try:
            results[device_id] = _show_on(call, studio, device_id)
        except HomeAssistantError as err:
            errors.append(err)
    if errors:
        raise error_for_all(errors, len(device_ids), "messages_failed")
    return {"results": results}


def _show_on(
    call: ServiceCall, studio: OpenDisplayStudioData, device_id: str
) -> dict[str, str]:
    """Show the message on one display, or raise why that cannot be."""
    name = known_name(call.hass, device_id)
    _check_return(call.hass, studio, device_id, name)
    paused = studio.pauses.current(device_id)
    if paused is not None:
        send = studio.send_log.begin(device_id, Cause("message"), MESSAGE_PREFIX, "")
        studio.send_log.end(send, "paused")
        return paused_result(paused)
    text, duration = call.data["message"], call.data["duration"]
    try:
        ends_at = studio.running_rules.show_message(
            device_id, text, duration, call.context
        )
    except TooManyMessagesError as err:
        time = _next_minute(err.until)
        raise refusal("too_many_messages", display=name, time=time) from err
    return {"status": "accepted", "ends_at": local_text(ends_at)}


def _check_return(
    hass: HomeAssistant, studio: OpenDisplayStudioData, device_id: str, name: str
) -> None:
    """Raise if no dashboard can follow, because then the message would stay."""
    dashboard_id = studio.schedules.normal_dashboard_id(device_id)
    if dashboard_id is None:
        raise refusal("no_usual_dashboard", display=name)
    dashboard = ready_dashboard(studio.dashboards, dashboard_id)
    check_display(hass, dashboard, device_id)


def _next_minute(moment: datetime) -> str:
    """Return the time for people, and never one that is too early."""
    rounded_up = moment + SHORTEST - timedelta.resolution
    return dt_util.as_local(rounded_up).strftime("%H:%M")


@callback
def async_register_message_action(hass: HomeAssistant) -> None:
    """Offer the action. Its description is the one of `services.yaml`."""
    hass.services.async_register(
        DOMAIN,
        SERVICE_SHOW_MESSAGE,
        _show_messages,
        schema=SHOW_MESSAGE_SCHEMA,
        supports_response=SupportsResponse.OPTIONAL,
    )
