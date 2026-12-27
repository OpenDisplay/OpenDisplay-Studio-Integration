"""
Which changes of a display are still to come today, as far as that is known.

That are the starts of rules at fixed times, the ends of rules, and the end of a pause.
Nobody knows when another trigger fires. It is worked out with the same functions that
decide what a display shows, so it follows the same order.

It knows nothing of Home Assistant, so it can be tested as a table.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time, timedelta, tzinfo
from functools import cache
from typing import TYPE_CHECKING, Any, Final, Literal, NamedTuple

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

    from .rules import Rule
    from .send_rules import Paused

type ComingCause = Literal["rule", "rule_ended", "pause_ended"]
type Starts = tuple[datetime, list[Rule]]

# This is worked out at each news of a display, and a rule can have hundreds of times.
MOST_ITEMS: Final = 30
MOST_MOMENTS: Final = 500
MOST_STARTS: Final = 1000
HALF_AN_HOUR: Final = timedelta(minutes=30)


@dataclass(frozen=True, slots=True)
class Plan:
    """What the owner of the rules knows. A pause belongs to one display instead."""

    # Those that are turned on, in the order in which they were made.
    rules: tuple[Rule, ...]
    # The fixed times that Home Assistant listens to, by the ID of the rule.
    times: Mapping[str, tuple[FixedTime, ...]]
    running: tuple[Running, ...]
    normal_id: str | None
    # Until when rules start nothing that changed the display too often.
    limited_until: Mapping[str, datetime]


class ComingChange(NamedTuple):
    """Another dashboard at a time. None if a pause ends and none can be shown."""

    at: datetime
    dashboard_id: str | None
    cause: ComingCause
    rule_name: str | None = None

    def as_dict(self) -> dict[str, Any]:
        """Return it as the panel gets it."""
        name = {} if self.rule_name is None else {"ruleName": self.rule_name}
        return {
            "at": self.at.isoformat(),
            "dashboardId": self.dashboard_id,
            "cause": self.cause,
            **name,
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


def coming_changes(
    plan: Plan,
    paused: Paused | None,
    can_show: Callable[[str], bool],
    now: datetime,
    zone: tzinfo,
) -> Coming:
    """
    Return what a display will show after now and before midnight. `now` is in UTC.

    Each moment gives one line at most, and only if the dashboard changes. The end of a
    pause always gives one, unless there is too much before it. During the pause the
    rules start and end unseen.
    """
    midnight = next_midnight(now, zone)
    resumes_at = now if paused is None else paused.until
    if resumes_at is None or resumes_at >= midnight:
        return Coming(())
    day = _Day(plan, cache(can_show), now, zone)
    items: list[ComingChange] = []
    starts = _starts(plan, now, midnight, zone)
    begins = next(starts, None)
    moment = now
    for looks in range(MOST_MOMENTS + 1):
        moments = [*day.ends(), midnight]
        if begins is not None:
            moments.append(begins[0])
        if resumes_at > moment:
            moments.append(resumes_at)
        moment = min(moments)
        if moment >= midnight:
            return Coming(tuple(items))
        if looks == MOST_MOMENTS or day.starts >= MOST_STARTS:
            break
        rules: list[Rule] = []
        if begins is not None and begins[0] == moment:
            rules, begins = begins[1], next(starts, None)
        change = day.go_to(moment, rules)
        if paused is not None and moment == resumes_at:
            change = ComingChange(moment, day.dashboard_id, "pause_ended")
        if change is None or moment < resumes_at:
            continue
        if len(items) == MOST_ITEMS:
            break
        items.append(change)
    return Coming(tuple(items), is_cut=True)


class _Day:
    """What runs at a moment that is still to come."""

    def __init__(
        self,
        plan: Plan,
        can_show: Callable[[str], bool],
        now: datetime,
        zone: tzinfo,
    ) -> None:
        self._plan = plan
        self._find_rule = {rule.id: rule for rule in plan.rules}.get
        self._can_show = can_show
        self._zone = zone
        self._running = still_running(plan.running, self._find_rule, now, zone)
        # How many were looked at, also those that the limit keeps back.
        self.starts = 0
        # Numbers for the starts, so that of several at once the last one wins.
        self._asked = max((one.asked for one in self._running), default=0)
        self.dashboard_id = self._shown_by(self._target())

    def _target(self) -> Target | None:
        return what_should_show(
            self._running, self._find_rule, self._plan.normal_id, self._can_show
        )

    def _shown_by(self, target: Target | None) -> str | None:
        """Return the dashboard of a target. The normal one may be a Draft."""
        if target is None or not self._can_show(target.dashboard_id):
            return None
        return target.dashboard_id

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
        """Take in what ends and what starts at the next moment, and what it changes."""
        self._running = still_running(
            self._running, self._find_rule, moment, self._zone
        )
        self.starts += len(starting)
        for rule in starting:
            if self._may_start(rule, moment):
                self._asked += 1
                new = Running(rule.id, moment, asked=self._asked)
                self._running = with_started(self._running, new, self._find_rule)
        target, before = self._target(), self.dashboard_id
        self.dashboard_id = self._shown_by(target)
        if target is None or self.dashboard_id in (None, before):
            return None
        change = ComingChange(moment, self.dashboard_id, "rule_ended")
        if target.running is None or target.running.started_at != moment:
            return change
        name = target.rule.name if target.rule else None
        return change._replace(cause="rule", rule_name=name)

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
    rules = [rule for rule in plan.rules if rule.move is None]
    while after < until:
        end = min(after + HALF_AN_HOUR, until)
        # The clock shows no other hours in between, also if it changes meanwhile. In
        # a whole hour it could: 01:45 to 03:15, if it skips only half an hour.
        hours = {moment.astimezone(zone).hour for moment in (after, end)}
        found: dict[datetime, list[Rule]] = {}
        for rule in rules:
            fixed = plan.times.get(rule.id, ())
            near = [one for one in fixed if one.clock.hour in hours]
            for moment in times_between(near, after, end, zone):
                found.setdefault(moment, []).append(rule)
        for moment in sorted(found):
            yield moment, found[moment]
        after = end
