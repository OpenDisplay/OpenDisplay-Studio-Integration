"""The action `show_message`: who gets a message, and who does not."""

from __future__ import annotations

from datetime import timedelta
from typing import TYPE_CHECKING, Any

import pytest
import voluptuous as vol
from homeassistant.exceptions import HomeAssistantError
from homeassistant.util import dt as dt_util
from homeassistant.util.yaml import load_yaml_dict

from custom_components.opendisplay_studio.const import DOMAIN
from custom_components.opendisplay_studio.diagnostics import (
    async_get_config_entry_diagnostics,
)
from custom_components.opendisplay_studio.schedule_changes import async_change_schedule
from custom_components.opendisplay_studio.send_action import SERVICES_FILE
from custom_components.opendisplay_studio.show_message import SHOW_MESSAGE_SCHEMA

from . import test_running_messages as messages
from .test_paced_sends import at
from .test_send_dashboard import SMALL, Uploads, add_display

if TYPE_CHECKING:
    from homeassistant.config_entries import ConfigEntry

    from .test_running_messages import Messages
    from .test_running_rules import Wall
    from .test_send_log import Log
    from .test_update_problems import Problems

call = messages.call
home = messages.home
kept = messages.kept
wall = messages.wall
log = messages.log
uploads = messages.uploads
problems = messages.problems
studio_entry = messages.studio_entry
shown = messages.messages

WORDS = messages.WORDS


async def show(wall: Wall, *device_ids: str, **fields: Any) -> dict[str, Any]:
    """Call the action for an automation that keeps the response."""
    data = {"device_id": list(device_ids) or wall.hall, "message": WORDS, **fields}
    response = await wall.hass.services.async_call(
        DOMAIN, "show_message", data, blocking=True, return_response=True
    )
    await wall.home.settle()
    assert response is not None
    return dict(response)


def local(minute: float) -> str:
    return dt_util.as_local(at(minute)).isoformat()


def logged_by_studio(caplog: pytest.LogCaptureFixture) -> str:
    """Return what Studio wrote. Home Assistant itself logs each call at DEBUG."""
    records = (one for one in caplog.records if DOMAIN in one.name)
    return "\n".join(map(caplog.handler.format, records))


async def test_from_the_call_to_the_return(
    wall: Wall,
    shown: Messages,
    uploads: Uploads,
    studio_entry: ConfigEntry,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level("DEBUG")
    await messages.begin(wall)
    await wall.until(1)

    response = await show(wall, wall.hall, wall.hall)

    # Each one counts for the limit, also if nobody sees it.
    assert len(wall.studio.running_rules.still_running(wall.hall)) == 1
    accepted = {"status": "accepted", "ends_at": local(11)}
    assert response == {"results": {wall.hall: accepted}}
    assert uploads.pictures[wall.hall] == await shown.picture()
    report = await async_get_config_entry_diagnostics(wall.hass, studio_entry)
    assert WORDS not in str(report)
    await wall.until(12)
    assert uploads.pictures[wall.hall] == await wall.picture("N")
    assert len(uploads.calls) == 3
    assert WORDS not in logged_by_studio(caplog)


REFUSED = {
    "no usual dashboard": (
        'Choose a usual dashboard for the display "Hall" first, so that Studio can '
        "show it again after the message"
    ),
    "a draft": (
        'The dashboard "N" is a Draft. Open it in OpenDisplay Studio and set it to '
        "Ready first"
    ),
    "another size": (
        'The display "Hall" needs a picture of 800 x 480 pixels, but the dashboard '
        '"Small" gives one of 296 x 128'
    ),
    "not reachable": 'The display "Hall" is not available right now',
    "too many": (
        'The display "Hall" took 12 messages within an hour. To spare the '
        "battery it takes the next one at 11:01"
    ),
    "not running": (
        "OpenDisplay Studio is not running, so it cannot show a message. It may still "
        "be starting. If it is turned off, enable it under Devices & services"
    ),
}


@pytest.mark.usefixtures("uploads")
@pytest.mark.parametrize("why", REFUSED)
async def test_what_is_refused(
    wall: Wall,
    shown: Messages,
    problems: Problems,
    caplog: pytest.LogCaptureFixture,
    why: str,
) -> None:
    """Else the message would never end, or would come later than anybody wants it."""
    caplog.set_level("DEBUG")
    await messages.begin(wall)
    await wall.until(1)
    if why == "no usual dashboard":
        nothing = {"dashboardId": None, "automatic": False}
        await async_change_schedule(wall.hass, wall.hall, nothing)
    elif why == "a draft":
        await wall.draft("N")
        # Also in a pause, because the message could not be shown after it either.
        await wall.pause(30)
    elif why == "another size":
        width, height = SMALL
        old = wall.dashboards["N"]
        display = {**old["display"], "deviceId": None, "width": width, "height": height}
        changed = {**old, "name": "Small", "display": display, "items": []}
        await wall.studio.dashboards.async_update(old["id"], changed)
    elif why == "not reachable":
        problems.set_loaded(False)
    elif why == "too many":
        for _ in range(12):
            shown.begin(1, "Another one")
    else:
        wall.studio.auto_refresh.stop()
    await wall.home.settle()
    running = wall.studio.running_rules
    before = running.still_running(wall.hall)

    with pytest.raises(HomeAssistantError) as refused:
        await show(wall)

    assert str(refused.value) == REFUSED[why]
    assert WORDS not in logged_by_studio(caplog)
    assert running.still_running(wall.hall) == before


async def test_only_one_of_four_displays_can_show_it(
    wall: Wall, shown: Messages, uploads: Uploads
) -> None:
    """Each reason names its display."""
    await messages.begin(wall)
    kitchen, office = (add_display(wall.hass, name) for name in ("Kitchen", "Office"))
    for name, device_id in {"Y": kitchen, "Z": office}.items():
        wall.dashboards[name] = await wall.kept.save(name)
        await wall.kept.show(wall.dashboards[name], device_id, automatic=False)
    await wall.draft("Y")
    await wall.studio.dashboards.async_delete(wall.dashboards["Z"]["id"])
    await wall.until(1)

    with pytest.raises(HomeAssistantError) as refused:
        await show(wall, "gone", kitchen, office, wall.hall)

    assert str(refused.value) == (
        "The message could not be shown on these displays:\n"
        "There is no OpenDisplay display with the ID gone\n"
        'Kitchen: The dashboard "Y" is a Draft. Open it in OpenDisplay Studio and set '
        "it to Ready first\n"
        'Choose a usual dashboard for the display "Office" first, so that Studio can '
        "show it again after the message"
    )
    await wall.home.settle()
    assert uploads.pictures[wall.hall] == await shown.picture()


async def test_a_paused_display_gets_none(
    wall: Wall, uploads: Uploads, log: Log
) -> None:
    kitchen = add_display(wall.hass, "Kitchen")
    await messages.begin(wall)
    await wall.kept.show(wall.dashboards["X"], kitchen, automatic=False)
    await wall.until(1)
    await wall.pause(30)
    count = uploads.displays.count(wall.hall)

    response = await show(wall, wall.hall, kitchen, duration={"hours": 1})

    assert response["results"] == {
        wall.hall: {"status": "paused", "resumes_at": local(31)},
        kitchen: {"status": "accepted", "ends_at": local(61)},
    }
    newest = (await log.sends(wall.hall))[0]
    assert messages.is_message_id(newest["dashboardId"])
    assert (newest["cause"], newest["result"]) == ("message", "paused")
    await wall.until(40)
    assert uploads.displays.count(wall.hall) == count


@pytest.mark.parametrize(
    "wrong",
    [
        {"message": ""},
        {"message": WORDS.ljust(501, ".")},
        {"duration": {"seconds": 59}},
        {"duration": {"days": 8}},
        {"duration": {"days": 10**10}},
        {"device_id": []},
    ],
)
def test_a_wrong_call_reaches_no_display(wrong: dict[str, Any]) -> None:
    with pytest.raises(vol.Invalid) as refused:
        SHOW_MESSAGE_SCHEMA({"device_id": "hall", "message": WORDS, **wrong})

    assert WORDS not in str(refused.value)


def test_the_fields_are_those_of_the_editor_for_actions() -> None:
    fields = load_yaml_dict(str(SERVICES_FILE))["show_message"]["fields"]
    is_required = {
        str(key): isinstance(key, vol.Required) for key in SHOW_MESSAGE_SCHEMA.schema
    }
    # Home Assistant makes a number of the template "{{ 5 }}".
    call = SHOW_MESSAGE_SCHEMA({"device_id": "hall", "message": 5})

    assert {
        name: one.get("required", False) for name, one in fields.items()
    } == is_required
    assert {name: one["selector"] for name, one in fields.items()} == {
        "device_id": {"device": {"integration": "opendisplay", "multiple": True}},
        "message": {"text": {"multiline": True}},
        "duration": {"duration": {"enable_day": True}},
    }
    assert call["message"] == "5"
    assert call["duration"] == timedelta(**fields["duration"]["default"])
