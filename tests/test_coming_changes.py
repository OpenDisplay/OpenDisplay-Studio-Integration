"""Which dashboards a display will show until midnight, as far as that is known."""

from __future__ import annotations

from datetime import UTC, datetime, time, timedelta
from typing import TYPE_CHECKING, Any
from zoneinfo import ZoneInfo

import pytest

from custom_components.opendisplay_studio import coming_changes as calculation
from custom_components.opendisplay_studio.coming_changes import (
    Coming,
    Display,
    Plan,
    coming_changes,
)
from custom_components.opendisplay_studio.dashboard_list import (
    ListEntry,
    Place,
    Turns,
)
from custom_components.opendisplay_studio.rule_clock import FixedTime, by_minute
from custom_components.opendisplay_studio.rules import Rule
from custom_components.opendisplay_studio.send_rules import Paused
from custom_components.opendisplay_studio.what_runs import Message, Running

if TYPE_CHECKING:
    from datetime import tzinfo

    from custom_components.opendisplay_studio.rules import Move

BERLIN = ZoneInfo("Europe/Berlin")
EVERY_DAY = frozenset(range(7))


def at(clock: str, day: str = "2026-12-24") -> datetime:
    """Return a time of a day in UTC."""
    return datetime.fromisoformat(f"{day}T{clock}").replace(tzinfo=UTC)


class Day:
    """
    A display with rules at ten o'clock.

    Rules show the dashboard with their name in small letters, and the normal one is n.
    """

    def __init__(self, now: datetime | None = None, zone: tzinfo = UTC) -> None:
        self.now = now or at("10:00")
        self.zone = zone
        self.rules: list[Rule] = []
        self.times: dict[str, list[FixedTime]] = {}
        self.running: tuple[Running, ...] = ()
        self.limited_until: dict[str, datetime] = {}
        self.unusable: set[str] = set()
        self.turns: Turns | None = None
        # What is on the display, and whether another picture is about to be there.
        self.shown: str | None = None
        self.is_on_its_way = False
        self.has_arrived = True
        self.delivered_at: datetime | None = None
        self.interval = timedelta()
        # When rules moved the list just now.
        self.moved_at: dict[str, datetime] = {}

    def _first(self) -> str | None:
        """Return the dashboard of a turn that has arrived."""
        turns = self.turns
        return (
            turns.entries[0].dashboard_id if turns and turns.place.has_arrived else None
        )

    def take_turns(
        self,
        *entries: tuple[str, int | None],
        since: str = "10:00",
        arrived: bool = True,
    ) -> None:
        """Let dashboards take turns. It is the turn of the first one."""
        self.turns = Turns(
            tuple(
                ListEntry(str(number), name, minutes)
                for number, (name, minutes) in enumerate(entries)
            ),
            Place("0", at(since), has_arrived=arrived),
        )

    def add(
        self,
        name: str,
        *clocks: str,
        minutes: int | None = None,
        until: str | None = None,
        shows: str | None = "",
        move: Move | None = None,
    ) -> None:
        dashboard_id = name.lower() if shows == "" and move is None else shows or None
        end = until and time.fromisoformat(until)
        self.rules.append(
            Rule(name, name, True, [], dashboard_id, minutes, end or None, False, move)  # noqa: FBT003
        )
        self.times[name] = [
            FixedTime(time.fromisoformat(clock), EVERY_DAY) for clock in clocks
        ]

    def runs(self, name: str, since: str) -> None:
        self.running = (*self.running, Running(name, at(since)))

    def comes(self, paused: Paused | None = None) -> Coming:
        plan = Plan(
            tuple(self.rules),
            {name: by_minute(times) for name, times in self.times.items()},
            self.running,
            "n",
            self.limited_until,
            self.turns,
            self.moved_at,
        )
        display = Display(
            lambda one: one not in self.unusable,
            paused,
            self.shown or self._first(),
            self.delivered_at,
            self.is_on_its_way,
            self.interval,
            self.has_arrived,
        )
        return coming_changes(plan, display, self.now, self.zone)

    def lines(self, paused: Paused | None = None) -> list[tuple[Any, ...]]:
        """Return each line as the clock in UTC, the dashboard, and why it comes."""
        return [
            (
                line.at.time().isoformat("auto").removesuffix(":00"),
                line.dashboard_id,
                line.rule_name or line.cause,
            )
            for line in self.comes(paused).items
        ]

    @property
    def in_turn_until(self) -> list[str | None]:
        """Return until when it goes on in turn after each line."""
        return [
            line.in_turn_until and line.in_turn_until.strftime("%H:%M")
            for line in self.comes().items
        ]


class TestADayOfRules:
    def test_rules_lie_over_each_other(self) -> None:
        """Only what changes the dashboard is a line, but all of it counts."""
        day = Day()
        # It runs since half past nine and lasts longer at 10:30, so it ends at 12:00.
        day.add("L", "10:30", minutes=90)
        day.runs("L", "09:30")
        # It lasts longer than L, which it covers.
        day.add("K", "11:00", minutes=120)
        # It covers K with the normal dashboard, and K returns after it.
        day.add("D", "12:15", minutes=15, shows=None)
        # A Draft is passed over, but takes the place of G, which has no end either.
        day.add("G", "15:00")
        day.add("H", "16:00")
        day.unusable.add("h")
        # Another rule with the same dashboard changes nothing.
        day.add("E", "17:00", minutes=60)
        day.add("F", "17:30", minutes=60, shows="e")

        assert day.lines() == [
            ("11:00", "k", "K"),
            ("12:15", "n", "D"),
            ("12:30", "k", "rule_ended"),
            ("13:00", "n", "rule_ended"),
            ("15:00", "g", "G"),
            ("16:00", "n", "rule_ended"),
            ("17:00", "e", "E"),
            ("18:30", "n", "rule_ended"),
        ]

    def test_what_happens_at_one_moment_is_one_line(self) -> None:
        day = Day()
        day.add("L", minutes=60)
        day.runs("L", "09:30")
        day.add("K", "10:30", minutes=30)
        # Both begin when K ends, and the last one in the list wins.
        day.add("G", "11:00", minutes=30)
        day.add("E", "11:00", minutes=30)
        # A Draft gets no credit for the end of the others.
        day.add("H", "11:30", minutes=30)
        day.unusable.add("h")

        assert day.lines() == [
            ("10:30", "k", "K"),
            ("11:00", "e", "E"),
            ("11:30", "n", "rule_ended"),
        ]

        # A step shows C, but then a rule shows the dashboard whose turn it was.
        day = Day()
        day.take_turns(("a", 30), ("b", 30), ("c", 30))
        day.add("Next", "10:30", move="next")
        day.add("Breakfast", "10:30", minutes=20, shows="b")
        assert day.lines()[0] == ("10:30", "b", "Breakfast")

    def test_where_the_day_begins_and_ends(self) -> None:
        day = Day()
        # Now is the present, and midnight is tomorrow.
        day.add("L", "00:00", "10:00", minutes=1)
        # The end keeps the fraction of a second of its start.
        day.add("K", minutes=60)
        day.running = (Running("K", at("09:30:00.250")),)
        day.add("E", "23:59:59", minutes=1)
        day.add("G", "23:00", until="00:00")

        assert day.lines() == [
            ("10:30:00.250000", "n", "rule_ended"),
            ("23:00", "g", "G"),
            ("23:59:59", "e", "E"),
        ]

    def test_the_clock_went_back(self) -> None:
        """What runs since a time that lies ahead has started now."""
        day = Day()
        day.add("L", minutes=30)
        day.runs("L", "15:00")

        assert day.lines() == [("10:30", "n", "rule_ended")]

    def test_the_normal_dashboard_cannot_be_shown(self) -> None:
        """Nobody is promised a Draft. Only the end of a pause is told all the same."""
        day = Day()
        day.add("L", "11:00", "13:00", minutes=30)
        day.unusable.add("n")

        assert day.lines() == [("11:00", "l", "L"), ("13:00", "l", "L")]
        assert day.lines(Paused(at("12:00")))[0] == ("12:00", None, "pause_ended")


def test_a_message_without_its_text_comes_back_after_nothing() -> None:
    """After a restart nobody can draw it. A pause changes nothing on the display."""
    day = Day()
    day.add("L", "10:10", minutes=5)
    day.shown = "message-1"
    text = Message("message-1", timedelta(minutes=30), "Hello")
    day.running = (Running("message-1", at("10:00"), text),)
    laundry = ("10:10", "l", "L")
    assert day.lines() == [
        laundry,
        ("10:15", "message-1", "rule_ended"),
        ("10:30", "n", "rule_ended"),
    ]

    lost = Message("message-1", timedelta(minutes=30))
    day.running = (Running("message-1", at("10:00"), lost),)
    assert day.lines() == [laundry, ("10:15", "n", "rule_ended")]
    assert day.lines(Paused(at("10:15"))) == [
        ("10:15", None, "pause_ended"),
        ("10:30", "n", "rule_ended"),
    ]


class TestAPause:
    @pytest.mark.parametrize(
        ("until", "expected"),
        [
            # K began unseen and still runs. L ends at that moment, and E begins.
            ("11:30", [("11:30", "k", "pause_ended"), ("12:00", "n", "rule_ended")]),
            ("13:00", [("13:00", "e", "pause_ended"), ("13:30", "n", "rule_ended")]),
            # It is told also if nothing changes.
            ("14:00", [("14:00", "n", "pause_ended")]),
            ("23:59:59", [("23:59:59", "n", "pause_ended")]),
            ("00:00", []),
            (None, []),
        ],
    )
    def test_rules_start_and_end_unseen(
        self, until: str | None, expected: list[tuple[Any, ...]]
    ) -> None:
        day = Day()
        day.add("L", "12:30", minutes=30)
        day.add("K", "11:00", until="12:00")
        day.add("E", "13:00", minutes=30)
        end = until and at(until, "2026-12-25" if until == "00:00" else "2026-12-24")

        assert day.lines(Paused(end or None))[: len(expected) or None] == expected


class TestTheClockChanges:
    """
    Berlin skips 02:30 on 29 March 2026, and has it twice on 25 October.

    Lord Howe goes forward by half an hour only, from 02:00 to 02:30.
    """

    @pytest.mark.parametrize(
        ("zone", "day", "expected"),
        [
            # No start at 02:30, but "until 02:30" ends at 03:30. The day has 23 hours,
            # so 23:59 of it is 21:59 in UTC.
            (
                BERLIN,
                "2026-03-29",
                [("01:30", "n", "rule_ended"), ("21:59", "e", "E")],
            ),
            # Two starts, and the end at the first 02:30. The day has 25 hours.
            (
                BERLIN,
                "2026-10-25",
                [
                    ("00:30", "l", "L"),
                    ("00:40", "n", "rule_ended"),
                    ("01:30", "l", "L"),
                    ("01:40", "n", "rule_ended"),
                    ("22:59", "e", "E"),
                ],
            ),
            (
                ZoneInfo("Australia/Lord_Howe"),
                "2026-10-04",
                [
                    ("15:30", "l", "L"),
                    ("15:40", "n", "rule_ended"),
                    ("12:59", "e", "E"),
                ],
            ),
        ],
    )
    def test_starts_and_ends(
        self, zone: ZoneInfo, day: str, expected: list[tuple[Any, ...]]
    ) -> None:
        # Soon after midnight there, on the day before in UTC.
        begin = datetime.fromisoformat(f"{day}T00:45").replace(tzinfo=zone)
        there = Day(begin.astimezone(UTC), zone)
        there.add("L", "02:30", minutes=10)
        there.add("K", until="02:30")
        there.running = (Running("K", there.now),)
        there.add("E", "00:05", "23:59")

        assert there.lines() == expected


class TestLimits:
    def test_a_rule_that_changed_the_display_too_often(self) -> None:
        day = Day()
        day.add("L", "10:10", "10:50", "11:00", minutes=5)
        day.limited_until["L"] = at("11:00")
        # It is shown, so another start lets it last longer in spite of the limit. But
        # not if the last one is an hour ago.
        day.add("K", "10:30", "11:30", minutes=90)
        day.runs("K", "09:40")
        day.limited_until["K"] = at("12:00")

        assert day.lines() == [
            ("11:00", "l", "L"),
            ("11:05", "k", "rule_ended"),
            ("12:00", "n", "rule_ended"),
        ]

    def test_there_are_at_most_thirty_lines(self) -> None:
        """They say that there are more only if that is so."""
        day = Day()
        clocks = [
            f"{hour}:{minute:02}"
            for hour in range(11, 15)
            for minute in (0, 15, 30, 45)
        ]
        day.add("L", *clocks[:15], minutes=5)
        assert (len(day.lines()), day.comes().is_cut) == (30, False)

        day.times["L"].append(FixedTime(time.fromisoformat(clocks[15]), EVERY_DAY))
        assert (len(day.lines()), day.comes().is_cut) == (30, True)

    def test_a_rule_fires_all_day(self) -> None:
        """Only 500 moments are looked at, also if nothing of them is seen."""
        day = Day()
        clocks = [
            f"{hour}:{minute:02}" for hour in range(10, 24) for minute in range(60)
        ]
        day.add("L", *clocks, minutes=5)

        assert day.lines() == [("10:01", "l", "L")]
        assert day.comes().is_cut
        assert day.comes(Paused(at("23:00"))) == Coming(
            (), at("00:00", "2026-12-25"), is_cut=True
        )

    def test_many_rules_fire_all_day(self) -> None:
        """At most 1000 starts are looked at, but all of the last moment."""
        day = Day()
        clocks = [f"{hour}:{minute:02}" for hour in (11, 12) for minute in range(60)]
        for number in range(19):
            day.add(f"R{number}", *clocks[:54], minutes=5)
        last_look = Paused(at(clocks[52]))

        assert day.comes(last_look).items[0].dashboard_id == "r18"
        assert day.comes(last_look).is_cut
        assert day.comes(Paused(at(clocks[53]))) == Coming(
            (), at("00:00", "2026-12-25"), is_cut=True
        )


class TestAList:
    def test_a_rule_lies_over_the_turns(self) -> None:
        """They go on below it, and the time of one counts from when it is there."""
        day = Day()
        day.take_turns(("a", 30), ("b", 10))
        day.add("L", "10:20", minutes=15)

        assert day.lines() == [
            ("10:20", "l", "L"),
            ("10:35", "b", "rule_ended"),
            ("10:45", "a", "turn"),
            ("11:15", "b", "turn"),
            ("11:25", "a", "turn"),
        ]
        assert day.in_turn_until == [None, None, None, None, "00:00"]

    def test_a_rule_shows_the_dashboard_of_the_turn(self) -> None:
        """It is there already, so its turn lasts no longer."""
        day = Day()
        day.take_turns(("a", 30), ("b", 10), ("c", None))
        day.add("L", "10:25", minutes=10, shows="b")

        assert day.lines() == [("10:25", "b", "L"), ("10:40", "c", "turn")]

    def test_some_cannot_be_shown_or_are_the_same(self) -> None:
        day = Day()
        day.take_turns(("a", 10), ("b", 10), ("a", 10), ("c", 10))
        day.unusable.add("b")

        assert day.lines() == [
            ("10:20", "c", "turn"),
            ("10:30", "a", "turn"),
            ("10:50", "c", "turn"),
        ]
        day.unusable.add("c")
        assert day.lines() == []

    def test_one_stays(self) -> None:
        """That one is told, however many come before it."""
        day = Day()
        day.take_turns(*((name, 5) for name in "abcdef"), ("g", None))
        day.add("L", "11:00", minutes=10)

        assert day.lines() == [
            ("10:05", "b", "turn"),
            ("10:10", "c", "turn"),
            ("10:15", "d", "turn"),
            ("10:30", "g", "turn"),
            ("11:00", "l", "L"),
            ("11:10", "g", "rule_ended"),
        ]
        assert day.in_turn_until == [None, None, "10:30", None, None, None]

    def test_what_ends_the_turns(self) -> None:
        """
        Only what changes something else than the next turn does.

        L begins as it is the turn of its own dashboard. Nobody sees that, but the turns
        stop.
        """
        day = Day()
        day.take_turns(("a", 10), ("b", 10))
        # A Draft, and a rule that asks for the turns.
        day.add("H", "11:05", minutes=10)
        day.unusable.add("h")
        day.add("D", "11:20", minutes=10, shows=None)
        day.add("L", "12:15", minutes=30, shows="b")

        assert day.lines()[:4] == [
            ("10:10", "b", "turn"),
            ("10:20", "a", "turn"),
            ("10:30", "b", "turn"),
            # It is the turn of A since 12:40, but L hid that.
            ("12:45", "a", "rule_ended"),
        ]
        assert day.in_turn_until[:4] == [None, None, "12:15", None]

        # The fourth turn does not come, because a step takes its place.
        day.add("Back", "10:40", move="previous")
        day.add("K", "10:45", minutes=5)
        assert day.lines()[2:4] == [("10:30", "b", "turn"), ("10:45", "k", "K")]
        assert day.in_turn_until[:4] == [None] * 4

    @pytest.mark.parametrize(
        ("clock", "expected"),
        [
            # A turn ends as somebody asks for the next one. That counts from there.
            ("10:30", [("10:30", "c", "Next"), ("10:40", "a", "turn")]),
            # The other rules are over then.
            (
                "11:05",
                [
                    ("10:30", "b", "turn"),
                    ("10:40", "c", "turn"),
                    ("10:50", "a", "turn"),
                    ("11:00", "l", "L"),
                    ("11:05", "b", "Next"),
                    ("11:15", "c", "turn"),
                ],
            ),
        ],
    )
    def test_a_rule_moves_it(self, clock: str, expected: list[tuple[Any, ...]]) -> None:
        day = Day()
        day.take_turns(("a", 30), ("b", 10), ("c", 10))
        day.add("L", "11:00", minutes=60)
        day.add("Next", clock, move="next")

        assert day.lines()[: len(expected)] == expected
        moved = next(one for one in day.comes().items if one.rule_name == "Next")
        assert moved.cause == "next"

    def test_a_step_waits_for_the_shortest_interval(self) -> None:
        """Its time counts from then, so the next step does not leave one out."""
        day = Day()
        day.take_turns(("a", 10), ("b", 10), ("c", 10))
        day.delivered_at, day.interval = day.now, timedelta(minutes=10)
        day.add("Next", "10:01", "10:15", move="next")
        # B is there since 10:10, so C waits until 10:20.
        assert day.lines()[:3] == [
            ("10:01", "b", "Next"),
            ("10:15", "c", "Next"),
            ("10:30", "a", "turn"),
        ]

        # A rule with an end lets nothing wait, also if it shows the same dashboard.
        day.times["Next"][1] = FixedTime(time(10, 16), EVERY_DAY)
        day.add("Same", "10:02", minutes=3, shows="b")
        assert day.lines()[1:3] == [("10:12", "c", "turn"), ("10:16", "a", "Next")]
        del day.rules[-1]

        # It does not wait itself, and B comes at once after it.
        day.times["Next"].pop()
        day.add("L", "10:05", minutes=1)
        day.add("Back", "10:18", move="previous")
        assert day.lines()[1:6] == [
            ("10:05", "l", "L"),
            ("10:06", "b", "rule_ended"),
            ("10:16", "c", "turn"),
            ("10:18", "b", "Back"),
            ("10:36", "c", "turn"),
        ]

        # Nothing passes the end of a pause, also if a rule ends with it. So A waits.
        day = Day()
        day.take_turns(("a", 10), ("b", 10), arrived=False)
        day.shown, day.interval = "l", timedelta(minutes=10)
        day.delivered_at = day.now
        day.add("L", minutes=5)
        day.runs("L", "09:59")
        assert day.lines(Paused(at("10:04")))[:2] == [
            ("10:04", "a", "pause_ended"),
            ("10:20", "b", "turn"),
        ]

    def test_a_rule_ends_before_its_picture_may_go(self) -> None:
        """Then A is there, which nobody wants any more. So nothing waits."""
        day = Day(at("10:09"))
        day.take_turns(("a", 10), ("b", 10), ("c", 10))
        day.delivered_at, day.interval = day.now, timedelta(minutes=10)
        day.add("L", "10:10", minutes=4)
        day.add("Next", "10:26", move="next")
        paused = Paused(at("10:12"))
        assert day.lines(paused)[:4] == [
            ("10:12", "l", "pause_ended"),
            ("10:14", "b", "rule_ended"),
            ("10:24", "c", "turn"),
            ("10:26", "a", "Next"),
        ]

        # Another rule goes on below it.
        day.rules.insert(0, day.rules.pop())
        day.add("K", "10:09:30", minutes=6)
        assert day.lines(paused)[:4] == [
            ("10:12", "l", "pause_ended"),
            ("10:14", "k", "rule_ended"),
            ("10:15:30", "b", "rule_ended"),
            ("10:25:30", "c", "turn"),
        ]

    def test_what_depends_on_an_arrival_is_only_likely(self) -> None:
        """If B arrives at 10:01, the second step finds it, and C comes and not D."""
        day = Day()
        day.take_turns(("a", 60), ("b", 10), ("c", 30), ("d", 30))
        day.add("Next", "10:10", "10:20", move="next")
        day.add("L", "10:30", minutes=60)
        lines = [(line.dashboard_id, line.is_likely) for line in day.comes().items]
        assert lines[:4] == [("b", False), ("d", True), ("l", False), ("a", True)]

        # So is the usual dashboard that a rule shows over another one after turns.
        day = Day()
        day.take_turns(("a", 60), ("b", 10), ("c", 60))
        day.add("Next", "10:02", move="next")
        day.add("L", "10:05", minutes=90)
        day.add("Usual", "10:50", minutes=10, shows=None)
        assert ("c", "Usual", True) in [
            (line.dashboard_id, line.rule_name, line.is_likely)
            for line in day.comes().items
        ]

        # A is there, so its end is certain, and what follows in the list too.
        day = Day()
        day.take_turns(("a", 10), ("b", 60))
        day.add("L", "10:05", minutes=10)
        lines = [(line.dashboard_id, line.is_likely) for line in day.comes().items]
        assert lines[:2] == [("l", False), ("b", False)]

    def test_a_rule_moved_it_just_now(self) -> None:
        """Its button and its time at the same moment are one step."""
        day = Day(at("09:59:59.600"))
        day.take_turns(("a", 30), ("b", 30), ("c", 30), since="09:59")
        day.add("Next", "10:00", move="next")
        day.moved_at["Next"] = day.now
        assert day.lines()[0] == ("10:29", "b", "turn")

        day.add("Another", "10:00", move="next")
        assert day.lines()[0] == ("10:00", "b", "Another")

    def test_a_rule_cannot_move_it(self) -> None:
        """Without another dashboard it only ends the rules, as in `RunningRules`."""
        day = Day()
        day.add("L", "11:00", minutes=60)
        # These are more than anybody looks at, but without a list they do nothing.
        clocks = [
            f"{hour}:{minute:02}" for hour in range(12, 21) for minute in range(60)
        ]
        day.add("Back", "11:30", *clocks, move="previous")
        day.add("E", "22:00", minutes=60)
        assert day.lines()[1:] == [
            ("12:00", "n", "rule_ended"),
            ("22:00", "e", "E"),
            ("23:00", "n", "rule_ended"),
        ]
        assert not day.comes().is_cut

        del day.rules[-1]
        day.take_turns(("a", 30), ("b", 10))
        day.unusable.add("b")
        assert day.lines()[1:] == [("11:30", "a", "rule_ended")]

        day.unusable.add("a")
        assert day.lines() == [("11:00", "l", "L")]

    @pytest.mark.parametrize(
        ("shown", "following"),
        [
            # The time of C counts from the end of the pause, unless it is there since
            # before: then it does from 11:40.
            ("a", "12:30"),
            ("c", "12:10"),
        ],
    )
    def test_a_pause(self, shown: str, following: str) -> None:
        """The turns go on unseen, and no rule moves them."""
        day = Day()
        day.shown = shown
        day.take_turns(("a", 50), ("b", 50), ("c", 30))
        day.add("Next", "11:00", move="next")

        lines = day.lines(Paused(at("12:00")))

        assert lines[:2] == [("12:00", "c", "pause_ended"), (following, "a", "turn")]

    @pytest.mark.parametrize(
        ("is_on_its_way", "expected"),
        [
            # Its time begins soon. Whole minutes are told, else each news would differ.
            (True, "10:41"),
            # The display sleeps or fails. The list does not wait for it.
            (False, "10:05"),
        ],
    )
    def test_a_turn_has_not_arrived(self, is_on_its_way: bool, expected: str) -> None:  # noqa: FBT001
        day = Day(at("10:00:20"))
        day.take_turns(("a", 40), ("b", 40), since="09:25", arrived=False)
        day.is_on_its_way = is_on_its_way

        assert day.lines()[0] == (expected, "b", "turn")

    def test_a_turn_arrives_after_a_rule(self) -> None:
        """What was shown before the rule is not what waited for its turn."""
        day = Day(at("10:05"))
        day.take_turns(("b", 30), ("c", 30), arrived=False)
        day.shown = "a"
        day.add("L", "10:10", minutes=10)
        expected = [
            ("10:10", "l", "L"),
            ("10:20", "b", "rule_ended"),
            ("10:50", "c", "turn"),
        ]
        assert day.lines()[:3] == expected

        # Its first picture failed, and nobody knows of another one.
        day.shown, day.has_arrived = "b", False
        assert day.lines()[:3] == expected

    def test_many_turns_are_not_looked_at(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """However short they are. A day of 25 hours has 60 more of them."""
        begin = datetime(2026, 10, 25, 0, 45, tzinfo=BERLIN)
        day = Day(begin.astimezone(UTC), BERLIN)
        day.take_turns(("a", 1), ("b", 1))
        day.turns = day.turns and day.turns._replace(place=Place("0", day.now, True))  # noqa: FBT003
        looks = 0
        place_at = calculation.place_at

        def count(*args: Any, **options: Any) -> Place:
            nonlocal looks
            looks += 1
            return place_at(*args, **options)

        monkeypatch.setattr(calculation, "place_at", count)
        # It ends at 23:01, after 1396 minutes, so it is the turn of A.
        day.add("L", "23:00", minutes=1)
        items = day.comes().items

        minutes = [(one.at - day.now) / timedelta(minutes=1) for one in items]
        assert minutes == [1, 2, 3, 1395, 1396, 1397, 1398, 1399]
        assert [one.dashboard_id for one in items] == list("bablabab")
        assert items[2].in_turn_until == items[3].at
        assert items[-1].in_turn_until == at("23:00", "2026-10-25")
        assert looks < 20
