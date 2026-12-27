"""The schedule of a display is copied to another one, after a review."""

from __future__ import annotations

from copy import deepcopy
from dataclasses import replace
from typing import TYPE_CHECKING, Any
from unittest.mock import patch

import pytest
from homeassistant.core import Context
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.storage import Store

from custom_components.opendisplay_studio.const import DOMAIN
from custom_components.opendisplay_studio.list_places import ListPlaces
from custom_components.opendisplay_studio.running_rules import RUNNING_KEY
from custom_components.opendisplay_studio.schedule_changes import async_change_schedule
from custom_components.opendisplay_studio.schedule_copies import (
    CopyRequest,
    async_copy_schedule,
    review_copy,
)
from custom_components.opendisplay_studio.schedule_store import (
    SCHEDULES_KEY,
    ScheduleStore,
)

from . import test_auto_refresh as refreshing
from . import test_paced_sends as paced
from . import test_running_rules as running
from . import test_update_problems as failing
from .test_paced_sends import at
from .test_running_rules import be_off
from .test_send_dashboard import SMALL, add_display, entry_of
from .test_send_log import Log
from .test_unchanged_pictures import HacsUploads

if TYPE_CHECKING:
    from collections.abc import Callable, Coroutine

    from homeassistant.core import HomeAssistant

    from .test_paced_sends import Call, Home
    from .test_running_rules import Wall
    from .test_update_problems import Problems

home = paced.home
call = paced.call
kept = refreshing.kept
wall = running.wall
log = running.log
studio_entry = failing.studio_entry
problems = failing.problems

SCHEDULE = "set_display_schedule"
RULE = "set_display_rule"
REVIEW = "review_schedule_copy"
COPY = "copy_display_schedule"
QUIET = {"from": "22:00", "to": "06:00"}
DOOR = {"trigger": "state", "entity_id": ["binary_sensor.door"], "to": ["on"]}


def rule(name: str, show: dict[str, Any], **fields: Any) -> dict[str, Any]:
    return {
        "name": name,
        "enabled": True,
        "triggers": [DOOR],
        "show": show,
        "forMinutes": None,
        "until": None,
        "urgent": False,
        **fields,
    }


def without_ids(entry: dict[str, Any]) -> dict[str, Any]:
    """Return a stored schedule without what every copy has of its own."""
    entry = deepcopy(entry)
    for one in (*entry.get("list", []), *entry.get("rules", [])):
        del one["id"]
    return entry


def ids_in(entry: dict[str, Any]) -> set[str]:
    return {one["id"] for one in (*entry.get("list", []), *entry.get("rules", []))}


class Pair:
    """The hall display, whose schedule goes to the kitchen."""

    def __init__(self, home: Home, call: Call, files: dict[str, Any]) -> None:
        self.home = home
        self.hall = home.hall
        self.kitchen = add_display(home.hass, "Kitchen")
        self.fields = {"from_device_id": self.hall, "to_device_id": self.kitchen}
        self.call = call
        self.files = files

    async def set(self, device_id: str, *rules: dict[str, Any], **changes: Any) -> None:
        answer = await self.call(SCHEDULE, device_id=device_id, **changes)
        assert answer["success"], answer
        for one in rules:
            answer = await self.call(RULE, device_id=device_id, rule=one)
            assert answer["success"], answer

    def stored(self, device_id: str) -> dict[str, Any]:
        entry: dict[str, Any] = self.files[SCHEDULES_KEY]["data"]["displays"][device_id]
        return deepcopy(entry)

    async def store(self, **entries: Any) -> None:
        """Put entries in the file that no command would store."""
        displays = {getattr(self, name): value for name, value in entries.items()}
        self.files[SCHEDULES_KEY] = {"version": 1, "data": {"displays": displays}}
        self.home.studio.schedules = ScheduleStore(self.home.hass)
        await self.home.studio.schedules.async_load()

    async def review(self, **more: Any) -> dict[str, Any]:
        answer = await self.call(REVIEW, **self.fields, **more)
        assert answer["success"], answer
        result: dict[str, Any] = answer["result"]
        return result

    async def copy(self, token: str, **more: Any) -> str | None:
        """Copy it, and return the code if that is refused."""
        answer = await self.call(COPY, **{**self.fields, "token": token, **more})
        return None if answer["success"] else answer["error"]["code"]


@pytest.fixture
def pair(home: Home, call: Call, hass_storage: dict[str, Any]) -> Pair:
    return Pair(home, call, hass_storage)


@pytest.mark.parametrize("uses_list", [True, False])
async def test_everything_but_what_belongs_to_the_display_is_copied(
    pair: Pair, *, uses_list: bool
) -> None:
    x, y, old = [(await pair.home.save(name))["id"] for name in ("X", "Y", "Old")]
    turns = [{"dashboardId": y, "minutes": 40}, {"dashboardId": x, "minutes": None}]
    rules = [
        rule("Door", {"dashboardId": x}, forMinutes=10, urgent=True),
        rule("Off", {"dashboardId": None}, until="09:00", enabled=False),
        rule("Next", {"move": "next"}),
    ]
    await pair.set(pair.hall, list=turns, longestMinutes=90, minimumMinutes=5)
    # With one dashboard the list is kept aside, and here nothing is refreshed.
    single = {"dashboardId": x, "automatic": False}
    changes = {"quietHours": QUIET} if uses_list else single
    await pair.set(pair.hall, *rules, **changes)
    old_rule = rule("Old", {"dashboardId": None})
    minimum = {"minimumMinutes": 20, "quietHours": {"from": "01:00", "to": "02:00"}}
    await pair.set(pair.kitchen, old_rule, dashboardId=old, **minimum)
    edges = {"top": 9, "right": 0, "bottom": 0, "left": 0}
    kitchen = {"device_id": pair.kitchen}
    await pair.call("set_display_margins", **kitchen, margins=edges)
    await pair.call("set_display_battery_mark", **kitchen, shown=False)
    await pair.call("pause_display", **kitchen, minutes=60)
    files = deepcopy(pair.files)
    source = pair.stored(pair.hall)

    review = await pair.review()

    # Whoever cancels now has changed nothing.
    assert pair.files == files
    assert review["problems"] == review["notes"] == []
    before = pair.stored(pair.kitchen)
    old_rules = before.pop("rules")
    assert review["before"] == {"schedule": before, "rules": old_rules}
    after = {**source, "minimumMinutes": 20}
    assert review["after"] == {"rules": after.pop("rules"), "schedule": after}
    assert await pair.copy(review["token"]) is None
    assert pair.stored(pair.hall) == source
    stored = pair.stored(pair.kitchen)
    assert without_ids(stored) == without_ids({**source, "minimumMinutes": 20})
    assert len(ids_in(stored)) == 5
    assert ids_in(stored).isdisjoint(ids_in(source))
    unchanged = pair.files.keys() - {SCHEDULES_KEY, RUNNING_KEY}
    assert f"{DOMAIN}.pauses" in unchanged
    assert {key: pair.files[key] for key in unchanged} == {
        key: files[key] for key in unchanged
    }


async def test_one_dashboard_that_does_not_fit_refuses_all_of_it(
    hass: HomeAssistant, pair: Pair
) -> None:
    fits, small, draft = [await pair.home.save(name) for name in ("X", "Small", "Dr")]
    [gone] = [await pair.home.save("Gone")]
    turns = [{"dashboardId": one["id"], "minutes": None} for one in (fits, draft)]
    off = rule("Off", {"dashboardId": small["id"]}, enabled=False)
    door = rule("Door", {"dashboardId": gone["id"]})
    await pair.set(pair.hall, off, door, list=turns)
    dashboards = pair.home.studio.dashboards
    # It still fits the hall, because it was made for that.
    display = {**small["display"], "width": SMALL[0], "height": SMALL[1]}
    await dashboards.async_update(small["id"], {**small, "display": display})
    await dashboards.async_update(draft["id"], {**draft, "status": "draft"})
    await dashboards.async_delete(gone["id"])
    files = deepcopy(pair.files)
    stored = pair.stored(pair.hall)

    review = await pair.review()

    off, door = stored["rules"]
    assert review["problems"] == [
        {
            "code": "dashboard_draft",
            "place": "list",
            "entryId": stored["list"][1]["id"],
            "dashboardId": draft["id"],
            "dashboardName": "Dr",
        },
        {
            "code": "display_size",
            "place": "rule",
            "ruleId": off["id"],
            "ruleName": "Off",
            "dashboardId": small["id"],
            "dashboardName": "Small",
            "displaySize": "800 x 480",
            "pictureSize": f"{SMALL[0]} x {SMALL[1]}",
        },
        {
            "code": "dashboard_unknown",
            "place": "rule",
            "ruleId": door["id"],
            "ruleName": "Door",
            "dashboardId": gone["id"],
            "dashboardName": None,
        },
    ]
    answer = await pair.call(COPY, **pair.fields, token=review["token"])
    assert answer["error"]["code"] == "copy_refused"
    message = answer["error"]["message"]
    assert "Off, Small: display_size" in message
    assert "Door: dashboard_unknown" in message
    assert not any(one["id"] in message for one in (fits, small, draft, gone))
    assert pair.files == files

    # Now less stands in the way than was shown, and no schedule was changed.
    known = dashboards.get(draft["id"])
    assert known is not None
    await dashboards.async_update(draft["id"], {**known, "status": "ready"})
    assert await pair.copy(review["token"]) == "schedule_changed"


async def test_the_times_of_the_other_display(pair: Pair) -> None:
    """The kitchen is updated every 15 minutes at most, unless the user allows more."""
    x, y = [await pair.home.save(name) for name in "XY"]
    turns = [{"dashboardId": x["id"], "minutes": 10}, {"dashboardId": y["id"]}]
    turns[1]["minutes"] = None
    await pair.set(pair.hall, list=turns, minimumMinutes=5, longestMinutes=8)
    entry = pair.stored(pair.hall)["list"][0]

    review = await pair.review()

    assert review["notes"] == [{"code": "longest_raised", "from": 8, "to": 15}]
    assert review["after"]["schedule"]["minimumMinutes"] is None
    problem = {"entryId": entry["id"], "dashboardId": x["id"], "dashboardName": "X"}
    times = {"minutes": 10, "minimumMinutes": 15}
    assert review["problems"] == [
        {"code": "turn_too_short", "place": "list", **problem, **times}
    ]
    assert await pair.copy(review["token"]) == "turn_too_short"
    # What the user allows is part of what was shown.
    assert await pair.copy(review["token"], minimum_minutes=10) == "schedule_changed"
    allowed = await pair.review(minimum_minutes=10)
    assert allowed["problems"] == []
    assert await pair.copy(allowed["token"], minimum_minutes=10) is None
    stored = pair.stored(pair.kitchen)
    assert (stored["minimumMinutes"], stored["longestMinutes"]) == (10, 10)

    # A list that is kept aside is in nobody's way.
    await pair.set(pair.hall, dashboardId=x["id"])
    again = {"minimumMinutes": None, "longestMinutes": None}
    await pair.set(pair.kitchen, dashboardId=x["id"], **again)
    assert (await pair.review())["problems"] == []


async def test_only_what_was_shown_is_copied(pair: Pair) -> None:
    x, y = [(await pair.home.save(name))["id"] for name in "XY"]
    await pair.set(pair.hall, dashboardId=x)
    for device_id in (pair.hall, pair.kitchen):
        token = (await pair.review())["token"]
        await pair.set(device_id, dashboardId=y)
        assert await pair.copy(token) == "schedule_changed"
        assert pair.stored(device_id)["dashboardId"] == y

    await pair.set(pair.kitchen, dashboardId=x)
    token = (await pair.review())["token"]
    assert await pair.copy(token, minimum_minutes=30) == "schedule_changed"
    with patch.object(Store, "async_save", side_effect=HomeAssistantError("full")):
        assert await pair.copy(token) == "save_unconfirmed"
    schedule = pair.home.studio.schedules.get(pair.kitchen)
    assert schedule is not None
    assert schedule.dashboard_id == x


async def test_more_than_a_display_can_have(pair: Pair) -> None:
    x = (await pair.home.save("X"))["id"]
    turns = [{"id": str(n), "dashboardId": x, "minutes": 30} for n in range(21)]
    rules = [{"id": str(n), **rule("R", {"dashboardId": x})} for n in range(21)]
    for known, is_refused in (
        ({"list": turns}, True),
        ({"list": turns[:20], "rules": rules}, True),
        ({"list": turns[:20], "rules": rules[:20]}, False),
    ):
        await pair.store(hall=known)
        answer = await pair.call(REVIEW, **pair.fields)
        assert answer["success"] is not is_refused
        if is_refused:
            assert answer["error"]["code"] == "invalid_schedule"
            assert "Kitchen: a " in answer["error"]["message"]


async def test_what_is_damaged(pair: Pair) -> None:
    x = (await pair.home.save("X"))["id"]
    turn = {"id": "one", "dashboardId": x, "minutes": None}
    good = {"id": "good", **rule("Good", {"dashboardId": x})}
    broken = {**good, "id": "broken", "name": "Broken", "until": "noon"}
    known = {"list": [turn, {"id": "two"}], "rules": [broken, good]}
    await pair.store(hall=known, kitchen={"dashboardId": 7, "newer": 1})

    review = await pair.review()

    assert review["before"] is None
    [target, turns, left_out] = review["notes"]
    assert target == {"code": "target_damaged"}
    assert turns == {"code": "turns_left_out", "count": 1}
    assert (left_out["code"], left_out["ruleName"]) == ("rule_left_out", "Broken")
    assert await pair.copy(review["token"]) is None
    stored = pair.stored(pair.kitchen)
    assert [one["dashboardId"] for one in stored["list"]] == [x]
    assert [one["name"] for one in stored["rules"]] == ["Good"]

    await pair.store(hall={"dashboardId": 7}, kitchen={"dashboardId": x})
    error = (await pair.call(REVIEW, **pair.fields))["error"]
    assert error["code"] == "invalid_schedule"
    assert "7" not in error["message"]


async def test_what_cannot_be_copied(hass: HomeAssistant, pair: Pair) -> None:
    async def code(**more: Any) -> str:
        answer = await pair.call(REVIEW, **{**pair.fields, **more})
        reviewed = answer["error"]["code"]
        assert await pair.copy("old", **more) == reviewed
        return str(reviewed)

    x = await pair.home.save("X")
    # Quiet hours alone would take the dashboard away from the kitchen.
    await pair.set(pair.hall, quietHours=QUIET)
    assert await code() == "no_schedule"
    await pair.set(pair.hall, dashboardId=x["id"])
    assert await code(to_device_id=pair.hall) == "same_display"
    assert await code(to_device_id="gone") == "display_unknown"
    assert await code(minimum_minutes=True) == "invalid_schedule"
    attic = add_display(hass, "Attic", loaded=False)
    assert await code(to_device_id=attic) == "display_unavailable"


@pytest.mark.usefixtures("studio")
@pytest.mark.parametrize(("command", "more"), [(REVIEW, {}), (COPY, {"token": "old"})])
async def test_only_for_administrators(
    hass_ws_client: Callable[..., Coroutine[Any, Any, Any]],
    hass_read_only_access_token: str,
    command: str,
    more: dict[str, Any],
) -> None:
    client = await hass_ws_client(access_token=hass_read_only_access_token)

    await client.send_json_auto_id(
        {
            "type": f"{DOMAIN}/{command}",
            "from_device_id": "hall",
            "to_device_id": "kitchen",
            **more,
        }
    )

    assert (await client.receive_json())["error"]["code"] == "unauthorized"


async def test_the_buttons_are_those_of_the_other_display(
    hass: HomeAssistant, pair: Pair
) -> None:
    def add(name: str, key: str, **more: Any) -> er.RegistryEntry:
        device_id = getattr(pair, name)
        return er.async_get(hass).async_get_or_create(
            "event",
            # Studio itself has the one for taps and swipes.
            "opendisplay_studio" if key == "touch" else "opendisplay",
            f"{name}-{key}",
            config_entry=entry_of(hass, device_id),
            device_id=device_id,
            suggested_object_id=f"{name}_{key}",
            **more,
        )

    first, touch, second = [add("hall", one) for one in ("button_0_1", "touch_0", "z")]
    swipes = add("hall", "touch")
    add("hall", "button_0_0")
    add("kitchen", "touch")
    add("kitchen", "button_0_1")
    add("kitchen", "touch_0")
    add("kitchen", "z", disabled_by=er.RegistryEntryDisabler.USER)

    def state(*entity_ids: str) -> dict[str, Any]:
        return {"trigger": "state", "entity_id": [*entity_ids]}

    def tap(entity_id: str) -> dict[str, Any]:
        # The area has the name of an entity, and keeps it.
        return {
            "trigger": "event.received",
            "target": {"entity_id": [entity_id]},
            "options": {"event_type": ["event.hall_button_0_0"]},
        }

    def template(text: str) -> dict[str, Any]:
        return {"trigger": "template", "value_template": text}

    # Another entity whose ID begins like that of a button.
    listed = "{{ 'a,event.hall_button_0_1,b' == states('sensor.note') }}"
    text = {"trigger": "event", "event_type": "x"}
    text["event_data"] = {"text": "hi, EVENT.HALL_TOUCH_0, 123"}
    longer = template("{{ is_state('event.hall_button_0_1_2', 'on') }}")
    named = template("{{ states('event.Hall_button_0_1') }}")
    x = (await pair.home.save("X"))["id"]
    triggers = {
        "Pressed": [state(first.entity_id, "sensor.hall"), state(touch.entity_id)],
        # Home Assistant takes all of these.
        "Nested": [
            {"triggers": [state("Event.Hall_Button_0_1")]},
            {"trigger": "state", "entity_id": "Sensor.A, EVENT.hall_touch_0"},
        ],
        "Swiped": [tap(swipes.entity_id)],
        "Only there": [state(second.entity_id)],
        "Template": [named],
        "Listed": [template(listed)],
        "Text": [text],
        "Longer": [longer],
        "Display": [
            {"trigger": "event", "event_type": "x", "event_data": {"id": pair.hall}}
        ],
    }
    rules = [
        rule(name, {"dashboardId": x}, triggers=one) for name, one in triggers.items()
    ]
    await pair.set(pair.hall, *rules, dashboardId=x)
    ids = {one["name"]: one["id"] for one in pair.stored(pair.hall)["rules"]}

    review = await pair.review()

    def note(code: str, name: str, **more: str) -> dict[str, str]:
        return {"code": code, "ruleId": ids[name], "ruleName": name, **more}

    pairs = [
        {"from": f"event.hall_{key}", "to": f"event.kitchen_{key}"}
        for key in ("button_0_1", "touch_0")
    ]
    assert review["notes"] == [
        *(
            note("button_replaced", name, **one)
            for name in ("Pressed", "Nested")
            for one in pairs
        ),
        note(
            "button_replaced",
            "Swiped",
            **{"from": "event.hall_touch", "to": "event.kitchen_touch"},
        ),
        *(
            note("source_named", name)
            for name in ("Only there", "Template", "Listed", "Text", "Display")
        ),
    ]
    assert await pair.copy(review["token"]) is None
    stored = {
        one["name"]: one["triggers"] for one in pair.stored(pair.kitchen)["rules"]
    }
    pressed = [
        state("event.kitchen_button_0_1", "sensor.hall"),
        state("event.kitchen_touch_0"),
    ]
    nested = [
        {"triggers": [state("event.kitchen_button_0_1")]},
        {"trigger": "state", "entity_id": "Sensor.A, event.kitchen_touch_0"},
    ]
    swiped = [tap("event.kitchen_touch")]
    assert stored == {
        **triggers,
        "Pressed": pressed,
        "Nested": nested,
        "Swiped": swiped,
    }


def morning(*minutes: int) -> list[dict[str, Any]]:
    """Return a trigger for some minutes after ten."""
    times = [at(minute).strftime("%H:%M") for minute in minutes]
    return [{"trigger": "time", "at": times}]


class TestWhileItRuns:
    @pytest.fixture
    def kitchen(self, wall: Wall) -> str:
        return add_display(wall.hass, "Kitchen")

    async def copy(self, wall: Wall, kitchen: str) -> None:
        request = CopyRequest(wall.hall, kitchen)
        token = review_copy(wall.hass, request).token
        await async_copy_schedule(wall.hass, request, token)
        await wall.home.settle()

    def target(self, wall: Wall, device_id: str) -> str:
        target = wall.studio.running_rules.target(device_id)
        assert target is not None
        [name] = [
            name
            for name, one in wall.dashboards.items()
            if one["id"] == target.dashboard_id
        ]
        return name

    @pytest.mark.parametrize("has_morning", [True, False])
    async def test_what_ran_there_ends_and_the_copy_begins(
        self, wall: Wall, kitchen: str, log: Log, *, has_morning: bool
    ) -> None:
        uploads = HacsUploads(wall.hass)
        names = ("A", "B", "C", "D")
        wall.dashboards = {name: await wall.kept.save(name) for name in names}

        async def take_turns(device_id: str, *shown: str) -> None:
            turns = [
                {"dashboardId": wall.dashboards[name]["id"], "minutes": 30}
                for name in shown
            ]
            changes = {"list": turns, "minimumMinutes": 1}
            await async_change_schedule(wall.hass, device_id, changes)
            await wall.kept.settle()

        if has_morning:
            await take_turns(wall.hall, "A", "B")
        else:
            await wall.kept.show(wall.dashboards["A"])
        await take_turns(kitchen, "C", "D")
        # Its second dashboard has its turn, which says nothing about the new list.
        await wall.until(35)
        assert self.target(wall, kitchen) == "D"
        await wall.add("R", device_id=kitchen)
        assert wall.begin("R", kitchen)
        await wall.until(40)
        assert uploads.pictures[kitchen] == await wall.picture("R")
        await wall.add("Door", 60)
        await wall.start("Door")
        if has_morning:
            await wall.add("M", 20, triggers=morning(30))

        await self.copy(wall, kitchen)
        place = wall.studio.running_rules.places.stored(kitchen) or {}
        await wall.until(41)

        # It began at half past, before the copy was there. The door did not open again.
        now = "M" if has_morning else "A"
        assert self.target(wall, kitchen) == now
        assert uploads.pictures[kitchen] == await wall.picture(now)
        schedule = wall.studio.schedules.get(kitchen)
        assert schedule is not None
        assert place.get("entryId") == next((e.id for e in schedule.entries), None)
        causes = [send["cause"] for send in await log.sends(kitchen)]
        assert causes[0] == ("rule" if has_morning else "chosen")
        assert self.target(wall, wall.hall) == "Door"

        await wall.until(51)
        assert uploads.pictures[kitchen] == await wall.picture("A")
        assert uploads.pictures[wall.hall] == await wall.picture("Door")

    @pytest.mark.parametrize("is_copy", [True, False])
    @pytest.mark.parametrize(
        ("options", "sends"),
        [
            ({"automatic": True, "was_drawn": True}, 1),
            ({"automatic": True, "was_drawn": False}, 1),
            ({"automatic": False, "was_drawn": True}, 0),
            ({"automatic": False, "was_drawn": False}, 0),
        ],
    )
    async def test_what_waited_for_a_rule_is_only_chosen_now(
        self,
        wall: Wall,
        log: Log,
        options: dict[str, bool],
        sends: int,
        *,
        is_copy: bool,
    ) -> None:
        """A copy and a choice by hand are the same."""
        uploads = HacsUploads(wall.hass)
        kitchen = add_display(wall.hass, "Kitchen")
        automatic = {"automatic": options["automatic"]}
        await wall.show_normal(**automatic)
        wall.dashboards["C"] = await wall.kept.save("C")
        pauses = wall.studio.pauses
        if not options["was_drawn"]:
            await pauses.async_pause(kitchen, "Kitchen", None)
        await wall.kept.show(wall.dashboards["C"], kitchen, minimumMinutes=1)
        await wall.until(2)
        await pauses.async_pause(kitchen, "Kitchen", None)
        before = await log.sends(kitchen)
        assert len(before) == options["was_drawn"]
        await wall.add("R", 60, shows="N", is_urgent=True, device_id=kitchen)
        assert wall.begin("R", kitchen)
        await wall.until(6)

        if is_copy:
            await self.copy(wall, kitchen)
        else:
            changes = {"dashboardId": wall.dashboards["N"]["id"], **automatic}
            await async_change_schedule(wall.hass, kitchen, changes)
        await pauses.async_resume(kitchen, "Kitchen")
        await wall.until(30)

        after = await log.sends(kitchen)
        news = after[: len(after) - len(before)]
        assert [send["cause"] for send in news] == ["chosen"] * sends
        if sends:
            assert uploads.pictures[kitchen] == await wall.picture("N")

    @pytest.mark.parametrize("is_copy", [True, False])
    async def test_a_rule_that_ran_before_a_restart_leaves_no_hurry(
        self, wall: Wall, problems: Problems, *, is_copy: bool
    ) -> None:
        uploads = HacsUploads(wall.hass)
        kitchen = add_display(wall.hass, "Kitchen")
        await wall.show_normal()
        for name in ("C", "R"):
            wall.dashboards[name] = await wall.kept.save(name)
        await wall.kept.show(wall.dashboards["C"], kitchen)
        await wall.until(5)
        # So the change is still to come, whenever that is looked at.
        uploads.errors[kitchen] = HomeAssistantError("not in reach")
        await wall.add("R", 600, shows="N", is_urgent=True, device_id=kitchen)
        assert wall.begin("R", kitchen)
        await be_off(wall, problems, 10, 15)
        rules = wall.studio.running_rules
        rules.look_again(kitchen)
        before = rules._changes[kitchen]
        assert (before.cause.kind, before.pace) == ("start", "at_once")

        if is_copy:
            await self.copy(wall, kitchen)
        else:
            changes = {"dashboardId": wall.dashboards["N"]["id"]}
            await async_change_schedule(wall.hass, kitchen, changes)

        assert rules.still_running(kitchen) == ()
        assert kitchen not in rules._changes

    @pytest.mark.parametrize("is_copy", [True, False])
    @pytest.mark.parametrize("shows_rule", [True, False])
    async def test_a_press_is_not_for_another_dashboard(
        self, wall: Wall, *, is_copy: bool, shows_rule: bool
    ) -> None:
        """Y is chosen while a press waits for X, the usual one until then."""
        uploads = HacsUploads(wall.hass)
        kitchen = add_display(wall.hass, "Kitchen")
        await wall.show_normal()
        wall.dashboards["X"] = await wall.kept.save("X")
        await wall.kept.show(wall.dashboards["X"], kitchen)
        await wall.until(2)
        if shows_rule:
            await wall.add("D", 60, is_urgent=True, device_id=kitchen)
            assert wall.begin("D", kitchen)
            await wall.until(4)
        uploads.errors[kitchen] = HomeAssistantError("not in reach")
        wall.hass.states.async_set("sensor.temperature", "9")
        await wall.add("R", 60, shows=None, device_id=kitchen)
        assert wall.begin("R", kitchen, is_press=True, context=Context())
        rules = wall.studio.running_rules
        assert rules._changes[kitchen].is_press

        if is_copy:
            request = CopyRequest(wall.hall, kitchen)
            token = review_copy(wall.hass, request).token
            await async_copy_schedule(wall.hass, request, token)
        else:
            changes = {"dashboardId": wall.dashboards["N"]["id"]}
            await async_change_schedule(wall.hass, kitchen, changes)

        change = rules._changes.get(kitchen)
        assert (change is not None) is shows_rule
        if change is not None:
            assert change.is_return
            assert (change.pace, change.cause.kind) == ("paced", "chosen")
            assert (change.is_press, change.has_fired) == (False, False)
            assert change.context is None

    async def test_nobody_sees_the_new_list_with_the_old_rules(
        self, wall: Wall, kitchen: str
    ) -> None:
        HacsUploads(wall.hass)
        await wall.show_normal()
        ids = {name: (await wall.kept.save(name))["id"] for name in ("A", "B", "C")}
        turns = [{"dashboardId": ids[name], "minutes": 30} for name in ("A", "B")]
        changes = {"dashboardId": None, "list": turns}
        await async_change_schedule(wall.hass, wall.hall, changes)
        await wall.add("New")
        await async_change_schedule(wall.hass, kitchen, {"dashboardId": ids["C"]})
        await wall.add("Old", 60, device_id=kitchen)
        assert wall.begin("Old", kitchen)
        studio, seen = wall.studio, []

        def names() -> list[str]:
            schedule = studio.schedules.get(kitchen)
            assert schedule is not None
            return [rule.name for rule in schedule.enabled_rules]

        def triggers() -> list[Any]:
            schedule = studio.schedules.get(kitchen)
            assert schedule is not None
            return [rule.triggers for rule in schedule.enabled_rules]

        def note(device_id: str) -> None:
            if device_id == kitchen:
                running = studio.running_rules.describe(kitchen)
                seen.append((names(), running))

        studio.running_rules.places.async_listen(note)
        await self.copy(wall, kitchen)
        assert seen[0] == (["New"], None)

        await wall.change("New", triggers=morning(40))
        broken = patch.object(ListPlaces, "forget", side_effect=RuntimeError)
        with broken, pytest.raises(RuntimeError):
            await self.copy(wall, kitchen)
        assert triggers() == [morning(40)]

    async def test_a_paused_display_stays_paused(
        self, wall: Wall, kitchen: str
    ) -> None:
        uploads = HacsUploads(wall.hass)
        await wall.show_normal()
        await wall.studio.pauses.async_pause(kitchen, "Kitchen", None)

        await self.copy(wall, kitchen)
        await wall.until(20)
        assert kitchen not in uploads.pictures
        await wall.studio.pauses.async_resume(kitchen, "Kitchen")
        await wall.until(21)

        assert uploads.pictures[kitchen] == await wall.picture("N")

    @pytest.mark.parametrize("edits_copy", [True, False])
    async def test_an_edit_after_it_changes_one_of_them_also_after_a_restart(
        self, wall: Wall, kitchen: str, problems: Problems, *, edits_copy: bool
    ) -> None:
        HacsUploads(wall.hass)
        await wall.show_normal()
        await wall.add("M", 5, triggers=morning(30))
        await self.copy(wall, kitchen)
        edited, other = (kitchen, wall.hall) if edits_copy else (wall.hall, kitchen)
        schedules = wall.studio.schedules
        schedule = schedules.get(edited)
        assert schedule is not None
        [rule] = schedule.enabled_rules
        later = replace(rule, triggers=morning(40))
        await schedules.async_replace_rule(edited, "Edited", rule.id, later)

        schedules._entries.clear()
        await schedules.async_load()
        await be_off(wall, problems, 10, 15)

        for minute, shown in ((31, "NM"), (36, "NN"), (41, "MN"), (46, "NN")):
            await wall.until(minute)
            targets = [self.target(wall, one) for one in (edited, other)]
            assert "".join(targets) == shown, minute
