"""An open panel hears what the displays will show until midnight, and that is so."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Any

import pytest
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import async_fire_time_changed

from custom_components.opendisplay_studio import coming_today
from custom_components.opendisplay_studio.coming_today import ComingToday
from custom_components.opendisplay_studio.schedule_changes import async_change_schedule

from . import test_running_rules as rules
from .test_armed_rules import at_time
from .test_paced_sends import at
from .test_running_rules import HOUR, QUIET
from .test_send_dashboard import add_display

if TYPE_CHECKING:
    from collections.abc import Iterator

    from .test_running_rules import Wall

home = rules.home
call = rules.call
kept = rules.kept
wall = rules.wall
uploads = rules.uploads

MIDNIGHT = 14 * HOUR


class Listener:
    """What a panel is told, which asks again when it hears of news."""

    def __init__(self, wall: Wall) -> None:
        self.wall = wall
        self.coming = ComingToday(wall.hass, self.note)
        self.news = 0
        self.items: list[dict[str, Any]] = []

    def note(self) -> None:
        self.news += 1
        self.items = self.coming.describe(self.wall.hall)["coming"]["items"]

    @property
    def lines(self) -> list[tuple[float, str | None, str]]:
        """Each line with its minute after ten, its dashboard, and why it comes."""
        names = {one["id"]: name for name, one in self.wall.dashboards.items()}
        return [
            (
                (datetime.fromisoformat(item["at"]) - at(0)) / timedelta(minutes=1),
                names.get(item["dashboardId"]),
                item.get("ruleName", item["cause"]),
            )
            for item in self.items
        ]


@pytest.fixture
def listener(wall: Wall) -> Iterator[Listener]:
    value = Listener(wall)
    yield value
    value.coming.stop()


@pytest.mark.usefixtures("uploads")
async def test_the_day_goes_as_it_was_told(wall: Wall, listener: Listener) -> None:
    await wall.show_normal(quietHours=QUIET, longestMinutes=1440)
    await wall.add("L", 30, triggers=at_time(HOUR, 6 * HOUR))
    await wall.add("G", triggers=at_time(75))
    await wall.add("K", 2 * HOUR, triggers=at_time(3 * HOUR))
    await wall.add("H", 15, triggers=at_time(3.5 * HOUR))
    await wall.draft("H")
    await wall.add("D", until=at(8 * HOUR).time(), shows=None, triggers=at_time(420))
    await wall.pause(4 * HOUR)
    paused_until = wall.studio.pauses.current(wall.hall)
    assert paused_until is not None
    # A moment later than four hours, because the display got its dashboard first.
    end = 4 * HOUR + 0.1
    listener.note()

    told = listener.lines
    # G begins in the pause. K lies over it and ends after the pause.
    assert told == [
        (pytest.approx(end), "K", "pause_ended"),
        (5 * HOUR, "G", "rule_ended"),
        (6 * HOUR, "L", "L"),
        (6.5 * HOUR, "G", "rule_ended"),
        (7 * HOUR, "N", "D"),
        (8 * HOUR, "G", "rule_ended"),
    ]

    seen = []
    shown = None
    for quarter in range(1, 14 * 4):
        minute = quarter * 15
        await wall.kept.until(minute)
        if minute > end and wall.target != shown:
            seen.append((minute, wall.target))
        shown = wall.target
    assert seen == [(minute, name) for minute, name, _ in told[1:]]


@pytest.mark.usefixtures("uploads")
class TestTheClock:
    @pytest.fixture(autouse=True)
    async def _rules(self, wall: Wall, listener: Listener) -> None:
        await wall.show_normal(quietHours=QUIET, longestMinutes=1440)
        await wall.add("L", 30, triggers=at_time(2 * HOUR))
        await wall.kept.until(1)
        listener.coming.start()
        listener.note()
        assert listener.lines == [(120, "L", "L"), (150, "N", "rule_ended")]

    async def test_midnight_comes(self, wall: Wall, listener: Listener) -> None:
        """Then the next day is told. Before that nothing is, if nothing is new."""
        for quarter in range(1, 8):
            await wall.kept.until(quarter * 15 + 1)
        assert listener.news == 1
        for minute in (120, 150, MIDNIGHT - 5):
            await wall.kept.until(minute)
        assert listener.lines == []
        news = listener.news

        # The last look before it waits for it, and not for a quarter of an hour.
        await wall.kept.until(MIDNIGHT)

        assert listener.news == news + 1
        assert listener.lines == [(1560, "L", "L"), (1590, "N", "rule_ended")]

    async def test_the_clock_jumps(
        self, wall: Wall, listener: Listener, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """Timers do not notice, but a quarter of an hour later the panel is told."""
        loop, moved = wall.hass.loop, timedelta()
        time_of_loop = loop.time
        monkeypatch.setattr(
            loop, "time", lambda: time_of_loop() - moved.total_seconds()
        )

        async def jump(minute: float) -> None:
            nonlocal moved
            moved += at(minute) - dt_util.utcnow()
            wall.home.clock.move_to(at(minute))
            async_fire_time_changed(wall.hass, at(minute + 15))
            await wall.home.settle()

        # What was missed on the way is not told any more.
        await jump(1440 + HOUR)
        assert listener.lines == [(1560, "L", "L"), (1590, "N", "rule_ended")]
        await jump(HOUR)
        assert listener.lines == [(120, "L", "L"), (150, "N", "rule_ended")]

    async def test_another_time_zone(self, wall: Wall, listener: Listener) -> None:
        """At noon in Berlin it is eleven in UTC. The day ends an hour earlier too."""
        await wall.add("K", 10, triggers=at_time(13.5 * HOUR))
        listener.note()

        await wall.hass.config.async_update(time_zone="Europe/Berlin")
        await wall.home.settle()

        assert listener.lines == [
            (60, "L", "L"),
            (90, "N", "rule_ended"),
            (12.5 * HOUR, "K", "K"),
            (12.5 * HOUR + 10, "N", "rule_ended"),
        ]

    async def test_the_panel_is_closed(self, wall: Wall, listener: Listener) -> None:
        listener.coming.stop()

        await wall.kept.until(MIDNIGHT)
        await wall.hass.config.async_update(time_zone="Europe/Berlin")

        assert listener.news == 1


async def test_one_display_fails(
    wall: Wall, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """The log says it once, until it works again."""
    attic = add_display(wall.hass, "Attic")
    coming = ComingToday(wall.hass, lambda: None)
    find = coming_today.dashboard_problem

    def fail(hass: Any, dashboard_id: str, device_id: str) -> str | None:
        if device_id == attic:
            raise ValueError("nonsense")
        return find(hass, dashboard_id, device_id)

    await wall.show_normal()
    await async_change_schedule(
        wall.hass, attic, {"dashboardId": wall.dashboards["N"]["id"]}
    )
    for _ in range(2):
        with monkeypatch.context() as patch:
            patch.setattr(coming_today, "dashboard_problem", fail)
            for _ in range(2):
                assert coming.describe(attic) == {}
                assert coming.describe(wall.hall) == {"coming": {"items": []}}
        assert coming.describe(attic) == {"coming": {"items": []}}

    text = "Could not work out what a display shows next"
    assert caplog.text.count(text) == 2

    # Nothing is left of a display that was removed.
    monkeypatch.setattr(coming_today, "dashboard_problem", fail)
    coming.describe(attic)
    coming.forget_others({wall.hall})
    coming.describe(attic)
    assert caplog.text.count(text) == 4


async def test_a_display_with_a_list(wall: Wall) -> None:
    """Its turns are not known yet, so nothing is told rather than half of it."""
    await wall.show_normal()
    coming = ComingToday(wall.hass, lambda: None)
    schedules = wall.studio.schedules
    entries = [{"id": "one", "dashboardId": wall.dashboards["N"]["id"], "minutes": 30}]

    # Beside a chosen dashboard the list is not in use.
    await schedules.async_change(wall.hall, "Hall", {"list": entries})
    assert coming.describe(wall.hall) == {"coming": {"items": []}}
    await schedules.async_change(wall.hall, "Hall", {"dashboardId": None})
    assert coming.describe(wall.hall) == {}
