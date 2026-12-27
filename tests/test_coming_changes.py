"""Which dashboards a display will show until midnight, as far as that is known."""

from __future__ import annotations

from datetime import UTC, datetime, time
from typing import TYPE_CHECKING, Any
from zoneinfo import ZoneInfo

import pytest

from custom_components.opendisplay_studio.coming_changes import (
    Coming,
    Plan,
    coming_changes,
)
from custom_components.opendisplay_studio.rule_clock import FixedTime
from custom_components.opendisplay_studio.rules import Rule
from custom_components.opendisplay_studio.send_rules import Paused
from custom_components.opendisplay_studio.what_runs import Running

if TYPE_CHECKING:
    from datetime import tzinfo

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
        self.times: dict[str, tuple[FixedTime, ...]] = {}
        self.running: tuple[Running, ...] = ()
        self.limited_until: dict[str, datetime] = {}
        self.unusable: set[str] = set()

    def add(
        self,
        name: str,
        *clocks: str,
        minutes: int | None = None,
        until: str | None = None,
        shows: str | None = "",
    ) -> None:
        dashboard_id = name.lower() if shows == "" else shows
        end = until and time.fromisoformat(until)
        self.rules.append(
            Rule(name, name, True, [], dashboard_id, minutes, end or None, False)  # noqa: FBT003
        )
        self.times[name] = tuple(
            FixedTime(time.fromisoformat(clock), EVERY_DAY) for clock in clocks
        )

    def runs(self, name: str, since: str) -> None:
        self.running = (*self.running, Running(name, at(since)))

    def comes(self, paused: Paused | None = None) -> Coming:
        plan = Plan(
            tuple(self.rules), self.times, self.running, "n", self.limited_until
        )
        return coming_changes(
            plan, paused, lambda one: one not in self.unusable, self.now, self.zone
        )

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

        day.times["L"] = (
            *day.times["L"],
            FixedTime(time.fromisoformat(clocks[15]), EVERY_DAY),
        )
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
        assert day.comes(Paused(at("23:00"))) == Coming((), is_cut=True)

    def test_many_rules_fire_all_day(self) -> None:
        """At most 1000 starts are looked at, but all of the last moment."""
        day = Day()
        clocks = [f"{hour}:{minute:02}" for hour in (11, 12) for minute in range(60)]
        for number in range(19):
            day.add(f"R{number}", *clocks[:54], minutes=5)
        last_look = Paused(at(clocks[52]))

        assert day.comes(last_look).items[0].dashboard_id == "r18"
        assert day.comes(last_look).is_cut
        assert day.comes(Paused(at(clocks[53]))) == Coming((), is_cut=True)
