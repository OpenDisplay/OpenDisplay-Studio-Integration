"""
Which changes of a display are still to come today, as far as that is known.

That are the starts of rules at fixed times, the ends of rules and messages, the turns
of a list, and the end of a pause. Nobody knows when another trigger fires. It is worked
out with the same functions that decide what a display shows, so it follows the same
order.

The time of a turn counts from the arrival of its first picture. Here an upload takes no
time, but a picture that is in no hurry waits for the shortest interval, as it really
does.

It knows nothing of Home Assistant, so it can be tested as a table.
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import datetime, time, timedelta, tzinfo
from functools import cache
from typing import TYPE_CHECKING, Any, Final, Literal, NamedTuple

from .dashboard_list import (
    Turns,
    dashboard_ends_at,
    dashboard_of,
    is_same_step,
    place_at,
    place_beside,
)
from .due_changes import Showing
from .rule_clock import ClockTimes, moments_in
from .what_runs import (
    AGAIN_TIME,
    Running,
    Target,
    end_of,
    ends_at,
    nobody_wants,
    source_of,
    still_running,
    what_should_show,
    with_started,
)

if TYPE_CHECKING:
    from collections.abc import Callable, Iterator, Mapping

    from .rules import Move, Rule
    from .send_rules import Paused

type ComingCause = Literal["rule", "rule_ended", "pause_ended", "turn", Move]

# This is worked out at each news of a display, and a rule can have hundreds of times.
MOST_ITEMS: Final = 30
MOST_MOMENTS: Final = 500
MOST_STARTS: Final = 1000
# How many turns are told in a row. Then it goes on in turn.
MOST_TURNS: Final = 3


@dataclass(frozen=True, slots=True)
class Plan:
    """What the owner of the rules knows, and of the list."""

    # Those that are turned on, in the order in which they were made.
    rules: tuple[Rule, ...]
    # The fixed times that Home Assistant listens to, by the ID of the rule.
    times: Mapping[str, ClockTimes]
    running: tuple[Running, ...]
    # Without a list.
    normal_id: str | None
    # Until when rules start nothing that changed the display too often.
    limited_until: Mapping[str, datetime]
    # None if there is no list in use.
    turns: Turns | None = None
    # When rules moved it just now.
    moved_at: Mapping[str, datetime] = field(default_factory=dict)


class Display(NamedTuple):
    """What belongs to one display alone."""

    can_show: Callable[[str], bool]
    paused: Paused | None = None
    # The dashboard that is there, and since when, if that is known.
    shown_id: str | None = None
    delivered_at: datetime | None = None
    # Whether another picture is about to get there. False if it fails or sleeps.
    is_on_its_way: bool = False
    minimum_interval: timedelta = timedelta()
    # Whether the last picture got there. If not, `shown_id` only may be there.
    has_arrived: bool = True
    # What is there, whoever sent it.
    showing: Showing = Showing()
    # Whether Studio keeps the content up to date. If not, only changes are sent.
    is_automatic: bool = True
    # Whether the display still has to get a change.
    has_change: bool = False


class ComingChange(NamedTuple):
    """Another dashboard at a time. None if a pause ends and none is sent then."""

    at: datetime
    dashboard_id: str | None
    cause: ComingCause
    # Also of a rule that moves the list.
    rule_name: str | None = None
    # Until when more turns follow that are not told.
    in_turn_until: datetime | None = None
    # Whether the list can be elsewhere if earlier pictures are late. Not for a turn.
    is_likely: bool = False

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
            **({"isLikely": True} if self.is_likely else {}),
        }


class Coming(NamedTuple):
    """The changes until midnight, by time."""

    items: tuple[ComingChange, ...]
    # The midnight. After it nothing of this counts, also not that there is nothing.
    valid_until: datetime
    # Whether there may be more of them.
    is_cut: bool = False

    def as_dict(self) -> dict[str, Any]:
        """Return it as the panel gets it."""
        items = [item.as_dict() for item in self.items]
        return {
            "items": items,
            "validUntil": self.valid_until.isoformat(),
            **({"isCut": True} if self.is_cut else {}),
        }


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
        return Coming((), midnight)
    day = _Day(plan, display, now, zone)
    lines = _Lines(day)
    # Without a list there is nothing to move.
    rules = [rule for rule in plan.rules if plan.turns or rule.move is None]
    times = [plan.times.get(rule.id, {}) for rule in rules]
    starts = moments_in(times, now, midnight, zone)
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
            return Coming(tuple(lines.items), midnight)
        if looks == MOST_MOMENTS or day.starts >= MOST_STARTS:
            # That is as far as anybody looked.
            lines.end_turns(moment)
            break
        starting: list[Rule] = []
        if begins is not None and begins[0] == moment:
            starting = [rules[place] for place in begins[1]]
            begins = next(starts, None)
        change = day.go_to(moment, starting)
        if moment < resumes_at:
            continue
        if display.paused is not None and moment == resumes_at:
            change = ComingChange(moment, day.sent_after_pause, "pause_ended")
        if not lines.take_in(moment, change):
            break
    return Coming(tuple(lines.items), midnight, is_cut=True)


class _Lines:
    """What is told. Of many turns in a row only the first ones are."""

    def __init__(self, day: _Day) -> None:
        self._day = day
        self.items: list[ComingChange] = []
        self._turns_in_a_row = 0
        # When the first turn comes that is not told, while no more are.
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
                if change is None and moment <= self._more_from:
                    # Something took its place, and nothing was left out so far.
                    self._more_from = next_turn
                return True
            self.end_turns(moment)
        is_in_a_row = self._day.shows_turn and (change is None or is_turn)
        if not is_in_a_row:
            self._turns_in_a_row = 0
        if change is None:
            return True
        if len(self.items) == MOST_ITEMS:
            return False
        self.items.append(change)
        self._turns_in_a_row += is_in_a_row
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
        self._interval = display.minimum_interval
        # Whether the turns never end by themselves, and none waits for the interval.
        times = [
            timedelta(minutes=one.minutes or 0)
            for one in self._entries
            if self._can_show(one.dashboard_id)
        ]
        self.goes_round = all(
            minutes and minutes >= self._interval for minutes in times
        )
        self._round = sum(times, timedelta())
        self._paused = display.paused
        self._ends_at = cache(self._end_of)
        self._running = still_running(plan.running, self._find_rule, now, zone)
        # How many were looked at, also those that the limit keeps back.
        self.starts = 0
        # Numbers for the starts, so that of several at once the last one wins. They are
        # newer than what somebody sent.
        self._showing = display.showing
        asked = [one.asked for one in self._running]
        self._asked = max(asked, default=0) + (self._showing.request or 0)
        self._is_automatic = display.is_automatic
        self._has_change = display.has_change
        self._moved_at = dict(plan.moved_at)
        self.dashboard_id = self._wanted_id = self._shown()
        # What may be there, and what surely is.
        self._there_id = display.shown_id
        self._arrived_id = display.shown_id if display.has_arrived else None
        self._delivered_at = display.delivered_at
        # When the display gets the dashboard that it should show. None if it has it, or
        # if nobody knows. Until then a turn has not arrived.
        self._picture_at: datetime | None = None
        # Whether the turn of now counts from a time that is only expected, and whether
        # the list went on from such a turn.
        self._is_expected = False
        self._is_likely = False
        if self._paused is None and self.dashboard_id != self._arrived_id:
            self._expect_first(now, is_on_its_way=display.is_on_its_way)

    def _expect_first(self, now: datetime, *, is_on_its_way: bool) -> None:
        """Find out when the picture arrives that a display does not have yet."""
        place = self._place
        is_waiting = place is not None and not place.has_arrived and self.shows_turn
        if is_on_its_way:
            # The seconds would be other ones in each news.
            minute = now.replace(second=0, microsecond=0)
            self._expect(minute if minute == now else minute + timedelta(minutes=1))
        elif place is not None and is_waiting and place.since > now:
            self._expect(place.since)

    @property
    def _normal_id(self) -> str | None:
        if self._place is None:
            return self._plan.normal_id
        return dashboard_of(self._entries, self._place)

    def _target(self) -> Target | None:
        return what_should_show(
            self._running, self._find_rule, self._normal_id, self._can_show
        )

    def _shown(self) -> str | None:
        """Return the dashboard that should be there. The normal one may be a Draft."""
        target = self._target()
        if target and (target.is_message or self._can_show(target.dashboard_id)):
            return target.dashboard_id
        return None

    @property
    def sent_after_pause(self) -> str | None:
        """Return the dashboard that the end of a pause brings, if it brings one."""
        is_sent = self._is_refreshed or self._has_change
        return self.dashboard_id if is_sent else None

    @property
    def _is_refreshed(self) -> bool:
        """Whether what should be there is sent again. A message goes out only once."""
        target = self._target()
        return self._is_automatic and not (target and target.is_message)

    def _told(self) -> str | None:
        """Return the dashboard that should be there. None if another picture stays."""
        shown = self._shown()
        is_right = self._is_refreshed or self._has_change or shown == self._arrived_id
        return shown if is_right else None

    def _note_change(self, *, has_started: bool) -> None:
        """
        Note whether the display has to get what it should show, as `RunningRules` does.

        What somebody sent stays, unless a rule begins after that.
        """
        shown, target = self._shown(), self._target()
        before, self._wanted_id = self._wanted_id, shown
        if shown == before:
            is_replaced = has_started and self._showing.is_of_others
            self._has_change = self._has_change or is_replaced
        elif not has_started and target and self._showing.is_newer_than(target.running):
            self._has_change = False
        else:
            self._has_change = shown != self._arrived_id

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
        """Return when each rule and message ends that runs now."""
        for one in self._running:
            if one.message is not None:
                end = end_of(one, self._find_rule, self._zone)
            else:
                end = self._ends_at(one.rule_id, one.started_at)
            if end is not None:
                yield end

    def _end_of(self, rule_id: str, started_at: datetime) -> datetime | None:
        rule = self._find_rule(rule_id)
        return None if rule is None else ends_at(rule, started_at, self._zone)

    def go_to(self, moment: datetime, starting: list[Rule]) -> ComingChange | None:
        """
        Take in what happens at the next moment, and return what it changes.

        First rules end, then the next turn begins, and then rules start.
        """
        self._catch_up(moment - timedelta.resolution)
        target, before, ran = self._target(), self._told(), self._running
        is_resumed = self._paused is not None and moment == self._paused.until
        if is_resumed:
            self._paused = None
        if any(end <= moment for end in self.ends()):
            self._running = still_running(
                self._running, self._find_rule, moment, self._zone
            )
        self._note_change(has_started=False)
        shown = self._told()
        cause: ComingCause = "turn" if shown == before else "rule_ended"
        change = ComingChange(moment, None, cause)
        self._pass_turns(moment)
        self._note_same(moment)
        # What a rule showed goes away at once, but nothing passes the end of a pause.
        is_over = not is_resumed and self._is_there_what_ended(target, ran)
        is_hurried = is_over
        shown, has_moved = self._told(), False
        self.starts += len(starting)
        for rule in starting:
            if rule.move is not None:
                wanted, earlier = self._target(), self._running
                is_step = self._move(rule, rule.move, moment)
                if is_step:
                    left = self._dashboards_of(earlier) - {self._shown()}
                    is_over = is_over or self._there_id in left
                elif self._running != earlier:
                    is_over = is_over or self._is_there_what_ended(wanted, earlier)
                has_moved = has_moved or is_step
                is_limited = moment < self._plan.limited_until.get(rule.id, moment)
                begun = ComingChange(moment, None, rule.move, rule.name)
                hurries = is_over or (rule.is_hurried and not is_limited)
            else:
                is_step = self._start(rule, moment)
                begun = ComingChange(moment, None, "rule", rule.name)
                hurries = is_over or rule.is_hurried
            # Whatever was the last to change the dashboard gets the credit.
            if self._told() != shown:
                shown = self._told()
                ended = ComingChange(moment, None, "rule_ended")
                change, is_hurried = (begun, hurries) if is_step else (ended, is_over)
            elif is_step:
                is_hurried = is_hurried or hurries
        self._note_same(moment)
        self.dashboard_id = shown
        if is_resumed or has_moved or shown != before:
            wait = timedelta() if is_hurried else self._interval
            self._expect(max(moment, (self._delivered_at or moment - wait) + wait))
            self._arrive(moment)
        elif is_hurried and self._picture_at is not None:
            # It is still on its way, and must not wait any longer.
            self._expect(moment)
            self._arrive(moment)
        if shown in (None, before):
            return None
        return change._replace(
            dashboard_id=shown,
            is_likely=self._is_likely
            and self._is_turn_wanted
            and change.cause != "turn",
        )

    def _dashboards_of(self, running: tuple[Running, ...]) -> set[str]:
        sources = [source_of(one, self._find_rule) for one in running]
        shown = {one.dashboard_id or self._normal_id for one in sources if one}
        return {dashboard_id for dashboard_id in shown if dashboard_id}

    def _is_there_what_ended(
        self, before: Target | None, ran: tuple[Running, ...]
    ) -> bool:
        """
        Return whether rules ended, and the display still has what nobody wants now.

        `RunningRules` lets the return wait for nothing then.
        """
        there_id, target = self._there_id, self._target()
        if before is None or target is None or there_id in (None, target.dashboard_id):
            return False
        ended = tuple(one for one in ran if one not in self._running)
        is_same = before.dashboard_id == target.dashboard_id
        if not ended or (before.is_normal and target.is_normal and not is_same):
            return False
        if before.rule is not None and before.dashboard_id == there_id:
            return True
        return bool(
            nobody_wants(
                {there_id},
                target.dashboard_id,
                self._normal_id,
                running=self._dashboards_of(self._running),
                ended=self._dashboards_of(ended),
            )
        )

    def _catch_up(self, moment: datetime) -> None:
        """Let pictures arrive and turns pass until a moment, however many that are."""
        self._arrive(moment)
        if self.goes_round and self.shows_turn:
            # Only the last round matters for what is there and since when.
            self._pass_turns(moment - self._round)
        while (turn := self.next_turn()) is not None and turn <= moment:
            self._pass_turns(turn)
            self._expect(turn)
            self._arrive(turn)
        self._pass_turns(moment)
        self._note_same(moment)

    def _pass_turns(self, moment: datetime) -> None:
        if self._place is not None and moment > self._place.since:
            before = self._place.entry_id
            self._place = place_at(self._entries, self._place, moment, self._can_show)
            if self._is_expected and self._place.entry_id != before:
                self._is_likely = True

    def _start(self, rule: Rule, moment: datetime) -> bool:
        """Start a rule. Return whether its own dashboard is shown now."""
        if not self._may_start(rule, moment):
            return False
        lasts_longer = self._goes_on(rule, moment)
        self._asked += 1
        new = Running(rule.id, moment, asked=self._asked)
        self._running = with_started(self._running, new, self._find_rule)
        target = self._target()
        is_shown = target is not None and target.running == new
        if is_shown and not lasts_longer:
            self._note_change(has_started=True)
        return is_shown

    def _move(self, rule: Rule, move: Move, moment: datetime) -> bool:
        """
        Go to the dashboard beside the one of now, as `RunningRules` does it.

        Return whether there is another one. If not, it only ends the rules.
        """
        is_same = is_same_step(self._moved_at.get(rule.id), moment)
        if self._place is None or self._paused is not None or is_same:
            return False
        turns = Turns(self._entries, self._place)
        moved = place_beside(turns, move, moment, self._can_show)
        if moved is None:
            return False
        has_moved = moved.entry_id != self._place.entry_id
        if has_moved or self._running:
            self._moved_at[rule.id] = moment
        self._place, self._running = moved, ()
        self._note_change(has_started=has_moved)
        return has_moved

    def _expect(self, arrives_at: datetime) -> None:
        """Let the picture of what should be shown arrive then, if it is not there."""
        self._picture_at = None
        if self._paused is not None or self._told() in (None, self._arrived_id):
            return
        self._picture_at = arrives_at
        if self._place is not None and self._is_turn_wanted:
            self._is_expected = self._is_expected or not self._place.has_arrived
            self._place = self._place.waiting_until(arrives_at)

    def _arrive(self, moment: datetime) -> None:
        """Take in a picture that got there by a moment."""
        arrived_at, place = self._picture_at, self._place
        if arrived_at is None or arrived_at > moment:
            return
        self._picture_at = None
        self._there_id = self._arrived_id = self._shown()
        # From now on nothing is there that somebody sent.
        self._showing = Showing()
        self._delivered_at = arrived_at
        # Nobody can draw a message again whose text is lost.
        self._running = tuple(
            one
            for one in self._running
            if not one.has_lost_text or one.rule_id == self._there_id
        )
        if (
            place is not None
            and not place.has_arrived
            and dashboard_of(self._entries, place) == self._there_id
        ):
            self._place = replace(place, since=arrived_at, has_arrived=True)

    def _note_same(self, moment: datetime) -> None:
        """
        Let the turn of a dashboard count that is there already, also in a pause.

        No picture has to arrive for it.
        """
        place = self._place
        if place is None or place.has_arrived or not self._is_turn_wanted:
            return
        if self._arrived_id == self._shown():
            since = min(place.since, moment)
            self._place = replace(place, since=since, has_arrived=True)

    def _may_start(self, rule: Rule, moment: datetime) -> bool:
        """Return whether the limit lets a rule start, as `RunningRules` does it."""
        limited_until = self._plan.limited_until.get(rule.id)
        if limited_until is None or moment >= limited_until:
            return True
        return self._goes_on(rule, moment)

    def _goes_on(self, rule: Rule, moment: datetime) -> bool:
        """Return whether a rule is shown that only lasts longer if it fires again."""
        target = self._target()
        shown = target.running if target else None
        return (
            shown is not None
            and shown.rule_id == rule.id
            and moment - shown.started_at < AGAIN_TIME
        )
