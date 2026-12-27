"""
Convert stored widgets in threads, before the event loop checks them.

A check runs in the event loop, where a migration that hangs would stop Home Assistant.
So whoever checks something there asks for its conversions first.
"""

from __future__ import annotations

import asyncio
import threading
from collections import defaultdict
from copy import copy
from typing import TYPE_CHECKING, Any, Final

from .validation import DashboardValidationError, check_nesting, string
from .widgets.manifest import MAX_VERSION_LENGTH
from .widgets.migrations import (
    Conversions,
    MigrationFailedError,
    conversion_key,
    migrations_since,
    note_hanging,
    stored_config,
)

if TYPE_CHECKING:
    from collections.abc import Iterator

    from homeassistant.core import HomeAssistant

    from .widgets import WidgetRegistry
    from .widgets.migrations import ConversionKey, WidgetConfig

    type Work = dict[ConversionKey, WidgetConfig]

# What all conversions of one package get. Then only its own widgets fail.
CONVERSION_LIMIT_SECONDS: Final = 30


async def async_with_conversions(
    hass: HomeAssistant, registry: WidgetRegistry, value: object
) -> WidgetRegistry:
    """
    Return the catalog with all conversions that a check of `value` needs.

    `value` can be anything with widgets somewhere in it, such as the message of a
    command. The answer is `registry` itself when it needs none or has them already.
    """
    work = _missing_conversions(registry, value)
    if not work:
        return registry
    found = await asyncio.gather(
        *(_async_convert(hass, registry, name, work[name]) for name in work)
    )
    prepared = copy(registry)
    prepared.conversions = dict(registry.conversions)
    for conversions in found:
        prepared.conversions |= conversions
    return prepared


def _missing_conversions(registry: WidgetRegistry, value: object) -> dict[str, Work]:
    """Return what has to be converted, by the widget."""
    work: dict[str, Work] = defaultdict(dict)
    migrating = {
        name for name in registry.widget_types if registry.package(name).migrations
    }
    if not migrating:
        return work
    for widget in _objects_in(value):
        name = widget.get("type")
        if not isinstance(name, str) or name.strip() not in migrating:
            continue
        name = name.strip()
        try:
            check_nesting(widget)
            stored = string(widget.get("version"), "version", MAX_VERSION_LENGTH)
        except DashboardValidationError:
            # The check refuses it too, or takes it for one of the installed version.
            continue
        config = stored_config(widget)
        key = conversion_key(name, stored, config)
        if (
            key not in registry.conversions
            and migrations_since(registry.package(name).migrations, stored)
            and all(isinstance(part, dict) for part in config.values())
        ):
            work[name][key] = config
    return work


def _objects_in(value: object) -> Iterator[dict[str, Any]]:
    """Yield every object at any depth, however deep that is."""
    left = [value]
    while left:
        found = left.pop()
        if isinstance(found, dict):
            yield found
            left.extend(found.values())
        elif isinstance(found, (list, tuple)):
            left.extend(found)


async def _async_convert(
    hass: HomeAssistant, registry: WidgetRegistry, name: str, work: Work
) -> Conversions:
    """Convert in one thread what one package has to, each with a result or an error."""
    done: Conversions = {}
    began, ended = threading.Event(), threading.Event()

    def run() -> None:
        began.set()
        try:
            for key, config in work.items():
                try:
                    done[key] = registry.converted(name, key[1], config)
                except MigrationFailedError as err:
                    done[key] = err
        finally:
            ended.set()

    thread = hass.async_add_executor_job(run)
    await asyncio.wait({thread}, timeout=CONVERSION_LIMIT_SECONDS)
    if not thread.done():
        # This does not stop a thread, but nobody waits for it any more.
        thread.cancel()
        if began.is_set():
            note_hanging(registry.package(name).code, ended)
    message = (
        f"a migration did not finish within {CONVERSION_LIMIT_SECONDS} seconds. Repair "
        "or remove the package, then reload the widgets"
    )
    return dict.fromkeys(work, MigrationFailedError(message)) | done
