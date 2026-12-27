"""
Convert stored widgets in threads, before the event loop checks them.

A check runs in the event loop, where a migration that hangs would stop Home Assistant.
So whatever has widgets in it comes through here before it is checked.
"""

from __future__ import annotations

import asyncio
from collections import defaultdict
from contextlib import asynccontextmanager, nullcontext, suppress
from copy import copy
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, Final, Protocol

from homeassistant.util.hass_dict import HassKey

from .const import DOMAIN
from .dashboard_usage import every_value
from .items import stored_form
from .validation import DashboardValidationError
from .widgets.migrations import (
    Conversions,
    MigrationFailedError,
    MigrationHangsError,
    migrated,
    migrations_since,
)

if TYPE_CHECKING:
    from collections.abc import AsyncIterator, Callable

    from homeassistant.core import HomeAssistant

    from . import OpenDisplayStudioData
    from .widgets import WidgetPackage, WidgetRegistry
    from .widgets.migrations import ConversionKey, WidgetConfig

    type Work = dict[ConversionKey, WidgetConfig]

    class _Holder(Protocol):
        """Whoever has a catalog that a reload replaces."""

        widgets: WidgetRegistry


# What all conversions of one package get. Then only its own widgets fail.
CONVERSION_LIMIT_SECONDS: Final = 30


@dataclass(slots=True)
class _Run:
    """What converts for one package, in the only thread that its code has."""

    # The time of the event loop at which nobody waits for it any more.
    deadline: float
    thread: asyncio.Future[None]
    done: Conversions


# The last run of each package, by its code. They outlive a reload, as threads do.
_RUNS: HassKey[dict[str, _Run]] = HassKey(f"{DOMAIN}.conversions")


@asynccontextmanager
async def async_catalog_for(
    hass: HomeAssistant,
    holder: _Holder,
    value: object,
    lock: asyncio.Lock | None = None,
) -> AsyncIterator[WidgetRegistry]:
    """
    Give the catalog that `holder` has now, with what a check of `value` needs.

    `value` can be anything with widgets somewhere in it. The `lock` of a store is taken
    only after the conversions, so that nobody else waits for them. A reload needs it to
    replace the catalog, which therefore stays the same as long as it is held.
    """
    while True:
        registry = holder.widgets
        prepared = await async_with_conversions(hass, registry, value)
        async with lock or nullcontext():
            if holder.widgets is registry:
                yield prepared
                return


async def async_checked[Result](
    hass: HomeAssistant, value: object, check: Callable[[WidgetRegistry], Result]
) -> tuple[Result, WidgetRegistry]:
    """Return what `check` makes of `value`, and the catalog that it got for this."""
    async with async_catalog_for(hass, hass.data[DOMAIN], value) as registry:
        return check(registry), registry


def everything_stored(data: OpenDisplayStudioData) -> list[Any]:
    """Return every dashboard and template as it is stored, to be read only."""
    return [*data.dashboards.stored(), *data.group_templates.all_stored()]


async def async_on_trial(
    hass: HomeAssistant, registry: WidgetRegistry, widget_id: str
) -> WidgetRegistry:
    """
    Return a catalog that is not used yet, with the conversions of all that is stored.

    Raises `MigrationHangsError` if it is `widget_id` that hangs. What hangs in another
    Inklet is not the fault of this one.
    """
    data: OpenDisplayStudioData = hass.data[DOMAIN]
    # Again, as long as somebody saves something else meanwhile.
    while missing_conversions(registry, everything_stored(data)):
        stored = everything_stored(data)
        registry = await async_with_conversions(hass, registry, stored)
    for (widget_type, _, _), found in registry.conversions.items():
        if widget_type == widget_id and isinstance(found, MigrationHangsError):
            raise found
    return registry


async def async_compared[Answer](
    hass: HomeAssistant,
    registry: WidgetRegistry,
    widget_id: str,
    compare: Callable[[WidgetRegistry], Answer],
) -> tuple[WidgetRegistry, Answer]:
    """Return the catalog of a trial, and what `compare` finds with it in a thread."""
    while True:
        registry = await async_on_trial(hass, registry, widget_id)
        answer = await hass.async_add_executor_job(compare, registry)
        # What was saved after the conversions would count as broken.
        if not missing_conversions(registry, everything_stored(hass.data[DOMAIN])):
            return registry, answer


async def async_with_conversions(
    hass: HomeAssistant, registry: WidgetRegistry, value: object
) -> WidgetRegistry:
    """Return the catalog with what a check of `value` needs, or itself if it has it."""
    work = missing_conversions(registry, value)
    if not work:
        return registry
    found = await asyncio.gather(
        *(_async_convert(hass, registry.package(name), work[name]) for name in work)
    )
    prepared = copy(registry)
    prepared.conversions = dict(registry.conversions)
    for conversions in found:
        prepared.conversions |= conversions
    return prepared


def missing_conversions(registry: WidgetRegistry, value: object) -> dict[str, Work]:
    """Return what has to be converted before a check of `value`, by the widget."""
    work: dict[str, Work] = defaultdict(dict)
    migrating = {
        name for name in registry.widget_types if registry.package(name).migrations
    }
    for widget in every_value(value) if migrating else ():
        name = widget.get("type") if isinstance(widget, dict) else None
        name = name.strip() if isinstance(name, str) else None
        if not isinstance(widget, dict) or name not in migrating:
            continue
        try:
            key, config, migrations = stored_form(widget, registry.package(name))
        except DashboardValidationError:
            # The check refuses it too.
            continue
        if migrations and key not in registry.conversions:
            work[name][key] = config
    return work


async def _async_convert(
    hass: HomeAssistant, package: WidgetPackage, work: Work
) -> Conversions:
    """Return a result or an error for each conversion that one package has to do."""
    runs = hass.data.setdefault(_RUNS, {})
    done: Conversions = {}
    while missing := {key: work[key] for key in work if key not in done}:
        run = runs.get(package.code)
        if run is None or run.thread.done():
            run = runs[package.code] = _begin(hass, package, missing)
        with suppress(TimeoutError):
            async with asyncio.timeout(run.deadline - hass.loop.time()):
                # This does not cancel the thread, whose end has to be known.
                await asyncio.wait({run.thread})
        done |= {key: run.done[key] for key in missing if key in run.done}
        if not run.thread.done():
            message = (
                f"a migration did not finish within {CONVERSION_LIMIT_SECONDS} seconds."
                " Repair or remove the package, then reload the widgets"
            )
            return dict.fromkeys(missing, MigrationHangsError(message)) | done
    return done


def _begin(hass: HomeAssistant, package: WidgetPackage, work: Work) -> _Run:
    done: Conversions = {}

    def convert() -> None:
        for key, config in work.items():
            migrations = migrations_since(package.migrations, key[1])
            try:
                done[key] = migrated(migrations, config)
            except MigrationFailedError as err:
                done[key] = err
            # Without a result it would be tried again and again.
            except BaseException:  # noqa: BLE001 - even the text of an error can fail
                message = "a migration failed with an error that nobody can read"
                done[key] = MigrationFailedError(message)

    # Home Assistant does not wait at its end for what it did not begin itself.
    thread = hass.loop.run_in_executor(None, convert)
    return _Run(hass.loop.time() + CONVERSION_LIMIT_SECONDS, thread, done)
