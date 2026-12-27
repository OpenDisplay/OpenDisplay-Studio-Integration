"""Tells an open panel which changes of the displays are still to come today."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, cast

from homeassistant.const import EVENT_CORE_CONFIG_UPDATE
from homeassistant.core import HassJob, callback
from homeassistant.helpers.event import async_call_later
from homeassistant.util import dt as dt_util

from .coming_changes import Coming, Display, Plan, coming_changes, next_midnight
from .const import DOMAIN, LOGGER, LONGEST_TIMER
from .private_errors import traceback_without_addresses
from .send_checks import dashboard_problem

if TYPE_CHECKING:
    from collections.abc import Callable

    from homeassistant.core import CALLBACK_TYPE, HomeAssistant

    from . import OpenDisplayStudioData


class ComingToday:
    """
    Works out what comes, as long as a panel is open.

    `describe` does so for one display. `tell` is called when nothing happened but the
    answer is another one: at midnight, in another time zone, or if the clock jumped.
    """

    def __init__(self, hass: HomeAssistant, tell: Callable[[], None]) -> None:
        """Wait for nothing yet."""
        self._hass = hass
        self._tell = tell
        # What the panel knows. None if that is nothing.
        self._told: dict[str, Coming | None] = {}
        # The displays for which it failed, so that the log says so once.
        self._failed: set[str] = set()
        self._stops: list[CALLBACK_TYPE] = []
        self._cancel_timer: CALLBACK_TYPE | None = None

    @callback
    def start(self) -> None:
        """Look again when the time asks for it."""
        self._stops = [
            self._hass.bus.async_listen(EVENT_CORE_CONFIG_UPDATE, self._look_again)
        ]
        self._plan_look()

    @callback
    def stop(self) -> None:
        """Leave no timer and no listener."""
        for stop in self._stops:
            stop()
        self._stops = []
        self._stop_timer()

    def describe(self, device_id: str) -> dict[str, Any]:
        """Return what the panel is told about a display."""
        coming = self._told[device_id] = self._coming(device_id)
        return {} if coming is None else {"coming": coming.as_dict()}

    def forget_others(self, device_ids: set[str]) -> None:
        """Forget the displays that are gone."""
        self._told = {one: self._told[one] for one in device_ids}
        self._failed &= device_ids

    def _coming(self, device_id: str) -> Coming | None:
        """Return what comes, or None if nobody knows."""
        try:
            coming = self._worked_out(device_id)
        except Exception as err:  # noqa: BLE001 - the panel needs all the rest
            if device_id not in self._failed:
                LOGGER.error(
                    "Could not work out what a display shows next:\n%s",
                    traceback_without_addresses(err),
                )
            self._failed.add(device_id)
            return None
        self._failed.discard(device_id)
        return coming

    def _worked_out(self, device_id: str) -> Coming | None:
        studio = cast("OpenDisplayStudioData", self._hass.data[DOMAIN])
        schedule = studio.schedules.get(device_id)
        rules = schedule.enabled_rules if schedule else ()
        limits = {
            rule.id: studio.running_rules.limit.ends_at((device_id, rule.id))
            for rule in rules
        }
        moves = {
            rule.id: studio.running_rules.moved_at(device_id, rule.id) for rule in rules
        }
        turns = studio.running_rules.places.turns(device_id)
        plan = Plan(
            rules,
            {
                rule.id: studio.armed_rules.fixed_times(device_id, rule.id)
                for rule in rules
            },
            studio.running_rules.still_running(device_id),
            None if turns else studio.schedules.normal_dashboard_id(device_id),
            {rule_id: until for rule_id, until in limits.items() if until is not None},
            turns,
            {rule_id: at for rule_id, at in moves.items() if at is not None},
        )
        latest = studio.sent_pictures.latest(device_id)
        display = Display(
            lambda one: dashboard_problem(self._hass, one, device_id) is None,
            studio.pauses.current(device_id),
            studio.running_rules.shown_dashboard(device_id),
            studio.delivery_times.last_known(device_id),
            _is_on_its_way(studio, device_id),
            studio.schedules.minimum_interval(device_id),
            has_arrived=latest is None or latest.counts_from is not None,
            showing=studio.running_rules.showing(device_id),
            is_automatic=device_id in studio.schedules.automatic(),
            has_change=studio.running_rules.change(device_id) is not None,
        )
        now, zone = dt_util.utcnow(), dt_util.get_default_time_zone()
        return coming_changes(plan, display, now, zone)

    def _stop_timer(self) -> None:
        if self._cancel_timer is not None:
            self._cancel_timer()
            self._cancel_timer = None

    def _plan_look(self) -> None:
        """Look again at midnight. The clock can jump, so also in between."""
        self._stop_timer()
        now = dt_util.utcnow()
        midnight = next_midnight(now, dt_util.get_default_time_zone())
        self._cancel_timer = async_call_later(
            self._hass,
            min(midnight - now, LONGEST_TIMER),
            HassJob(self._look_again, cancel_on_shutdown=True),
        )

    @callback
    def _look_again(self, _news: Any) -> None:
        """Tell only if that is new. A battery is not told each quarter of an hour."""
        self._plan_look()
        if any(self._coming(one) != told for one, told in self._told.items()):
            self._told.clear()
            self._tell()


def _is_on_its_way(studio: OpenDisplayStudioData, device_id: str) -> bool:
    """Return whether a display that waits for a dashboard gets it now."""
    rules = studio.running_rules
    if rules.places.is_held(device_id):
        return True
    latest = studio.sent_pictures.latest(device_id)
    # A display that sleeps gets it at some time, and so does one that failed.
    is_asleep = latest is not None and latest.status == "queued"
    if is_asleep or studio.auto_refresh.waiting_for(device_id) is not None:
        return False
    return rules.places.is_waiting(device_id) or rules.change(device_id) is not None
