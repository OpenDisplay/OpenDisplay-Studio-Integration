"""
Which changes of a display are still to come today, as far as that is known.

That are the starts of rules at fixed times, the ends of rules, the turns of a list, and
the end of a pause. Nobody knows when another trigger fires. It is worked out with the
same functions that decide what a display shows, so it follows the same order.

The time of a turn counts from the arrival of its first picture. Here each one arrives
at once.

It knows nothing of Home Assistant, so it can be tested as a table.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime, time, timedelta, tzinfo
from functools import cache
from typing import TYPE_CHECKING, Any, Final, Literal, NamedTuple

from .dashboard_list import (
    Turns,
    dashboard_ends_at,
    dashboard_of,
    place_at,
    place_beside,
)
from .rule_clock import FixedTime, times_between
from .what_runs import (
    AGAIN_TIME,
    Running,
    Target,
    ends_at,
    still_running,
    what_should_show,
    with_started,
)

if TYPE_CHECKING:
    from collections.abc import Callable, Iterator, Mapping

    from .rules import Move, Rule
    from .send_rules import Paused

type ComingCause = Literal["rule", "rule_ended", "pause_ended", "turn", Move]
type Starts = tuple[datetime, list[Rule]]

# This is worked out at each news of a display, and a rule can have hundreds of times.
MOST_ITEMS: Final = 30
MOST_MOMENTS: Final = 500
MOST_STARTS: Final = 1000
# How many turns are told in a row. Then it goes on in turn.
MOST_TURNS: Final = 3
HALF_AN_HOUR: Final = timedelta(minutes=30)


@dataclass(frozen=True, slots=True)
class Plan:
    """What the owner of the rules knows, and of the list."""

    # Those that are turned on, in the order in which they were made.
    rules: tuple[Rule, ...]
    # The fixed times that Home Assistant listens to, by the ID of the rule.
    times: Mapping[str, tuple[FixedTime, ...]]
    running: tuple[Running, ...]
    normal_id: str | None
    # Until when rules start nothing that changed the display too often.
    limited_until: Mapping[str, datetime]
    # None if there is no list in use.
    turns: Turns | None = None


class Display(NamedTuple):
    """What belongs to one display alone."""

    can_show: Callable[[str], bool]
    paused: Paused | None = None
    # The dashboard that is there, if that is known. It matters only in a pause.
    shown_id: str | None = None
    # Whether a picture is about to get there. False if it fails or sleeps.
    is_on_its_way: bool = False


class ComingChange(NamedTuple):
    """Another dashboard at a time. None if a pause ends and none can be shown."""

    at: datetime
    dashboard_id: str | None
    cause: ComingCause
    # Also of a rule that moves the list.
    rule_name: str | None = None
    # Until when more turns follow that are not told.
    in_turn_until: datetime | None = None

    def as_dict(self) -> dict[str, Any]:
        """Return it as the panel gets it."""
        name = {} if self.rule_name is None else {"ruleName": self.rule_name}
        until = self.in_turn_until
        turns = {} if until is None else {"inTurnUntil": until.isoformat()}
        return {
            "at": self.at.isoformat(),
            "dashboardId": self.dashboard_id,
            "cause": self.cause,
            **name,
            **turns,
        }


class Coming(NamedTuple):
    """The changes until midnight, by time."""

    items: tuple[ComingChange, ...]
    # Whether there may be more of them.
    is_cut: bool = False

    def as_dict(self) -> dict[str, Any]:
        """Return it as the panel gets it."""
        items = [item.as_dict() for item in self.items]
        return {"items": items, **({"isCut": True} if self.is_cut else {})}


def next_midnight(now: datetime, zone: tzinfo) -> datetime:
    """Return when tomorrow begins. A day can have 23 or 25 hours."""
    tomorrow = now.astimezone(zone).date() + timedelta(days=1)
    return datetime.combine(tomorrow, time(), zone).astimezone(now.tzinfo)


def coming_changes(plan: Plan, display: Display, now: datetime, zone: tzinfo) -> Coming:
    """
    Return what a display will show after now and before midnight. `now` is in UTC.

    Each moment gives one line at most, and only if the dashboard changes. The end of a
    pause always gives one, unless there is too much before it. During the pause the
    rules start and end unseen, and the list goes on.
    """
    midnight = next_midnight(now, zone)
    resumes_at = now if display.paused is None else display.paused.until
    if resumes_at is None or resumes_at >= midnight:
        return Coming(())
    day = _Day(plan, display, now, zone)
    lines = _Lines(day)
    starts = _starts(plan, now, midnight, zone)
    begins = next(starts, None)
    moment = now
    for looks in range(MOST_MOMENTS + 1):
        moments = [*day.ends(), *lines.next_turns(), midnight]
        if begins is not None:
            moments.append(begins[0])
        if resumes_at > moment:
            moments.append(resumes_at)
        moment = min(moments)
        if moment >= midnight:
            lines.end_turns(midnight)
            return Coming(tuple(lines.items))
        if looks == MOST_MOMENTS or day.starts >= MOST_STARTS:
            # That is as far as anybody looked.
            lines.end_turns(moment)
            break
        rules: list[Rule] = []
        if begins is not None and begins[0] == moment:
            rules, begins = begins[1], next(starts, None)
        change = day.go_to(moment, rules)
        if moment < resumes_at:
            continue
        if display.paused is not None and moment == resumes_at:
            change = ComingChange(moment, day.dashboard_id, "pause_ended")
        if not lines.take_in(moment, change):
            break
    return Coming(tuple(lines.items), is_cut=True)


class _Lines:
    """What is told. Of many turns in a row only the first ones are."""

    def __init__(self, day: _Day) -> None:
        self._day = day
        self.items: list[ComingChange] = []
        self._turns_in_a_row = 0
        # When the first turn comes that is not told, while they are not.
        self._more_from: datetime | None = None

    def next_turns(self) -> Iterator[datetime]:
        """
        Return the next turn, if there is anything to look at.

        Where nothing is told that is so only if one of them stays in the end.
        """
        turn = self._day.next_turn()
        if turn is not None and not (self._more_from and self._day.goes_round):
            yield turn

    def take_in(self, moment: datetime, change: ComingChange | None) -> bool:
        """Note what a moment changes, if it does. Return false if that is too much."""
        is_turn = change is not None and change.cause == "turn"
        next_turn = self._day.next_turn()
        if self._more_from is not None:
            goes_on = change is None or (is_turn and next_turn is not None)
            if goes_on and self._day.shows_turn:
                return True
            self.end_turns(moment)
        if change is None:
            return True
        if len(self.items) == MOST_ITEMS:
            return False
        self.items.append(change)
        self._turns_in_a_row = self._turns_in_a_row + 1 if is_turn else 0
        if self._turns_in_a_row >= MOST_TURNS:
            self._more_from = next_turn
        return True

    def end_turns(self, moment: datetime) -> None:
        """Note until when dashboards took turns that are not told."""
        if self._more_from is not None and self._more_from < moment:
            self.items[-1] = self.items[-1]._replace(in_turn_until=moment)
        self._more_from = None
        self._turns_in_a_row = 0


class _Day:
    """What runs at a moment that is still to come, and whose turn it is."""

    def __init__(
        self, plan: Plan, display: Display, now: datetime, zone: tzinfo
    ) -> None:
        self._plan = plan
        self._find_rule = {rule.id: rule for rule in plan.rules}.get
        self._can_show = cache(display.can_show)
        self._zone = zone
        self._entries = plan.turns.entries if plan.turns else ()
        self._place = plan.turns.place if plan.turns else None
        # Whether the turns never end by themselves.
        self.goes_round = all(
            one.minutes is not None
            for one in self._entries
            if self._can_show(one.dashboard_id)
        )
        self._paused = display.paused
        self._running = still_running(plan.running, self._find_rule, now, zone)
        # How many were looked at, also those that the limit keeps back.
        self.starts = 0
        # Numbers for the starts, so that of several at once the last one wins.
        self._asked = max((one.asked for one in self._running), default=0)
        self.dashboard_id = self._shown()
        # What the display itself shows. It gets nothing in a pause.
        self._there_id = display.shown_id if self._paused else self.dashboard_id
        place = self._place
        if (
            display.is_on_its_way
            and place
            and not place.has_arrived
            and self.shows_turn
        ):
            # The seconds would be other ones in each news.
            soon = now.replace(second=0, microsecond=0) + timedelta(minutes=1)
            since = max(soon, place.since)
            self._place = replace(place, since=since, has_arrived=True)

    def _target(self) -> Target | None:
        normal_id = self._plan.normal_id
        if self._place is not None:
            normal_id = dashboard_of(self._entries, self._place)
        return what_should_show(
            self._running, self._find_rule, normal_id, self._can_show
        )

    def _shown(self) -> str | None:
        """Return the dashboard that should be there. The normal one may be a Draft."""
        target = self._target()
        if target is None or not self._can_show(target.dashboard_id):
            return None
        return target.dashboard_id

    @property
    def shows_turn(self) -> bool:
        """Whether the display gets each dashboard whose turn it is."""
        return self._paused is None and self._is_turn_wanted

    @property
    def _is_turn_wanted(self) -> bool:
        target = self._target()
        return self._place is not None and target is not None and target.is_from_list

    def next_turn(self) -> datetime | None:
        """Return when a turn changes the dashboard, unless something hides that."""
        if self._place is None or not self.shows_turn:
            return None
        return dashboard_ends_at(self._entries, self._place, self._can_show)

    def ends(self) -> Iterator[datetime]:
        """Return when each rule ends that runs now."""
        for one in self._running:
            rule = self._find_rule(one.rule_id)
            if rule is None:
                continue
            end = ends_at(rule, one.started_at, self._zone)
            if end is not None:
                yield end

    def go_to(self, moment: datetime, starting: list[Rule]) -> ComingChange | None:
        """
        Take in what happens at the next moment, and return what it changes.

        First rules end, then the next turn begins, and then rules start.
        """
        self._pass_turns(moment - timedelta.resolution)
        if self.shows_turn:
            # Each of them was there in its time.
            self._there_id = self._shown()
        self._note_same(moment)
        before = self._shown()
        if self._paused is not None and moment == self._paused.until:
            self._paused = None
        self._running = still_running(
            self._running, self._find_rule, moment, self._zone
        )
        after_ends = self._shown()
        self._pass_turns(moment)
        self._note_same(moment)
        after_turn = self._shown()
        is_turn = after_ends == before and after_turn != after_ends
        change = ComingChange(moment, None, "turn" if is_turn else "rule_ended")
        self.starts += len(starting)
        for rule in starting:
            if rule.move is not None:
                if self._move(rule.move, moment):
                    change = ComingChange(moment, None, rule.move, rule.name)
            elif self._may_start(rule, moment):
                self._asked += 1
                new = Running(rule.id, moment, asked=self._asked)
                self._running = with_started(self._running, new, self._find_rule)
        self._note_same(moment)
        self._note_picture(moment)
        target, self.dashboard_id = self._target(), self._shown()
        if target is None or self.dashboard_id in (None, before):
            return None
        if (
            target.running is not None
            and target.running.started_at == moment
            and self.dashboard_id != after_turn
        ):
            name = target.rule.name if target.rule else None
            change = ComingChange(moment, None, "rule", name)
        return change._replace(dashboard_id=self.dashboard_id)

    def _pass_turns(self, moment: datetime) -> None:
        """Let turns pass until a moment, however many that are."""
        if self._place is not None and moment > self._place.since:
            self._place = place_at(self._entries, self._place, moment, self._can_show)

    def _move(self, move: Move, moment: datetime) -> bool:
        """
        Go to the dashboard beside the one of now, as `RunningRules` does it.

        Return whether there is another one. If not, it only ends the rules.
        """
        if self._place is None or self._paused is not None:
            return False
        turns = Turns(self._entries, self._place)
        moved = place_beside(turns, move, moment, self._can_show)
        if moved is None:
            return False
        has_moved = moved.entry_id != self._place.entry_id
        self._place, self._running = moved, ()
        return has_moved

    def _note_same(self, moment: datetime) -> None:
        """
        Let the turn of a dashboard count that is there already, also in a pause.

        No picture has to arrive for it.
        """
        place = self._place
        if place is None or place.has_arrived or not self._is_turn_wanted:
            return
        if self._there_id == self._shown():
            since = min(place.since, moment)
            self._place = replace(place, since=since, has_arrived=True)

    def _note_picture(self, moment: datetime) -> None:
        """Let another dashboard arrive. The time of its turn counts from then."""
        dashboard_id, place = self._shown(), self._place
        if self._paused is not None or dashboard_id in (None, self._there_id):
            return
        self._there_id = dashboard_id
        if (
            place is not None
            and not place.has_arrived
            and dashboard_id == dashboard_of(self._entries, place)
        ):
            since = max(place.since, moment)
            self._place = replace(place, since=since, has_arrived=True)

    def _may_start(self, rule: Rule, moment: datetime) -> bool:
        """Return whether the limit lets a rule start, as `RunningRules` does it."""
        limited_until = self._plan.limited_until.get(rule.id)
        if limited_until is None or moment >= limited_until:
            return True
        # One that is shown only lasts longer.
        target = self._target()
        shown = target.running if target else None
        return (
            shown is not None
            and shown.rule_id == rule.id
            and moment - shown.started_at < AGAIN_TIME
        )


def _starts(
    plan: Plan, after: datetime, until: datetime, zone: tzinfo
) -> Iterator[Starts]:
    """
    Return the rules that start at each moment, in the order of their list.

    That is done step by step, so that nothing is worked out in vain if there are many.
    """
    while after < until:
        end = min(after + HALF_AN_HOUR, until)
        # The clock shows no other hours in between, also if it changes meanwhile. In
        # a whole hour it could: 01:45 to 03:15, if it skips only half an hour.
        hours = {moment.astimezone(zone).hour for moment in (after, end)}
        found: dict[datetime, list[Rule]] = {}
        for rule in plan.rules:
            fixed = plan.times.get(rule.id, ())
            near = [one for one in fixed if one.clock.hour in hours]
            for moment in times_between(near, after, end, zone):
                found.setdefault(moment, []).append(rule)
        for moment in sorted(found):
            yield moment, found[moment]
        after = end
