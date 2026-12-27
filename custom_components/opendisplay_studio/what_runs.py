"""
What takes the place of the normal dashboard of a display now, and until when.

Those are the rules that a trigger has started, and short messages. What runs belongs to
an owner, which is the display itself.

It knows nothing of Home Assistant, so it can be tested as a table. Where it is kept,
and what makes Studio look at it, is in `running_rules.py`.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime, time, timedelta, tzinfo
from typing import Any, ClassVar, Final, Literal, NamedTuple

from .delivery_record import stored_time
from .rules import Rule

type FindRule = Callable[[str], Rule | None]
type Kind = Literal["rule", "message"]

# A rule whose dashboard is shown and that fires again so soon only lasts longer.
AGAIN_TIME: Final = timedelta(hours=1)
RULE_KEYS: Final = frozenset({"kind", "ruleId", "startedAt", "shownSince"})
MESSAGE_KEYS: Final = frozenset({"kind", "id", "startedAt", "endsAt", "text"})
MESSAGE_PREFIX: Final = "message-"
SHORTEST_MESSAGE: Final = timedelta(minutes=1)
LONGEST_MESSAGE: Final = timedelta(days=7)


def is_message_id(dashboard_id: str) -> bool:
    """Return whether this is the ID of a short message and not of a dashboard."""
    return dashboard_id.startswith(MESSAGE_PREFIX)


@dataclass(frozen=True, slots=True)
class Message:
    """
    A text for a while. It runs like a rule in a hurry whose dashboard has its own ID.

    The text is never stored. After a restart it is None: then the message can only stay
    where it is, because nobody can draw it.
    """

    id: str
    duration: timedelta
    text: str | None = field(default=None, repr=False)

    name: ClassVar[None] = None
    move: ClassVar[None] = None
    has_end: ClassVar[bool] = True
    is_hurried: ClassVar[bool] = True

    @property
    def dashboard_id(self) -> str:
        """The ID that stands where that of a dashboard stands else."""
        return self.id


@dataclass(frozen=True, slots=True)
class Running:
    """
    A rule that was started, or a message.

    The dashboard and the end of a rule follow from the rule.
    """

    # That of a message is its own.
    rule_id: str
    # Its end counts from here.
    started_at: datetime
    message: Message | None = None
    # Whether a message is over before its time, see `without_lost_messages`.
    is_over: bool = False
    # When it began, if it was started again since and only lasts longer.
    began_at: datetime | None = None
    # The number of the start, see `SentPictures.number_request`. It is not stored:
    # after a restart every picture is newer.
    asked: int = 0
    # What a newer Studio stored beside that.
    more: dict[str, Any] = field(default_factory=dict)

    @property
    def kind(self) -> Kind:
        """Which of the two it is."""
        return "rule" if self.message is None else "message"

    @property
    def has_lost_text(self) -> bool:
        """Whether it is a message from before a restart."""
        return self.message is not None and self.message.text is None

    def as_dict(self) -> dict[str, Any]:
        """Return it as it is stored."""
        if self.message is not None:
            return {
                **self.more,
                "kind": self.kind,
                "id": self.message.id,
                "startedAt": self.started_at.isoformat(),
                "endsAt": (self.started_at + self.message.duration).isoformat(),
            }
        return {
            **self.more,
            "kind": self.kind,
            "ruleId": self.rule_id,
            "startedAt": self.started_at.isoformat(),
            **({"shownSince": self.began_at.isoformat()} if self.began_at else {}),
        }

    @property
    def shown_since(self) -> datetime:
        """Return when it replaced what was there."""
        # The clock may have gone back meanwhile.
        return min(self.began_at or self.started_at, self.started_at)

    def lasting_from(self, now: datetime) -> Running:
        """Return it with an end that counts from now."""
        return replace(self, started_at=now, began_at=self.shown_since)


class Target(NamedTuple):
    """The dashboard that a display should show now, and what wants that."""

    dashboard_id: str
    # Whether that is the normal dashboard, also if a rule asks for it.
    is_normal: bool
    # What runs, and its rule or message. None if nothing does.
    running: Running | None = None
    rule: Rule | Message | None = None

    @property
    def is_message(self) -> bool:
        """Whether it is a message, which can always be shown."""
        return isinstance(self.rule, Message)

    @property
    def is_from_list(self) -> bool:
        """Whether the next turn of a list changes it: no rule names a dashboard."""
        return self.rule is None or self.rule.dashboard_id is None


def restored_running(value: object) -> Running | None:
    """Return what is stored about something that runs, or None if it is damaged."""
    if not isinstance(value, dict):
        return None
    if value.get("kind") == "message":
        return _restored_message(value)
    rule_id = value.get("ruleId")
    started_at = stored_time(value.get("startedAt"))
    if not isinstance(rule_id, str) or started_at is None:
        return None
    began_at = stored_time(value.get("shownSince"))
    more = {key: value[key] for key in value if key not in RULE_KEYS}
    return Running(rule_id, started_at, began_at=began_at, more=more)


def _restored_message(value: dict[str, Any]) -> Running | None:
    message_id = value.get("id")
    started_at = stored_time(value.get("startedAt"))
    end = stored_time(value.get("endsAt"))
    if not isinstance(message_id, str) or not is_message_id(message_id):
        return None
    if started_at is None or end is None:
        return None
    if not SHORTEST_MESSAGE <= end - started_at <= LONGEST_MESSAGE:
        return None
    more = {key: value[key] for key in value if key not in MESSAGE_KEYS}
    message = Message(message_id, end - started_at)
    return Running(message_id, started_at, message, more=more)


def without_lost_messages(
    running: tuple[Running, ...], but_id: str | None = None
) -> tuple[Running, ...]:
    """Return the same, but messages without a text are over, except for one."""
    return tuple(
        replace(one, is_over=True)
        if one.has_lost_text and one.rule_id != but_id
        else one
        for one in running
    )


def source_of(running: Running, find_rule: FindRule) -> Rule | Message | None:
    """Return the message or the rule that runs. None if the rule is gone."""
    return running.message or find_rule(running.rule_id)


def next_time(moment: datetime, clock: time, zone: tzinfo) -> datetime:
    """
    Return the next time after a moment at which the clock of a zone says this.

    A time that is skipped when the clock goes forward is the moment that it would have
    been without that. Of one that comes twice, the first after the moment counts.
    """
    today = moment.astimezone(zone).date()
    times = (
        datetime.combine(today + timedelta(days=days), clock, zone)
        .replace(fold=fold)
        .astimezone(UTC)
        for days in (0, 1)
        for fold in (0, 1)
    )
    return next(time for time in times if time > moment)


def ends_at(rule: Rule, started_at: datetime, zone: tzinfo) -> datetime | None:
    """Return when a rule that was started then ends, or None if it stays."""
    if rule.for_minutes is not None:
        return started_at + timedelta(minutes=rule.for_minutes)
    if rule.until is not None:
        return next_time(started_at, rule.until, zone)
    return None


def end_of(running: Running, find_rule: FindRule, zone: tzinfo) -> datetime | None:
    """Return when something that runs ends, or None if it stays or its rule is gone."""
    if running.message is not None:
        return running.started_at + running.message.duration
    rule = find_rule(running.rule_id)
    return None if rule is None else ends_at(rule, running.started_at, zone)


def still_running(
    running: tuple[Running, ...], find_rule: FindRule, now: datetime, zone: tzinfo
) -> tuple[Running, ...]:
    """
    Return what is not over, in the same order.

    A rule that is gone or turned off is over, and so is one that only moves a list. A
    start that lies ahead becomes the present: the clock went back.
    """
    left = []
    for one in running:
        source = source_of(one, find_rule)
        if source is None or source.move is not None or one.is_over:
            continue
        known = one if one.started_at <= now else replace(one, started_at=now)
        end = end_of(known, find_rule, zone)
        if end is None or end > now:
            left.append(known)
    return tuple(left)


def with_started(
    running: tuple[Running, ...], new: Running, find_rule: FindRule
) -> tuple[Running, ...]:
    """
    Return what runs after a rule was started, the newest last.

    It runs only once. If it has no end, the earlier ones without an end are gone,
    because nobody could get back to them.
    """
    same = (new.kind, new.rule_id)
    started = [one for one in running if (one.kind, one.rule_id) != same]
    # A start that was missed may be older than what runs. After the clock went back,
    # several may have started at the same moment, but their order stays.
    moment = (new.started_at, new.asked)
    later = (
        place
        for place, one in enumerate(started)
        if (one.started_at, one.asked) > moment
    )
    started.insert(next(later, len(started)), new)
    newest = [one for one in started if _stays(one, find_rule)][-1:]
    return tuple(one for one in started if one in newest or not _stays(one, find_rule))


def _stays(running: Running, find_rule: FindRule) -> bool:
    source = source_of(running, find_rule)
    return source is not None and not source.has_end


def nobody_wants(
    shown: set[str],
    target_id: str,
    normal_id: str | None,
    *,
    running: set[str],
    ended: set[str],
) -> set[str]:
    """
    Return the dashboards that a display may show although nothing asks for them.

    `running` and `ended` are the dashboards of the rules that go on, and that just
    ended. The normal one is returned only if a rule that ended showed it.
    """
    wanted = {target_id, *running}
    if normal_id and normal_id not in ended:
        wanted.add(normal_id)
    return shown - wanted


def what_should_show(
    running: tuple[Running, ...],
    find_rule: FindRule,
    normal_id: str | None,
    can_show: Callable[[str], bool],
) -> Target | None:
    """
    Return what a display should show, given what is not over yet.

    That is the message or the dashboard of the newest rule that can be shown, else the
    normal one. So a Draft or a deleted dashboard never leaves a display without a
    picture.
    """
    for one in reversed(running):
        source = source_of(one, find_rule)
        if source is None:
            continue
        dashboard_id = source.dashboard_id or normal_id
        if dashboard_id is None:
            continue
        if one.message is not None or can_show(dashboard_id):
            return Target(dashboard_id, dashboard_id == normal_id, one, source)
    return None if normal_id is None else Target(normal_id, is_normal=True)
