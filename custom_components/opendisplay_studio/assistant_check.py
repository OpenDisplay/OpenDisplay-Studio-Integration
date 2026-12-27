"""
Draws what an assistant proposes, to tell it how the elements fit.

The picture is drawn as each preview is, but with `Access.NOTHING`: with the values that
are written in the dashboard and examples as data. So what is told here cannot depend on
a value of the home. The picture itself is thrown away.
"""

from __future__ import annotations

import asyncio
from typing import TYPE_CHECKING, Any, Final

from .assistant_hiding import without_secrets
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


async def async_told_of_check(
    hass: HomeAssistant, dashboard: Dashboard, warnings: Warnings
) -> dict[str, Any]:
    """
    Return the warnings with those of the check, the positions and what was left out.

    Without a picture there are only the warnings, with one more that says so.
    """
    try:
        # One for all assistants, so that they leave a render place for the displays.
        async with asyncio.timeout(CHECK_SECONDS), hass.data[DOMAIN].proposal_check:
            drawn = await async_render_dashboard(
                hass, dashboard, for_device=False, access=Access.NOTHING
            )
    except TimeoutError:
        return {"warnings": [*warnings, UNFINISHED]}
    except DashboardCheckError as err:
        failed = {"code": "check_failed", "elements": [], "message": str(err)}
        return {"warnings": [*warnings, failed]}
    return _told(drawn.compiled, warnings)


def _told(compiled: CompiledDashboard, warnings: Warnings) -> dict[str, Any]:
    return {
        "warnings": [*warnings, *map(_told_warning, compiled.warnings)],
        "positions": compiled.item_bounds,
        "not_checked": _left_out(compiled.unchecked),
    }


def _told_warning(warning: RenderWarning) -> dict[str, Any]:
    """Return a warning with the id of its element, because a name can be private."""
    told = without_secrets(warning.as_dict())
    told.pop("itemName", None)
    item_id = told.pop("itemId", None)
    return {"elements": [] if item_id is None else [item_id], **told}


def _left_out(unchecked: Unchecked) -> dict[str, list[str]]:
    """Return by element which fields have a template, and whether a picture is gray."""
    left_out: dict[str, dict[str, None]] = {}
    for one in unchecked.fields:
        left_out.setdefault(one.item_id, {})[one.field] = None
    for picture in unchecked.pictures:
        left_out.setdefault(picture.item_id, {})[PICTURE] = None
    return {item_id: list(fields) for item_id, fields in left_out.items()}
