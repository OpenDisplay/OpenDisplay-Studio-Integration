"""A display with touch has an event for each tap on an area and each swipe."""

from __future__ import annotations

import asyncio
from datetime import timedelta
from types import SimpleNamespace
from typing import TYPE_CHECKING, Any

import pytest
from homeassistant.core import callback
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util
from opendisplay.models.advertisement import TouchTracker, parse_advertisement
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.opendisplay_studio.const import DOMAIN
from custom_components.opendisplay_studio.dashboards import DashboardStore
from custom_components.opendisplay_studio.rules import Rule
from custom_components.opendisplay_studio.schedule_changes import async_change_schedule
from custom_components.opendisplay_studio.touch_gesture import (
    SWIPES,
    Finger,
    swipe_between,
)
from custom_components.opendisplay_studio.widgets import DEFAULT_REGISTRY

from . import test_delivery_status as delivering
from . import test_shown_areas as shown
from .test_send_dashboard import add_display, entry_of, send
from .test_shown_areas import INSIDE

if TYPE_CHECKING:
    from collections.abc import AsyncIterator

    from homeassistant.core import Event, HomeAssistant

    from .test_delivery_status import SleepingDisplays

pytestmark = pytest.mark.usefixtures("unpaced")

now = delivering.now
started = delivering.started
hall = delivering.hall
displays = delivering.displays

START = 2
# 10 pixels are one millimeter in the tests of the recognizer.
FINE = 10
X, Y = INSIDE
# Where nothing is, more than a finger away from the lamp.
OUTSIDE = (100, 400)
SOON = timedelta(milliseconds=100)
STATES = ("old_state", "new_state")


class Glass:
    """The touch controller and the library, which compares each advertisement."""

    def __init__(self) -> None:
        self.tracker = TouchTracker(0, START)
        self.told(OUTSIDE, contacts=0)

    def told(self, point: tuple[int, int], contacts: int = 1) -> tuple[Any, ...] | None:
        """Return what the library tells of an advertisement that is heard."""
        block = [contacts, *point[0].to_bytes(2, "little")]
        block += point[1].to_bytes(2, "little")
        data = bytes([*bytes(START), *block, *bytes(14 - START - len(block))])
        events = self.tracker.update("AA:BB:CC", parse_advertisement(data))
        return next(((one.event_type, (one.x, one.y)) for one in events), None)

    def lifted(self, point: tuple[int, int]) -> tuple[Any, ...] | None:
        return self.told(point, contacts=6)


def recognized(*told: tuple[float, tuple[int, int], int]) -> str | None:
    """Return what the advertisements that are heard make, each at a second."""
    glass, finger = Glass(), Finger()
    begin = dt_util.utcnow()
    found = None
    for second, point, contacts in told:
        event = glass.told(point, contacts)
        stroke = event and finger.note(*event, begin + timedelta(seconds=second))
        if stroke:
            assert found is None
            is_tap = stroke.is_tap(FINE)
            swipe = swipe_between(stroke.start, stroke.end, FINE)
            assert not (is_tap and swipe)
            found = "tap" if is_tap else swipe or "nothing"
    return found


class TestTheFinger:
    @pytest.mark.parametrize(
        ("told", "expected"),
        [
            ([(0, (500, 500), 1), (1, (560, 500), 1), (5, (560, 500), 6)], "tap"),
            # Too far, also if the finger comes back, and too long.
            ([(0, (500, 500), 1), (1, (561, 500), 6)], "nothing"),
            (
                [(0, (500, 500), 1), (1, (561, 500), 1), (2, (500, 500), 6)],
                "nothing",
            ),
            (
                [(0, (500, 500), 1), (3, (501, 500), 1), (5.1, (501, 500), 6)],
                "nothing",
            ),
            # The begin was not heard.
            ([(0, (500, 500), 6)], None),
            # Neither the end nor the next begin was heard, or there are two fingers.
            # That looks like one finger.
            (
                [(0, (900, 500), 1), (0.4, (500, 500), 1), (0.5, (500, 500), 6)],
                "swipe_left",
            ),
            # Nothing was heard for long.
            ([(0, (500, 500), 1), (5.1, (900, 500), 6)], None),
            ([(0, (500, 500), 1), (5.1, (900, 500), 1), (6, (900, 500), 6)], None),
            # A slow one that goes on and on.
            (
                [(0, (500, 500), 1), (4, (600, 500), 1), (8, (700, 500), 6)],
                "swipe_right",
            ),
        ],
    )
    def test_what_is_heard(
        self, told: list[tuple[float, tuple[int, int], int]], expected: str | None
    ) -> None:
        assert recognized(*told) == expected

    def test_a_new_begin_replaces_one_without_an_end(self) -> None:
        """So it is after OpenDisplay was loaded again."""
        finger, begin = Finger(), dt_util.utcnow()
        assert finger.note("touch_down", (900, 500), begin) is None
        assert finger.note("touch_down", (500, 500), begin + SOON) is None

        stroke = finger.note("touch_up", (500, 500), begin + 2 * SOON)

        assert stroke is not None
        assert stroke.is_tap(FINE)

    @pytest.mark.parametrize(
        ("end", "expected"),
        [
            ((300, 500), "swipe_left"),
            ((301, 500), "nothing"),
            ((700, 600), "swipe_right"),
            ((700, 601), "nothing"),
            ((400, 300), "swipe_up"),
            ((500, 700), "swipe_down"),
        ],
    )
    def test_how_far_and_how_straight(
        self, end: tuple[int, int], expected: str
    ) -> None:
        assert recognized((0, (500, 500), 1), (1, end, 6)) == expected


class Hall(shown.Finger):
    """Touches the hall display, and hears what Studio tells of it."""

    def __init__(
        self, hass: HomeAssistant, displays: SleepingDisplays, hall: str
    ) -> None:
        super().__init__(hass, displays, hall)
        self.glass = Glass()
        self.raw = self.add_raw_entity(hall)
        self.told: list[dict[str, Any]] = []
        self.entry = MockConfigEntry(domain=DOMAIN, version=2)
        hass.bus.async_listen("state_changed", self.note)

    @callback
    def note(self, event: Event[Any]) -> None:
        if event.data["entity_id"] != "event.hall_touch":
            return
        states = [event.data[key] and event.data[key].state for key in STATES]
        if states[0] != states[1] and not {None, "unavailable"} & {*states}:
            self.told.append(dict(event.data["new_state"].attributes))

    def add_raw_entity(self, device_id: str, key: str = "touch_0") -> str:
        """Add what OpenDisplay from HACS has for a touch controller."""
        entry = er.async_get(self.hass).async_get_or_create(
            "event",
            "opendisplay",
            f"AA:BB:CC-{device_id}-{key}",
            device_id=device_id,
            config_entry=entry_of(self.hass, device_id),
            suggested_object_id=f"{device_id}_{key}",
        )
        self.hass.states.async_set(entry.entity_id, "unknown")
        return entry.entity_id

    async def start(self) -> None:
        self.entry.add_to_hass(self.hass)
        assert await self.hass.config_entries.async_setup(self.entry.entry_id)
        await self.hass.async_block_till_done()

    def hear(self, event: tuple[Any, ...] | None) -> None:
        """Let the entity of OpenDisplay tell what the library told."""
        assert event is not None
        self.displays.clock.tick(SOON)
        kind, (x, y) = event
        time = dt_util.utcnow().isoformat(timespec="milliseconds")
        self.hass.states.async_set(self.raw, time, {"event_type": kind, "x": x, "y": y})

    def down(self, point: tuple[int, int]) -> None:
        self.hear(self.glass.told(point))

    def up(self, point: tuple[int, int]) -> None:
        self.hear(self.glass.lifted(point))

    async def stroke(self, *points: tuple[int, int]) -> str | None:
        """Move a finger over the display, and return the event if there is one."""
        self.told.clear()
        for point in points:
            self.down(point)
        assert not self.told
        self.up(points[-1])
        await self.hass.async_block_till_done()
        assert len(self.told) <= 1
        return self.told[0]["event_type"] if self.told else None

    def types(self) -> list[str]:
        state = self.hass.states.get("event.hall_touch")
        assert state is not None
        return list(state.attributes["event_types"])


@pytest.fixture
async def finger(
    hass: HomeAssistant, displays: SleepingDisplays, hall: str
) -> AsyncIterator[Hall]:
    value = Hall(hass, displays, hall)
    await value.start()
    yield value
    await hass.config_entries.async_unload(value.entry.entry_id)


class TestTheEntity:
    async def test_only_for_a_display_that_tells_of_touch(
        self, hass: HomeAssistant, finger: Hall, caplog: pytest.LogCaptureFixture
    ) -> None:
        attic = add_display(hass, "Attic")
        finger.add_raw_entity(attic, "button_0_1")
        await hass.async_block_till_done()
        assert hass.states.get("event.attic_touch") is None

        # It was set up in OpenDisplay again, with its touch controller.
        finger.add_raw_entity(attic)
        await finger.displays.load(attic)
        await hass.async_block_till_done()
        assert hass.states.get("event.attic_touch") is not None

        await hass.config_entries.async_unload(entry_of(hass, attic).entry_id)
        await hass.async_block_till_done()
        assert await hass.config_entries.async_reload(finger.entry.entry_id)
        await hass.async_block_till_done()
        state = hass.states.get("event.attic_touch")
        assert state is not None
        assert state.state == "unknown"
        assert "unique" not in caplog.text

    async def test_a_tap_tells_the_area_and_the_dashboard(self, finger: Hall) -> None:
        dashboard_id = await finger.show("Lamp")

        assert await finger.stroke(INSIDE, (X + 5, Y)) == "Lamp"

        [told] = finger.told
        about = {key: told[key] for key in ("area", "dashboard_id", "x", "y")}
        expected = {"area": "Lamp", "dashboard_id": dashboard_id, "x": X + 5, "y": Y}
        assert about == expected
        assert told["dashboard"] == "Hall view"

    async def test_each_of_several_taps_counts(self, finger: Hall) -> None:
        await finger.show("Lamp")
        for _ in range(3):
            assert await finger.stroke(INSIDE) == "Lamp"

    async def test_no_tap_beside_an_area_or_from_one_into_another(
        self, finger: Hall
    ) -> None:
        await finger.show("Lamp")
        left = shown.BOX[0]

        assert await finger.stroke(OUTSIDE) is None
        assert await finger.stroke((left + 10, Y), (left - 30, Y)) is None

    async def test_a_swipe_that_begins_on_an_area_is_no_tap(self, finger: Hall) -> None:
        dashboard_id = await finger.show("Lamp")

        assert await finger.stroke(INSIDE, (X - 200, Y)) == "swipe_left"

        [told] = finger.told
        assert told["dashboard_id"] == dashboard_id
        assert "area" not in told

    @pytest.mark.parametrize(
        ("panel_turn", "dashboard_turn"), [(0, 90), (90, 180), (180, 0), (270, 270)]
    )
    async def test_a_swipe_goes_as_the_dashboard_is_seen(
        self, finger: Hall, panel_turn: int, dashboard_turn: int
    ) -> None:
        """Both turns are clockwise, so what is right on the picture turns with them."""
        config = entry_of(finger.hass, finger.hall).runtime_data.device_config
        config.displays[0].rotation_enum = panel_turn
        turn = panel_turn + dashboard_turn
        area = SimpleNamespace(rotation=dashboard_turn, areas=())
        studio = finger.hass.data[DOMAIN]
        with pytest.MonkeyPatch.context() as patch:
            patch.setattr(studio.shown_areas, "of", lambda _: area)
            patch.setattr(studio.shown_areas, "dashboard", lambda _: None)
            to = {90: (400, 440), 180: (200, 240), 270: (400, 40)}
            assert await finger.stroke((400, 240), to[turn % 360]) == "swipe_right"

    async def test_a_swipe_needs_no_known_picture(self, finger: Hall) -> None:
        assert await finger.stroke((400, 240), (400, 40)) == "swipe_up"

        assert finger.told[0]["dashboard_id"] is None

    async def test_a_swipe_over_a_picture_of_somebody_else(self, finger: Hall) -> None:
        await finger.show("Lamp")
        await shown.is_from_somebody_else(finger)

        assert await finger.stroke((400, 240), (400, 40)) == "swipe_up"
        assert finger.told[0]["dashboard_id"] is None

    async def test_an_area_of_a_deleted_dashboard_that_is_certain_again(
        self, hass: HomeAssistant, finger: Hall
    ) -> None:
        dashboard_id = await finger.show("Lamp")
        image = hass.states.get(finger.displays.entity(finger.hall, "image"))
        assert image is not None
        hass.states.async_set(image.entity_id, "unavailable")
        await hass.data[DOMAIN].dashboards.async_delete(dashboard_id)
        assert finger.types() == [*SWIPES]
        hass.states.async_set(image.entity_id, image.state, image.attributes)

        assert await finger.stroke(INSIDE) == "Lamp"

    async def test_nothing_during_an_upload(
        self, hass: HomeAssistant, finger: Hall
    ) -> None:
        door = await finger.save("Door", 100)
        finger.displays.gate = asyncio.Event()
        finger.down((400, 240))
        sender = hass.async_create_task(send(hass, door))
        await finger.displays.started.get()
        finger.up((400, 40))
        finger.down((400, 240))
        finger.up((400, 40))

        finger.down((400, 240))
        finger.displays.gate.set()
        await sender
        finger.up((400, 40))
        assert not finger.told
        assert await finger.stroke((400, 240), (400, 40)) == "swipe_up"

    async def test_nothing_if_a_whole_upload_was_meanwhile(self, finger: Hall) -> None:
        door = await finger.save("Door", 100)
        finger.down((400, 240))
        finger.displays.clock.tick(SOON)
        await send(finger.hass, door)

        finger.up((400, 40))

        assert not finger.told

    async def test_nothing_if_a_picture_that_waited_arrived_meanwhile(
        self, finger: Hall
    ) -> None:
        await shown.was_queued(finger)
        finger.down((400, 240))
        finger.displays.clock.tick(SOON)
        finger.displays.wake(finger.hall)
        await finger.hass.async_block_till_done()

        finger.up((400, 40))

        assert not finger.told

    async def test_an_end_after_a_reload_of_opendisplay_is_not_that_of_before(
        self, hass: HomeAssistant, finger: Hall
    ) -> None:
        finger.down((400, 240))
        state = hass.states.get(finger.raw)
        assert state is not None
        hass.states.async_set(finger.raw, "unavailable")
        hass.states.async_set(finger.raw, state.state, state.attributes)

        finger.up((400, 40))

        assert not finger.told

    async def test_the_dashboard_is_that_of_the_areas(self, finger: Hall) -> None:
        """The second one has the same picture, so it relies on the one that waits."""
        finger.displays.asleep.add(finger.hall)
        await finger.show("Lamp")
        second = await finger.show("Ceiling")
        assert len(finger.displays.uploads) == 1
        finger.displays.wake(finger.hall)
        await finger.hass.async_block_till_done()

        assert await finger.stroke(INSIDE) == "Ceiling"
        assert finger.told[0]["dashboard_id"] == second

    async def test_a_dashboard_with_the_same_areas(self, finger: Hall) -> None:
        await finger.show("Lamp")
        second = await finger.show("Lamp")

        assert await finger.stroke(INSIDE) == "Lamp"
        assert finger.told[0]["dashboard_id"] == second

    async def test_the_dashboard_is_known_after_a_restart(self, finger: Hall) -> None:
        dashboard_id = await finger.show("Lamp")
        await shown.stop(finger.hass)
        await shown.start(finger)
        assert await finger.hass.config_entries.async_reload(finger.entry.entry_id)
        await finger.hass.async_block_till_done()

        assert await finger.stroke(INSIDE) == "Lamp"
        assert finger.told[0]["dashboard_id"] == dashboard_id

    async def test_nothing_when_an_entity_comes_back(
        self, hass: HomeAssistant, finger: Hall
    ) -> None:
        await finger.show("Lamp")
        finger.down(INSIDE)
        state = finger.hass.states.get(finger.raw)
        assert state is not None
        up = {"event_type": "touch_up", "x": X, "y": Y}

        hass.states.async_set(finger.raw, "unavailable")
        hass.states.async_set(finger.raw, state.state, up)
        assert not finger.told

        finger.glass = Glass()
        assert await finger.stroke(INSIDE) == "Lamp"
        assert await hass.config_entries.async_reload(finger.entry.entry_id)
        await hass.async_block_till_done()
        assert len(finger.told) == 1

    async def test_the_types_are_the_names_that_the_display_can_show(
        self, hass: HomeAssistant, finger: Hall
    ) -> None:
        assert finger.types() == [*SWIPES]
        dashboard_id = await finger.show("Lamp")
        await finger.save("Door")
        assert finger.types() == [*SWIPES, "Door", "Lamp"]
        dashboards = hass.data[DOMAIN].dashboards
        small = shown.with_area("Small")
        small["display"] |= {"width": 400, "height": 300}
        await dashboards.async_create(small)
        assert finger.types() == [*SWIPES, "Door", "Lamp"]
        read_again = DashboardStore(hass, DEFAULT_REGISTRY)
        await read_again.async_load()
        assert set(read_again.summaries()) == set(dashboards.summaries())

        # The picture is still there.
        await dashboards.async_delete(dashboard_id)
        assert finger.types() == [*SWIPES, "Door", "Lamp"]
        assert await finger.stroke(INSIDE) == "Lamp"
        await finger.show("Bell", 100)
        assert finger.types() == [*SWIPES, "Bell", "Door"]

    async def test_a_tap_starts_a_rule_at_once(
        self, hass: HomeAssistant, finger: Hall
    ) -> None:
        """The rule is older than the area. How the finger moves starts nothing."""
        trigger = {
            "trigger": "event.received",
            "target": {"entity_id": "event.hall_touch"},
            "options": {"event_type": ["Lamp"]},
        }
        rule = Rule(
            id="rule",
            name="Open the door",
            triggers=[trigger],
            dashboard_id=await finger.save("Door", 100),
            for_minutes=None,
            until=None,
            is_urgent=False,
            is_enabled=True,
        )
        usual = await finger.save("Usual", 50)
        await async_change_schedule(hass, finger.hall, {"dashboardId": usual})
        schedules = hass.data[DOMAIN].schedules
        await schedules.async_add_rule(finger.hall, "Hall", rule)
        await finger.show("Lamp")
        await hass.async_block_till_done(wait_background_tasks=True)
        finger.down(INSIDE)
        finger.down((X + 5, Y))
        await hass.async_block_till_done(wait_background_tasks=True)
        assert len(finger.displays.uploads) == 1

        finger.up((X + 5, Y))
        await hass.async_block_till_done(wait_background_tasks=True)

        assert len(finger.displays.uploads) == 2
        assert finger.touch() == "Door"
        finger.told.clear()
        assert await hass.config_entries.async_reload(finger.entry.entry_id)
        await hass.async_block_till_done(wait_background_tasks=True)
        assert len(finger.displays.uploads) == 2
