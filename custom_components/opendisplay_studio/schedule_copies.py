"""
Copy the schedule of a display to another one, after a look at what will change.

The panel gets data and codes, which it puts into words. What belongs to the display
itself stays: its shortest interval, its margins, its pause and its last sends.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, replace
from datetime import timedelta
from typing import TYPE_CHECKING, Any, cast
from uuid import uuid4

from homeassistant.exceptions import ServiceValidationError

from .const import DOMAIN
from .copied_triggers import copied_triggers
from .rules import DamagedRule, Rule, parse_rule
from .schedule_store import shortest_interval
from .schedules import MINIMUM_MINUTES, Schedule, short_turns
from .send_checks import check_choice, known_name, ready_dashboard
from .validation import RefusedError, fail, integer

if TYPE_CHECKING:
    from collections.abc import Iterator

    from homeassistant.core import HomeAssistant

    from . import OpenDisplayStudioData

    type Details = dict[str, Any]


@dataclass(frozen=True, slots=True)
class CopyRequest:
    """Which schedule goes where, and the shortest interval if the user changes that."""

    source_id: str
    target_id: str
    minimum_minutes: int | None = None


@dataclass(frozen=True, slots=True)
class ScheduleCopy:
    """What a copy would change, and what stands in its way."""

    before: Schedule | None
    # With the IDs of the source, so that two reviews of the same are the same.
    after: Schedule
    problems: list[Details]
    notes: list[Details]
    # Stands for all that the user was shown.
    token: str

    def as_dict(self) -> Details:
        """Return it as the panel gets it."""
        return {
            "before": self.before and _shown(self.before),
            "after": _shown(self.after),
            "problems": self.problems,
            "notes": self.notes,
            "token": self.token,
        }

    def stored(self, known: object) -> Details:
        """
        Return the entry to store, with IDs of its own.

        `known` is the entry of now. What only a newer Studio knows there stays.
        """
        kept = known if self.before is not None and isinstance(known, dict) else {}
        entries = tuple(replace(one, id=uuid4().hex) for one in self.after.entries)
        rules = [{**rule, "id": uuid4().hex} for rule in _rules(self.after)]
        entry = kept | replace(self.after, entries=entries).as_dict()
        # Without a list or rules the entry looks as before the first one.
        for key, has_some in (("list", entries), ("rules", rules)):
            if not has_some:
                entry.pop(key, None)
        return {**entry, "rules": rules} if rules else entry


def review_copy(hass: HomeAssistant, request: CopyRequest) -> ScheduleCopy:
    """
    Return what a copy would change. Nothing is stored.

    Raises `ServiceValidationError` if a display is gone or its size is not known, and
    `DashboardValidationError` if there is nothing that can be copied.
    """
    schedules = cast("OpenDisplayStudioData", hass.data[DOMAIN]).schedules
    source_id, target_id = request.source_id, request.target_id
    source_name, target_name = known_name(hass, source_id), known_name(hass, target_id)
    if source_id == target_id:
        message = f"{target_name}: a display cannot get its own schedule"
        raise RefusedError("same_display", message)
    if error := schedules.error(source_id):
        fail(error)
    source, before = schedules.get(source_id), schedules.get(target_id)
    if source is None or not source.normal_dashboards:
        message = f"{source_name}: choose the dashboard that it shows by itself"
        raise RefusedError("no_schedule", message)

    notes: list[Details] = []
    if schedules.error(target_id):
        notes.append({"code": "target_damaged"})
    if source.list_errors:
        notes.append({"code": "turns_left_out", "count": len(source.list_errors)})
    minimum_minutes = before.minimum_minutes if before else None
    if request.minimum_minutes is not None:
        minimum_minutes = integer(
            request.minimum_minutes, f"{target_name}: minimumMinutes", *MINIMUM_MINUTES
        )
    minimum = shortest_interval(hass, target_id, minimum_minutes)
    after = replace(
        source,
        minimum_minutes=minimum_minutes,
        longest_minutes=_longest(source.longest_minutes, minimum, notes),
        rules=tuple(_copied_rules(hass, request, source, notes)),
        list_errors=(),
    )
    problems = [
        *_unfit_dashboards(hass, target_id, after),
        *(_too_short(hass, after, minimum) if after.uses_list else ()),
    ]
    stored = [schedules.stored(one) for one in (source_id, target_id)]
    seen = [source_id, target_id, stored, _shown(after), notes]
    return ScheduleCopy(before, after, problems, notes, _digest(seen))


async def async_copy_schedule(
    hass: HomeAssistant, request: CopyRequest, token: str
) -> None:
    """
    Copy a schedule as the user has seen it with this token, or change nothing.

    Raises what `review_copy` raises, `RefusedError` if anything is another one by now
    or stands in the way, and `SaveUnconfirmedError`.
    """
    schedules = cast("OpenDisplayStudioData", hass.data[DOMAIN]).schedules
    name = known_name(hass, request.target_id)

    def replacement() -> Details:
        copy = review_copy(hass, request)
        if copy.token != token:
            message = f"{name}: a schedule was changed since it was shown"
            raise RefusedError("schedule_changed", message)
        if copy.problems:
            is_dashboard = [one["code"] != "turn_too_short" for one in copy.problems]
            code = "copy_refused" if any(is_dashboard) else "turn_too_short"
            places = "; ".join(map(_words, copy.problems))
            raise RefusedError(code, f"{name}: nothing was copied. {places}")
        return copy.stored(schedules.stored(request.target_id))

    await schedules.async_replace(request.target_id, name, replacement)


def _rules(schedule: Schedule) -> list[Details]:
    """Return the rules as the panel knows them, also those that are damaged."""
    return [
        rule.as_dict()
        if isinstance(rule, Rule)
        else {"id": rule.id, "name": rule.name, "problem": "invalid_rule"}
        for rule in schedule.rules
    ]


def _shown(schedule: Schedule) -> Details:
    return {"schedule": schedule.as_dict(), "rules": _rules(schedule)}


def _digest(value: object) -> str:
    text = json.dumps(value, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(text.encode()).hexdigest()


def _longest(
    minutes: int | None, minimum: timedelta, notes: list[Details]
) -> int | None:
    """Return the longest interval, which is never below the shortest one."""
    least = minimum // timedelta(minutes=1)
    if minutes is None or minutes >= least:
        return minutes
    notes.append({"code": "longest_raised", "from": minutes, "to": least})
    return least


def _copied_rules(
    hass: HomeAssistant, request: CopyRequest, source: Schedule, notes: list[Details]
) -> Iterator[Rule]:
    """Return the rules with the buttons of their new display, and note what changes."""
    for rule in source.rules:
        place = {"ruleId": rule.id, "ruleName": rule.name}
        if isinstance(rule, DamagedRule):
            notes.append({"code": "rule_left_out", **place})
            continue
        copied = copied_triggers(
            hass, rule.triggers, request.source_id, request.target_id
        )
        for before, after in copied.replaced.items():
            told = {"code": "button_replaced", **place, "from": before, "to": after}
            notes.append(told)
        if copied.names_source:
            notes.append({"code": "source_named", **place})
        # The IDs of its new triggers may be longer than what a rule can hold.
        yield parse_rule(rule.name, {**rule.as_dict(), "triggers": copied.triggers})


def _dashboards(schedule: Schedule) -> Iterator[tuple[str, Details]]:
    """Return each dashboard with its place, also that of a rule that is off."""
    if schedule.dashboard_id is not None:
        yield schedule.dashboard_id, {"place": "dashboard"}
    for entry in schedule.entries:
        yield entry.dashboard_id, {"place": "list", "entryId": entry.id}
    for rule in schedule.rules:
        if isinstance(rule, Rule) and rule.dashboard_id is not None:
            place = {"place": "rule", "ruleId": rule.id, "ruleName": rule.name}
            yield rule.dashboard_id, place


def _named(hass: HomeAssistant, dashboard_id: str) -> Details:
    store = cast("OpenDisplayStudioData", hass.data[DOMAIN]).dashboards
    dashboard = store.broken_entry(dashboard_id) or store.get(dashboard_id)
    name = dashboard["name"] if dashboard else None
    return {"dashboardId": dashboard_id, "dashboardName": name}


def _unfit_dashboards(
    hass: HomeAssistant, target_id: str, schedule: Schedule
) -> Iterator[Details]:
    store = cast("OpenDisplayStudioData", hass.data[DOMAIN]).dashboards
    for dashboard_id, place in _dashboards(schedule):
        try:
            check_choice(hass, ready_dashboard(store, dashboard_id), target_id)
        except ServiceValidationError as err:
            if err.translation_key == "display_unavailable":
                # Nobody knows what fits it.
                raise
            told = {"code": err.translation_key, **place, **_named(hass, dashboard_id)}
            sizes = err.translation_placeholders or {}
            if "display_size" in sizes:
                told["displaySize"] = sizes["display_size"]
                told["pictureSize"] = sizes["picture_size"]
            yield told


def _too_short(
    hass: HomeAssistant, schedule: Schedule, minimum: timedelta
) -> Iterator[Details]:
    for entry in short_turns(schedule, minimum):
        yield {
            "code": "turn_too_short",
            "place": "list",
            "entryId": entry.id,
            **_named(hass, entry.dashboard_id),
            "minutes": entry.minutes,
            "minimumMinutes": minimum // timedelta(minutes=1),
        }


def _words(problem: Details) -> str:
    """Return a problem for the message of an error, which only the log shows."""
    place = problem.get("ruleName") or problem["place"]
    dashboard = problem["dashboardName"] or problem["dashboardId"]
    return f"{place}, {dashboard}: {problem['code']}"
