"""
Draws what an assistant proposes, to tell it how the elements fit.

The picture is drawn as each preview is, but with `Access.NOTHING`: with the values that
are written in the dashboard and examples as data. So what is told here cannot depend on
a value of the home. The picture itself is thrown away.
"""

from __future__ import annotations

import asyncio
from copy import deepcopy
from typing import TYPE_CHECKING, Any, Final

from homeassistant.helpers.json import json_bytes

from .assistant_hiding import shown_id, with_hidden_texts, without_secrets
from .assistant_tools import MAX_ANSWER
from .const import DOMAIN
from .delivery import DashboardCheckError, async_render_dashboard
from .outside_access import Access

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .compiler import CompiledDashboard
    from .dashboards import Dashboard
    from .outside_access import Unchecked
    from .render_warnings import RenderWarning

    type Warnings = list[dict[str, Any]]

# With the time that a check waits for others. A client can stop waiting after a minute.
CHECK_SECONDS: Final = 40
PICTURE: Final = "picture"
UNFINISHED: Final = {
    "code": "check_unfinished",
    "elements": [],
    "message": "Drawing this took too long, so nobody knows how it fits.",
}
SHORTENED: Final = {
    "code": "check_shortened",
    "elements": [],
    "message": "Much does not fit, so a part of the check is left out here.",
}


async def async_told_of_check(
    hass: HomeAssistant,
    dashboard: Dashboard,
    warnings: Warnings,
    affected: set[str] | None = None,
) -> dict[str, Any]:
    """
    Return the warnings with those of the check, the positions and what was left out.

    With `affected`, only of these elements. Without a picture there are only the
    warnings, with one more that says so.
    """
    try:
        # One for all assistants, so that they leave a render place for the displays.
        async with asyncio.timeout(CHECK_SECONDS), hass.data[DOMAIN].proposal_check:
            drawn = await async_render_dashboard(
                # An Inklet can change what it gets, but not what the user reviews.
                hass,
                deepcopy(dashboard),
                for_device=False,
                access=Access.NOTHING,
            )
    except TimeoutError:
        return {"warnings": [*warnings, UNFINISHED]}
    except DashboardCheckError as err:
        failed = {"code": "check_failed", "elements": [], "message": str(err)}
        return {"warnings": [*warnings, failed]}
    told = _told(drawn.compiled)
    if affected is not None:
        unmeasured = await hass.async_add_executor_job(
            with_hidden_texts, deepcopy(dashboard), hass.data[DOMAIN].widgets
        )
        _of_affected(told, affected, unmeasured)
    return {**told, "warnings": [*warnings, *told["warnings"]]}


def shortened(
    answer: dict[str, Any], told: dict[str, Any], own_warnings: Warnings
) -> dict[str, Any]:
    """Add as much of the check as an answer can have, at least the own warnings."""
    for part in (
        told,
        {"warnings": [*told["warnings"], SHORTENED]},
        {"warnings": [*own_warnings, SHORTENED]},
    ):
        if len(json_bytes({**answer, **part})) <= MAX_ANSWER:
            return {**answer, **part}
    return {**answer, "warnings": own_warnings}


def _told(compiled: CompiledDashboard) -> dict[str, Any]:
    return {
        "warnings": [*map(_told_warning, compiled.warnings)],
        "positions": compiled.item_bounds,
        "not_checked": _left_out(compiled.unchecked),
    }


def _of_affected(
    told: dict[str, Any], affected: set[str], unmeasured: set[str]
) -> None:
    """
    Leave only what is about these elements, without an id that is hidden.

    A size could tell a hidden text, so there is none of an element in `unmeasured`.
    """
    seen = {item_id for item_id in affected if shown_id(item_id) == item_id}
    told["positions"] = _only(told["positions"], seen - unmeasured)
    told["not_checked"] = _only(told["not_checked"], seen)
    told["warnings"] = [
        {
            key: value
            for key, value in {**one, "elements": [*map(shown_id, elements)]}.items()
            if unmeasured.isdisjoint(elements) or not isinstance(value, int | float)
        }
        for one in told["warnings"]
        if affected.issuperset(elements := one["elements"])
    ]


def _only(values: dict[str, Any], keys: set[str]) -> dict[str, Any]:
    return {key: value for key, value in values.items() if key in keys}


def _told_warning(warning: RenderWarning) -> dict[str, Any]:
    """Return a warning with the id of its element, because a name can be private."""
    told = warning.as_dict()
    told.pop("itemName", None)
    item_id = told.pop("itemId", None)
    elements = [] if item_id is None else [item_id]
    return {"elements": elements, **without_secrets(told)}


def _left_out(unchecked: Unchecked) -> dict[str, list[str]]:
    """Return by element which fields have a template, and whether a picture is gray."""
    left_out: dict[str, dict[str, None]] = {}
    for one in unchecked.fields:
        left_out.setdefault(one.item_id, {})[one.field] = None
    for picture in unchecked.pictures:
        left_out.setdefault(picture.item_id, {})[PICTURE] = None
    return {item_id: list(fields) for item_id, fields in left_out.items()}
