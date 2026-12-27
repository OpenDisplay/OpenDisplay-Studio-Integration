"""
What a proposal of an assistant would do to a dashboard, for the user to review.

The operations are applied to the newest work of the user, so what is shown as before is
never an older value than the user knows. Nothing is saved here.
"""

from __future__ import annotations

from contextlib import suppress
from difflib import SequenceMatcher
from typing import TYPE_CHECKING, Any, Final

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
from .validation import DashboardValidationError, fail, without_picture_data

if TYPE_CHECKING:
    from collections.abc import Collection, Iterator

    from .assistant_proposals import Change, Draft
    from .dashboards import Dashboard
    from .display_change import Installation

    type Element = dict[str, Any]
    # The names of the settings that lead to a value, and it before and after.
    # The id and the name of a container.
    type Container = tuple[str | None, str | None]
    type Difference = tuple[list[str], Any, Any]

_MISSING: Final = object()
_DISPLAY: Final = (None, None)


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
    Return the dashboard before and after a proposal, and what is different.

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
    original, proposed = (
        {item["id"]: item["name"] for item in every_item(one["items"])}
        for one in (change.base, draft.content)
    )
    return {
        **_described(before, after, can_apply=True),
        "failed": [_named(operation, original, proposed) for operation in failed],
    }


def _described(
    before: Dashboard | None, after: Dashboard, *, can_apply: bool
) -> dict[str, Any]:
    return {
        "canApply": can_apply,
        "before": before,
        "dashboard": after,
        "changes": [] if before is None else design_changes(before, after),
        "failed": [],
    }


def _named(
    operation: Element, original: dict[Any, str], proposed: dict[Any, str]
) -> Element:
    """Return an operation that is not possible any more, with its element."""
    [kind] = OPERATIONS & operation.keys()
    about = operation[kind]
    item_id = about.get("id") if isinstance(about, dict) else about
    names = proposed if kind == "add" else {**proposed, **original}
    return {"operation": kind, "name": names.get(item_id, item_id)}


def design_changes(before: Dashboard, after: Dashboard) -> list[Element]:
    """Return each difference between two versions of a dashboard."""
    old, new = (export_file(one)["dashboard"] for one in (before, after))
    # There the region decides the frame, and the order means nothing.
    is_basic = new["mode"] == "basic"
    left_out = {"id", "children", *(["frame"] if is_basic else [])}
    old_items, new_items = (
        {item["id"]: item for item in every_item(one["items"])} for one in (old, new)
    )
    old_parents, parents = _parents(old["items"]), _parents(new["items"])
    kept = _in_place(old["items"], new["items"], old_items)
    lines = [_changed({}, one) for one in _differences(old, new, {"items"})]
    for item_id, item in new_items.items():
        about = {"id": item_id, "name": item["name"]}
        if item_id not in old_items:
            lines.append({"code": "added", **about})
            continue
        about["name"] = old_items[item_id]["name"]
        (old_id, old_name), (new_id, new_name) = old_parents[item_id], parents[item_id]
        if old_id != new_id:
            places = {"before": old_name, "after": new_name}
            lines.append({"code": "moved", **about, **places})
        elif item_id not in kept and not is_basic:
            lines.append({"code": "reordered", **about})
        differences = _differences(old_items[item_id], item, left_out)
        lines += [_changed(about, one) for one in differences]
    return lines + [
        {"code": "removed", "id": item_id, "name": item["name"]}
        for item_id, item in old_items.items()
        if item_id not in new_items
    ]


def _parents(
    items: list[Element], parent: Container = _DISPLAY
) -> dict[str, Container]:
    """Return the container of each element."""
    found: dict[str, Container] = {}
    for item in items:
        found[item["id"]] = parent
        found |= _parents(item.get("children", []), (item["id"], item["name"]))
    return found


def _in_place(
    old: list[Element], new: list[Element], old_items: dict[str, Element]
) -> set[str]:
    """Return the elements that are in the same container and order as before."""
    old_ids, new_ids = ([item["id"] for item in one] for one in (old, new))
    matcher = SequenceMatcher(None, old_ids, new_ids, autojunk=False)
    kept = {
        item_id
        for start, _, size in matcher.get_matching_blocks()
        for item_id in old_ids[start : start + size]
    }
    for item in new:
        children = old_items.get(item["id"], {}).get("children", [])
        kept |= _in_place(children, item.get("children", []), old_items)
    return kept


def _changed(about: Element, difference: Difference) -> Element:
    """Return the line for a setting. A value that was or is not there is left out."""
    path, *values = difference
    return {
        "code": "changed",
        **about,
        "field": path,
        **{
            key: without_picture_data(value) if isinstance(value, str) else value
            for key, value in zip(("before", "after"), values, strict=True)
            if value is not _MISSING
        },
    }


def _differences(
    old: Element, new: Element, left_out: Collection[str] = ()
) -> Iterator[Difference]:
    """Yield the settings that are not the same, at any depth. A list is one value."""
    for key in {**old, **new}:
        before, after = old.get(key, _MISSING), new.get(key, _MISSING)
        if key in left_out or before == after:
            continue
        # A group of settings that is new or gone has a line for each of them.
        old_group = {} if before is _MISSING else before
        new_group = {} if after is _MISSING else after
        both = isinstance(old_group, dict) and isinstance(new_group, dict)
        if both and (old_group or new_group):
            for path, one, other in _differences(old_group, new_group):
                yield [key, *path], one, other
        else:
            yield [key], before, after
