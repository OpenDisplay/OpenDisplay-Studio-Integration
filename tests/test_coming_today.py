"""An open panel hears what the displays will show until midnight, and that is so."""

from __future__ import annotations

import random
from datetime import datetime, timedelta
from itertools import pairwise
from typing import TYPE_CHECKING, Any, NamedTuple, override

import pytest
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import async_fire_time_changed

from custom_components.opendisplay_studio import coming_today, refresh_rules
from custom_components.opendisplay_studio.coming_today import ComingToday
from custom_components.opendisplay_studio.schedule_changes import async_change_schedule

from . import test_display_commands as commands
from . import test_list_turns as lists
from . import test_running_rules as rules
from .test_armed_rules import at_time
from .test_list_turns import LongUploads, SlowUploads, Turns
from .test_paced_sends import at
from .test_running_rules import HOUR, QUIET
from .test_send_dashboard import HacsUploadError, Uploads, add_display

if TYPE_CHECKING:
    from collections.abc import Iterator

    from homeassistant.core import ServiceCall, ServiceResponse

    from custom_components.opendisplay_studio.what_runs import Running, Target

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


def _minute(moment: str) -> float:
    return (datetime.fromisoformat(moment) - at(0)) / timedelta(minutes=1)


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
                _minute(item["at"]),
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

    # To work it out changes nothing, also not if the clock went back meanwhile.
    delivery_times = wall.studio.delivery_times
    delivered_at = delivery_times.last(wall.hall)
    wall.home.clock.move_to(at(-HOUR))
    listener.note()
    wall.home.clock.move_to(at(MIDNIGHT))
    assert delivered_at is not None
    assert delivery_times.last(wall.hall) == delivered_at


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
        # An open panel hears of the triggers too, which are armed again.
        wall.studio.armed_rules.async_listen(lambda _device_id: listener.note())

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


@pytest.mark.parametrize(
    ("before", "is_sent_by_hand", "in_pause", "expected"),
    [
        # Nobody wants another picture than that of the person.
        ("", True, (), None),
        ("", False, (), None),
        # A rule that began earlier does not take its place either, also if it ends.
        ("Long", True, (), None),
        ("Short", True, (), None),
        ("Short", False, (), "N"),
        # One that begins in the pause does, also with the usual dashboard.
        ("", True, ("Long",), "L"),
        ("", True, ("Usual",), "N"),
        ("Long", True, ("Long",), None),
        # Once it is over too, the picture of the person stays.
        ("", True, ("Short",), None),
    ],
)
@pytest.mark.usefixtures("uploads")
async def test_a_pause_ends_without_updates(  # noqa: PLR0913, PLR0917 - the parts of the story
    wall: Wall,
    listener: Listener,
    before: str,
    is_sent_by_hand: bool,  # noqa: FBT001
    in_pause: tuple[str, ...],
    expected: str | None,
) -> None:
    """A dashboard is told only if it is sent then, or its rule keeps it there."""
    await wall.show_normal(automatic=False)
    await wall.send("N")
    await wall.add("C", triggers=at_time(-HOUR))
    await wall.kept.until(20)
    minutes = {"Long": 300, "Short": 20, "Usual": 300}
    for name in {before, *in_pause} - {""}:
        times = at_time(*([45] if name in in_pause else [-HOUR]))
        shows = None if name == "Usual" else "L"
        await wall.add(name, minutes[name], triggers=times, shows=shows)
    if before:
        await wall.start(before)
    await wall.pause(HOUR)
    if is_sent_by_hand:
        await wall.send("C")
    sent = len(wall.times)
    listener.note()
    [told, *_] = listener.lines
    await wall.kept.every_half_minute_until(HOUR + 40)

    assert told == (pytest.approx(80, abs=0.1), expected, "pause_ended")
    assert [name for _, name in wall.times[sent:]] == ([expected] if expected else [])


class Story(NamedTuple):
    """What runs as a person sends C at 10:20, and which rules begin after that."""

    running: tuple[str, ...]
    times: dict[str, tuple[int, ...]]
    expected: list[tuple[int, str]]
    is_sent_by_hand: bool = True


STORIES = {
    # What the person sent stays, but not for a rule that begins later.
    "a rule ends": Story(("L",), {}, []),
    "a rule begins after one that ended": Story(
        ("L",), {"K": (120,)}, [(120, "K"), (140, "N")]
    ),
    "a rule ends above an older one": Story(
        ("Long", "L"), {"K": (120,)}, [(120, "K"), (140, "G"), (300, "N")]
    ),
    "a rule shows the usual dashboard": Story((), {"Usual": (120,)}, [(120, "N")]),
    "a rule only lasts longer": Story(("L",), {"L": (50,)}, []),
    "nobody sent anything": Story(("L",), {}, [(60, "N")], is_sent_by_hand=False),
}


@pytest.mark.parametrize("name", STORIES)
@pytest.mark.usefixtures("uploads")
async def test_only_what_is_sent_is_told_without_updates(
    wall: Wall, listener: Listener, name: str
) -> None:
    """With updates the usual dashboard would come back at some time after all."""
    story = STORIES[name]
    await wall.show_normal(automatic=False)
    await wall.send("N")
    await wall.add("C", triggers=at_time(-HOUR))
    rules: dict[str, dict[str, Any]] = {
        "L": {"minutes": 50},
        "K": {"minutes": 20},
        "Long": {"minutes": 290, "shows": "G"},
        "Usual": {"minutes": 60, "shows": None},
    }
    for one in {*story.running, *story.times}:
        times = at_time(*story.times.get(one, (-HOUR,)))
        await wall.add(one, triggers=times, **rules[one])
    await wall.kept.until(10)
    for one in story.running:
        await wall.start(one)
    await wall.kept.until(20)
    if story.is_sent_by_hand:
        await wall.send("C")
    sent = len(wall.times)
    listener.note()
    told = [(minute, one) for minute, one, _ in listener.lines]
    await wall.kept.every_half_minute_until(310)

    assert wall.times[sent:] == story.expected
    assert told == story.expected


@pytest.mark.usefixtures("uploads")
async def test_the_usual_dashboard_comes_back_with_updates(
    wall: Wall, listener: Listener
) -> None:
    await wall.show_normal()
    await wall.add("C", triggers=at_time(-HOUR))
    await wall.add("L", 50, triggers=at_time(-HOUR))
    await wall.kept.until(10)
    await wall.start("L")
    await wall.kept.until(20)
    await wall.send("C")
    listener.note()

    assert listener.lines == [(60, "N", "rule_ended")]


@pytest.mark.usefixtures("uploads")
async def test_only_rules_move_a_list_without_updates(
    turns: Turns, listener: Listener
) -> None:
    """No turn comes. A step replaces what a person sent, and is there after a rule."""
    wall = turns.wall
    await turns.show(("A", 30), ("B", 30), ("D", 30), automatic=False)
    await wall.send("A")
    await wall.add("C", triggers=at_time(-HOUR))
    step: dict[str, Any] = {"shows": None, "is_urgent": True}
    await wall.add("Next", move="next", triggers=at_time(120, 200), **step)
    await wall.add("Back", move="previous", triggers=at_time(240), **step)
    await wall.add("L", 20, triggers=at_time(40, 150))
    await wall.kept.until(20)
    await wall.send("C")
    sent = len(wall.times)
    listener.note()
    told = [(minute, one) for minute, one, _ in listener.lines]
    await wall.kept.every_half_minute_until(310)

    shown = [(40, "L"), (60, "A"), (120, "B"), (150, "L"), (170, "B"), (200, "D")]
    assert wall.times[sent:] == [*shown, (240, "B")]
    assert told == [*shown, (240, "B")]


async def test_a_change_waits_for_the_end_of_the_pause(
    wall: Wall, listener: Listener, uploads: Uploads
) -> None:
    """It was wanted before, but the display could not get it."""
    await wall.show_normal(automatic=False)
    await wall.add("L", 300)
    uploads.errors[wall.hall] = HacsUploadError("BLE timeout")
    await wall.start("L")
    uploads.errors.clear()
    await wall.pause(HOUR)
    listener.note()

    assert listener.lines[0][1:] == ("L", "pause_ended")


async def test_one_display_fails(
    wall: Wall, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """The log says it once, until it works again."""
    attic = add_display(wall.hass, "Attic")
    coming = ComingToday(wall.hass, lambda: None)
    find = coming_today.dashboard_problem

    def fail(hass: Any, dashboard_id: str, device_id: str) -> str | None:
        if device_id == attic:
            raise ValueError("nonsense C4:DE:E2:01:02:AF")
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
                assert coming.describe(wall.hall)["coming"]["items"] == []
        assert coming.describe(attic)["coming"]["items"] == []

    text = "Could not work out what a display shows next"
    assert caplog.text.count(text) == 2
    assert caplog.text.count("ValueError: nonsense <address>") == 2
    assert "01:02" not in caplog.text

    # Nothing is left of a display that was removed.
    monkeypatch.setattr(coming_today, "dashboard_problem", fail)
    coming.describe(attic)
    coming.forget_others({wall.hall})
    coming.describe(attic)
    assert caplog.text.count(text) == 4


class Line(NamedTuple):
    """What is told of a change."""

    minute: float
    dashboard: str | None
    cause: str
    rule: str | None = None
    in_turn_until: float | None = None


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

    async def compare(self, step: int = 5) -> None:
        """What was told is what happens, with why and in the same order."""
        self.listener.note()
        items = self.listener.items
        paused = self.wall.studio.pauses.current(self.wall.hall)
        resumes_at = None if paused is None or paused.until is None else paused.until
        expected = await self._live_on(resumes_at, step)
        told = [
            Line(
                minute,
                name,
                item["cause"],
                item.get("ruleName"),
                _minute(item["inTurnUntil"]) if "inTurnUntil" in item else None,
            )
            for item, (minute, name, _) in zip(items, self.listener.lines, strict=True)
        ]
        assert told == expected[:30]
        assert self.listener.is_cut == (len(expected) > 30)

    async def _live_on(self, resumes_at: datetime | None, step: int) -> list[Line]:
        """Return each change until midnight. Of turns in a row, only some are lines."""
        rules, hall = self.wall.studio.running_rules, self.wall.hall
        names = {one["id"]: name for name, one in self.wall.dashboards.items()}
        lines: list[Line] = []
        in_a_row, left_out = 0, 0
        before, ran = rules.target(hall), rules.still_running(hall)
        for minute in range(int(self.wall.kept.minute) + step, int(MIDNIGHT), step):
            await self.wall.kept.until(minute)
            now, target = at(minute), rules.target(hall)
            assert before is not None
            assert target is not None
            place = rules.places.turns(hall)
            assert place is not None
            [entry] = [one for one in place.entries if one.id == place.place.entry_id]
            is_changed = target.dashboard_id != before.dashboard_id
            cause, rule = self._why(before, target, ran, now)
            before, ran = target, rules.still_running(hall)
            if resumes_at is not None and now < resumes_at:
                continue
            if now == resumes_at:
                is_changed, cause, rule = True, "pause_ended", None
            is_hidden = not target.is_from_list
            is_more = cause == "turn" and in_a_row >= 3 and entry.minutes
            if is_changed and is_more and not is_hidden:
                left_out += 1
                continue
            if is_changed or is_hidden:
                if left_out:
                    lines[-1] = lines[-1]._replace(in_turn_until=minute)
                left_out = 0
            if is_changed:
                lines.append(Line(minute, names[target.dashboard_id], cause, rule))
            if is_changed or is_hidden:
                in_a_row = 0 if is_hidden or cause != "turn" else in_a_row + 1
        if left_out:
            lines[-1] = lines[-1]._replace(in_turn_until=MIDNIGHT)
        return lines

    def _why(
        self, before: Target, target: Target, ran: tuple[Running, ...], now: datetime
    ) -> tuple[str, str | None]:
        """Return why another one is shown, and the rule, as `RunningRules` knows it."""
        rules, hall = self.wall.studio.running_rules, self.wall.hall
        for rule in self.wall.rules.values():
            if rule.move and rules.moved_at(hall, rule.id) == now:
                turns = rules.places.turns(hall)
                if turns is not None and turns.place.moved_by is not None:
                    return rule.move, rule.name
        # What would be shown if no rule had begun now.
        goes_on = {one.rule_id for one in rules.still_running(hall)}
        below = [one.rule_id for one in ran if one.rule_id in goes_on]
        shown_by = {rule.id: rule.dashboard_id for rule in self.wall.rules.values()}
        exposed = shown_by[below[-1]] if below else None
        found = target.running
        if found is not None and target.rule is not None and found.started_at == now:
            usual = self.wall.studio.schedules.normal_dashboard_id(hall)
            if target.dashboard_id != (exposed or usual):
                return "rule", target.rule.name
        is_over = before.running is not None and before.running.rule_id not in goes_on
        hid_turns = not (before.is_from_list or before.is_normal)
        return "rule_ended" if is_over and (hid_turns or exposed) else "turn", None


@pytest.mark.usefixtures("uploads")
# The last two are there because the display has the next dashboard already as a pause
# ends, and because a rule starts as a turn begins in a pause.
@pytest.mark.parametrize("seed", [*range(4), 12, 39])
async def test_a_day_with_a_list_goes_as_it_was_told(
    turns: Turns, listener: Listener, seed: int
) -> None:
    day = ListDay(turns, listener, seed)
    await day.begin()
    if seed % 3 == 0:
        # It ends at any minute, so that this is never the time of a turn too.
        await turns.wall.pause(day.dice.choice((37, 101, 303)))
    await day.compare(step=1 if seed % 3 == 0 else 5)


@pytest.mark.usefixtures("uploads")
async def test_a_step_waits_for_the_shortest_interval(
    turns: Turns, listener: Listener, monkeypatch: pytest.MonkeyPatch
) -> None:
    """
    Else the next one would reach another dashboard than it was told to.

    The rule fires just before its time too, and that is the same step.
    """
    # Nobody is told of these seconds.
    monkeypatch.setattr(refresh_rules, "SETTLE_TIME", timedelta())
    entries = (("A", 10), ("B", 10), ("C", 10))
    await turns.show(*entries, minimumMinutes=10, longestMinutes=1440)
    await turns.wall.add("Next", shows=None, move="next", triggers=at_time(2, 5, 16))
    # Nothing waits in between, because a timer of so short a time would really end.
    turns.home.clock.move_to(at(1.995))
    turns.wall.begin("Next")
    listener.note()
    await turns.wall.kept.until(2)

    assert listener.lines[:2] == [(5, "C", "Next"), (16, "A", "Next")]
    await ListDay(turns, listener, 0).compare(step=1)


async def test_a_list_that_is_not_in_use(wall: Wall, listener: Listener) -> None:
    """Beside a chosen dashboard nothing takes turns, but the rules are told."""
    await wall.show_normal()
    await wall.add("L", 30, triggers=at_time(2 * HOUR))
    entries = [
        {"id": name, "dashboardId": wall.dashboards[name]["id"], "minutes": 600}
        for name in "NL"
    ]
    schedules = wall.studio.schedules
    await schedules.async_change(wall.hall, "Hall", {"list": entries})
    listener.note()
    assert listener.lines == [(120, "L", "L"), (150, "N", "rule_ended")]

    await schedules.async_change(wall.hall, "Hall", {"dashboardId": None})
    listener.note()
    assert listener.lines[2:] == [(pytest.approx(600, abs=1), "L", "turn")]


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


async def test_slow_uploads_only_make_it_later(
    turns: Turns, listener: Listener, panel: Panel
) -> None:
    """The same dashboards come, and none before its time. An open panel hears of it."""
    uploads = ChanceUploads(turns, seed=0)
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
        # While a picture is on its way the time passes, but that is no news.
        behind = 0 if turns.place()["hasArrived"] else uploads.minutes
        for one, now in zip(known["coming"]["items"], listener.items, strict=True):
            assert {**one, "at": None} == {**now, "at": None}
            assert 0 <= _minute(now["at"]) - _minute(one["at"]) <= behind
    await uploads.end(turns)

    assert len(changes) >= 12
    for moment, lines in told:
        later = [change for change in changes if change[0] > moment][:3]
        assert len(lines) == 3
        for (expected, name, _), (minute, real) in zip(
            lines[: len(later)], later, strict=True
        ):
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
    news: list[list[dict[str, Any]]] = []
    while turns.minute < 2 * HOUR:
        await turns.until(turns.minute + 0.5)
        news += await panel.news()

    # What comes is never the only news, so nothing is sent because of it alone.
    others = [{**hall, "coming": None} for [hall] in news]
    assert all(one != before for before, one in pairwise(others))
    # It is new at each of the six turns, as the first attempt ends, and as each of five
    # more begins and ends.
    told = [hall["coming"] for [hall] in news]
    assert sum(one != before for before, one in pairwise(told)) == 6 + 1 + 2 * 5
