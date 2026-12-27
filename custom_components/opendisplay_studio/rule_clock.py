"""
When the fixed times in the triggers of a rule come, or came.

So Studio can make up for a time that passed while Home Assistant was off. Nobody can
say that of any other trigger, nor of a time that a helper, a sensor or a template has.

It is calculated as Home Assistant does it: a time that the clock skips in spring does
not come on that day, and one that it shows twice in autumn comes twice.
"""

from __future__ import annotations

from collections.abc import Iterable, Iterator, Mapping, Sequence
from datetime import UTC, datetime, time, timedelta, tzinfo
from typing import Any, Final, NamedTuple

WEEKDAYS: Final = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
# A time that comes once a week came within them, in any time zone.
LOOK_BACK: Final = timedelta(days=8)


class FixedTime(NamedTuple):
    """A time of the day, on some days of the week."""

    clock: time
    # As `date.weekday` counts them.
    weekdays: frozenset[int]


# The fixed times of a rule, by the hour and the minute that a clock shows then.
type ClockTimes = Mapping[tuple[int, int], Sequence[FixedTime]]


def by_minute(times: Iterable[FixedTime]) -> ClockTimes:
    """Return fixed times by the minute, so that nobody has to look at all of them."""
    found: dict[tuple[int, int], list[FixedTime]] = {}
    for fixed in times:
        minute = (fixed.clock.hour, fixed.clock.minute)
        found.setdefault(minute, []).append(fixed)
    return found


def moments_in(
    times: Sequence[ClockTimes], after: datetime, until: datetime, zone: tzinfo
) -> Iterator[tuple[datetime, list[int]]]:
    """
    Return each moment after one and before another at which fixed times come.

    With it come the places in `times` of those that have it. `after` is in UTC.

    It gives the same as `times_between`, but one minute after the other, so that nobody
    pays for what is not looked at. No clock changes within half an hour of UTC.
    """
    wanted = set().union(*times)
    begin = after.replace(minute=after.minute // 30 * 30, second=0, microsecond=0)
    while wanted and begin < until:
        local = begin.astimezone(zone)
        for passed in range(30):
            clock = local.replace(tzinfo=None) + timedelta(minutes=passed)
            minute = (clock.hour, clock.minute)
            if minute not in wanted:
                continue
            found: dict[int, list[int]] = {}
            for place, one in enumerate(times):
                for second in {
                    fixed.clock.second
                    for fixed in one.get(minute, ())
                    if clock.weekday() in fixed.weekdays
                }:
                    found.setdefault(second, []).append(place)
            for second in sorted(found):
                moment = begin + timedelta(minutes=passed, seconds=second)
                if after < moment < until:
                    yield moment, found[second]
        begin += timedelta(minutes=30)


def fixed_times(checked: Iterable[dict[str, Any]]) -> list[FixedTime]:
    """Return the fixed times in triggers that Home Assistant checked."""
    return [
        # Home Assistant looks at whole seconds only.
        FixedTime(clock.replace(microsecond=0), _weekdays(trigger.get("weekday")))
        for trigger in checked
        # Only Home Assistant knows what a template says.
        if trigger.get("platform") == "time" and trigger.get("enabled", True) is True
        for clock in trigger.get("at", [])
        if isinstance(clock, time)
    ]


def follows_the_clock(checked: dict[str, Any]) -> bool:
    """Return whether Home Assistant plans a trigger ahead by the time of the day."""
    return checked.get("platform") in ("time", "time_pattern")


def _weekdays(value: str | list[str] | None) -> frozenset[int]:
    if value is None:
        return frozenset(range(7))
    names = [value] if isinstance(value, str) else value
    return frozenset(WEEKDAYS.index(name) for name in names)


def times_between(
    times: Iterable[FixedTime], after: datetime, until: datetime, zone: tzinfo
) -> list[datetime]:
    """Return each moment after one and up to another at which a fixed time comes."""
    day = after.astimezone(zone).date()
    last_day = until.astimezone(zone).date()
    found = set()
    times = list(times)
    while day <= last_day:
        for fixed in times:
            if day.weekday() in fixed.weekdays:
                found.update(_moments(datetime.combine(day, fixed.clock, zone)))
        day += timedelta(days=1)
    return sorted(moment for moment in found if after < moment <= until)


def _moments(local: datetime) -> set[datetime]:
    """Return when the clock shows a time: mostly once, but also never or twice."""
    moments = {local.replace(fold=fold).astimezone(UTC) for fold in (0, 1)}
    clock = local.replace(tzinfo=None)
    return {
        moment
        for moment in moments
        if moment.astimezone(local.tzinfo).replace(tzinfo=None, fold=0) == clock
    }


def last_time(
    times: Iterable[FixedTime], after: datetime, until: datetime, zone: tzinfo
) -> datetime | None:
    """Return the last such moment, or None if none came."""
    began = max(after, until - LOOK_BACK)
    return next(reversed(times_between(times, began, until, zone)), None)
