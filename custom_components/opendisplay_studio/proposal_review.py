"""
What a proposal of an assistant would do to a dashboard, for the user to review.

The operations are applied to the newest work of the user, so what is shown as before is
never an older value than the user knows. Nothing is saved here.
"""

from __future__ import annotations

from contextlib import suppress
from typing import TYPE_CHECKING, Any

from .assistant_changes import OPERATIONS, applicable_changes
from .dashboard_files import (
    DESIGN_KEYS,
    FILE_FORMAT,
    FILE_VERSION,
    DashboardFileError,
    export_file,
)
from .dashboard_import import prepare_new
from .dashboards import validate_dashboard
from .items import every_item
from .validation import DashboardValidationError, fail

if TYPE_CHECKING:
    from .assistant_proposals import Change, Draft
    from .dashboards import Dashboard
    from .display_change import Installation

    type Element = dict[str, Any]


def dashboard_with(
    design: Element, base: Dashboard, installation: Installation
) -> Dashboard:
    """Return a dashboard with another design, checked as the Code view does it."""
    file = {"format": FILE_FORMAT, "version": FILE_VERSION, "dashboard": design}
    prepared = prepare_new(file, installation, open_mode=design["mode"])
    had = {
        one["widget"]["type"] for one in every_item(base["items"]) if "widget" in one
    }
    missing = [one for one in prepared["report"]["missingWidgets"] if one not in had]
    if missing:
        fail(f"There is no Inklet of the type {missing[0]}. Use list_elements")
    design = prepared["design"]
    display = {**design["display"], "deviceId": base["display"]["deviceId"]}
    # The status, the id and the dates.
    others = {key: value for key, value in base.items() if key not in DESIGN_KEYS}
    return validate_dashboard(
        {**others, **design, "display": display},
        installation.widgets,
        installation.primitives,
    )


def review(
    draft: Draft, newest: Dashboard | None, installation: Installation
) -> dict[str, Any]:
    """
    Return the dashboard before and after a proposal.

    Without the dashboard, or if both do not fit together, it cannot be applied. Then
    this is about the dashboard as the assistant read it.
    """
    if draft.change is None:
        return _described(None, draft.content, can_apply=True)
    if newest is not None:
        before = validate_dashboard(
            newest, installation.widgets, installation.primitives
        )
        with suppress(DashboardFileError, DashboardValidationError):
            return _applied(draft, draft.change, before, installation)
    return _described(draft.change.base, draft.content, can_apply=False)


def _applied(
    draft: Draft, change: Change, before: Dashboard, installation: Installation
) -> dict[str, Any]:
    design = export_file(before)["dashboard"]
    design, failed = applicable_changes(design, change.operations)
    after = dashboard_with(design, before, installation)
    names = {
        item["id"]: item["name"]
        for one in (change.base, draft.content)
        for item in every_item(one["items"])
    }
    return {
        **_described(before, after, can_apply=True),
        "failed": [_named(operation, names) for operation in failed],
    }


def _described(
    before: Dashboard | None, after: Dashboard, *, can_apply: bool
) -> dict[str, Any]:
    return {
        "canApply": can_apply,
        "before": before,
        "dashboard": after,
        "failed": [],
    }


def _named(operation: Element, names: dict[Any, str]) -> Element:
    """Return an operation that is not possible any more, with its element."""
    [kind] = OPERATIONS & operation.keys()
    about = operation[kind]
    item_id = about.get("id") if isinstance(about, dict) else about
    return {"operation": kind, "name": names.get(item_id, item_id)}
