"""An open panel hears what the displays will show until midnight, and that is so."""

from __future__ import annotations

import random
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Any, override

import pytest
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import async_fire_time_changed

from custom_components.opendisplay_studio import coming_today
from custom_components.opendisplay_studio.coming_today import ComingToday
from custom_components.opendisplay_studio.schedule_changes import async_change_schedule

from . import test_display_commands as commands
from . import test_list_turns as lists
from . import test_running_rules as rules
from .test_armed_rules import at_time
from .test_list_turns import LongUploads, SlowUploads, Turns
from .test_paced_sends import at
from .test_running_rules import HOUR, QUIET
from .test_send_dashboard import HacsUploadError, add_display

if TYPE_CHECKING:
    from collections.abc import Iterator

    from homeassistant.core import ServiceCall, ServiceResponse

    from .test_display_commands import Panel
    from .test_running_rules import Wall

home = rules.home
call = rules.call
panel = commands.panel
kept = rules.kept
wall = rules.wall
uploads = rules.uploads
turns = lists.turns
slow = lists.slow

MIDNIGHT = 14 * HOUR


class Listener:
    """What a panel is told, which asks again when it hears of news."""

    def __init__(self, wall: Wall) -> None:
        self.wall = wall
        self.coming = ComingToday(wall.hass, self.note)
        self.news = 0
        self.items: list[dict[str, Any]] = []
        self.is_cut = False

    def note(self) -> None:
        self.news += 1
        coming = self.coming.describe(self.wall.hall)["coming"]
        self.items, self.is_cut = coming["items"], coming.get("isCut", False)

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


class ListDay:
    """
    A list, rules and a pause by chance, all of them at whole five minutes.

    What was told is compared with what `RunningRules` then does.
    """

    MINUTES = (5, 10, 15, 25, 60)

    def __init__(self, turns: Turns, listener: Listener, seed: int) -> None:
        self.turns = turns
        self.wall = turns.wall
        self.listener = listener
        self.dice = random.Random(seed)  # noqa: S311
        # No two rules at one time, because nobody knows the order.
        minutes = range(10, 14 * HOUR, 5)
        self.free = self.dice.sample(minutes, len(minutes))

    async def begin(self) -> None:
        await self.wall.kept.until(4.9)
        entries: list[tuple[str, int | None]] = [
            (name, self.dice.choice(self.MINUTES))
            for name in self.dice.choices("ABCD", k=self.dice.randint(2, 6))
        ]
        if self.dice.random() < 0.2:
            entries[-1] = (entries[-1][0], None)
        await self.turns.show(*entries, minimumMinutes=1, longestMinutes=1440)
        names = sorted({name for name, _ in entries})
        await self.add("L", self.dice.choice((10, 40, 90)))
        await self.add("K", until=at(self.free.pop()).time())
        await self.add("D", 30, shows=None)
        await self.add("Same", self.dice.choice(self.MINUTES), shows=names[0])
        await self.add("Next", shows=None, move="next", is_urgent=True)
        await self.add("Back", shows=None, move="previous", is_urgent=True)
        if self.dice.random() < 0.5:
            await self.add("G")
        if len(names) > 1 and self.dice.random() < 0.3:
            await self.wall.draft(names[-1])
        await self.wall.kept.until(5)
        for minute in range(10, self.dice.choice((10, 120, 400)) + 1, 5):
            await self.wall.kept.until(minute)

    async def add(self, name: str, minutes: int | None = None, **fields: Any) -> None:
        times = [self.free.pop() for _ in range(self.dice.randint(1, 3))]
        await self.wall.add(name, minutes, triggers=at_time(*times), **fields)

    async def compare(self) -> None:
        self.listener.note()
        items = self.listener.items
        told = {minute: (name, why) for minute, name, why in self.listener.lines}
        skipped = [
            (
                line[0],
                (datetime.fromisoformat(item["inTurnUntil"]) - at(0)).seconds / 60,
            )
            for item, line in zip(items, self.listener.lines, strict=True)
            if "inTurnUntil" in item
        ]
        begin = int(self.wall.kept.minute)
        is_paused = self.wall.studio.pauses.current(self.wall.hall) is not None
        # A pause ends at any minute, so that this is never the time of a turn too.
        minutes = range(begin, int(MIDNIGHT), 1 if is_paused else 5)[1:]
        shown = self.wall.target
        for minute in minutes:
            await self.wall.kept.until(minute)
            if self.listener.is_cut and not told:
                return
            name, why = told.pop(minute, (None, ""))
            if why == "pause_ended":
                is_paused = False
                assert name == self.wall.target
            elif name is not None or self.wall.target != shown:
                is_skipped = any(one < minute < until for one, until in skipped)
                if not is_paused and not (is_skipped and name is None):
                    assert (minute, name) == (minute, self.wall.target)
                    assert name != shown
            shown = self.wall.target
        assert not told


@pytest.mark.usefixtures("uploads")
# The last two are there because the display has the next dashboard already as a pause
# ends, and because a rule starts as a turn begins in a pause.
@pytest.mark.parametrize("seed", [*range(10), 12, 39])
async def test_a_day_with_a_list_goes_as_it_was_told(
    turns: Turns, listener: Listener, seed: int
) -> None:
    day = ListDay(turns, listener, seed)
    await day.begin()
    if seed % 3 == 0:
        await turns.wall.pause(day.dice.choice((37, 101, 303)))
    await day.compare()


class ChanceUploads(LongUploads):
    """Each takes another time. One in three fails, but the next one does not."""

    def __init__(self, turns: Turns, seed: int) -> None:
        super().__init__(turns.hass, 0)
        self.hall = turns.hall
        self.dice = random.Random(seed)  # noqa: S311
        self.has_failed = False

    @override
    async def _upload(self, call: ServiceCall) -> ServiceResponse:
        self.minutes = self.dice.choice((0.2, 0.5, 1.5, 3))
        self.has_failed = not self.has_failed and self.dice.random() < 0.3
        if self.has_failed:
            self.errors[self.hall] = HacsUploadError("BLE timeout")
        else:
            self.errors.clear()
        return await super()._upload(call)


@pytest.mark.parametrize("seed", range(2))
async def test_slow_uploads_only_make_it_later(
    turns: Turns, listener: Listener, panel: Panel, seed: int
) -> None:
    """The same dashboards come, and none before its time. An open panel hears of it."""
    uploads = ChanceUploads(turns, seed)
    names = "ABCD"
    await panel.subscribe()
    entries = [(name, 10) for name in names]
    await turns.show(*entries, minimumMinutes=5, longestMinutes=1440)
    told: list[tuple[float, list[tuple[float, str | None, str]]]] = []
    changes: list[tuple[float, str | None]] = []
    known: dict[str, Any] = {}
    while turns.minute < 3 * HOUR:
        await uploads.until(turns, turns.minute + 0.5)
        if not changes or changes[-1][1] != turns.wall.target:
            changes.append((turns.minute, turns.wall.target))
        listener.note()
        told.append((turns.minute, listener.lines))
        known = next(iter(await panel.newest()), known)
        if turns.place()["hasArrived"]:
            assert known["coming"]["items"] == listener.items
    await uploads.end(turns)

    assert len(changes) >= 12
    for moment, lines in told:
        later = [change for change in changes if change[0] > moment]
        for (expected, name, _), (minute, real) in zip(lines, later, strict=False):
            assert name == real
            # Whole minutes are told while a picture is on its way.
            assert minute > expected - 1


async def test_the_picture_after_a_rule_takes_a_minute(
    turns: Turns, listener: Listener
) -> None:
    """Its turn began at 10:30 below the rule, but it is not told to end at 10:40."""
    uploads = LongUploads(turns.hass, 0)
    await turns.show(("A", 30), ("B", 10), longestMinutes=1440)
    await turns.wall.add("L", 15, triggers=at_time(20))
    await uploads.until(turns, 21)
    uploads.minutes = 1
    told = []
    while turns.minute < 37:
        await uploads.until(turns, turns.minute + 0.1)
        listener.note()
        told.append(
            next(minute for minute, name, _ in listener.lines[-3:] if name == "A")
        )
    await uploads.end(turns)

    assert list(dict.fromkeys(told)) == [45, 46]


async def test_a_display_that_fails_is_no_news_all_the_time(
    turns: Turns, slow: SlowUploads, panel: Panel
) -> None:
    """The list goes on without it. Only a turn or an attempt changes what comes."""
    await turns.show(("A", 20), ("B", 20), longestMinutes=1440)
    await panel.subscribe()
    slow.errors[turns.hall] = HacsUploadError("BLE timeout")
    told: list[dict[str, Any]] = []
    while turns.minute < 2 * HOUR:
        await turns.until(turns.minute + 0.5)
        for hall in await panel.newest():
            if not told or hall["coming"] != told[-1]:
                told.append(hall["coming"])

    # The one of the beginning, and one for each turn.
    assert len(told) == 7
