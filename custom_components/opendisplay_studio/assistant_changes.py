"""
The operations with which an AI assistant changes a dashboard.

Each names only what it changes, so an assistant cannot lose what it forgets or cannot
see. They are applied to a copy, one after the other and all or none. Only what an
operation itself can get wrong is found here: the result has to be validated.
"""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass, field
from typing import Any, Final, cast

from .assistant_hiding import shown_id
from .items import CONTAINER_KIND, MAX_ID_LENGTH, every_item, path_to
from .validation import DashboardValidationError, fail

type Element = dict[str, Any]

MAX_OPERATIONS: Final = 100
# What each operation can have besides its own name. `set` also has the fields.
_BESIDE: Final = {
    "set": {"clear", "into", "after"},
    "add": {"into", "after"},
    "remove": set[str](),
    "dashboard": {"clear"},
}
# Only another operation changes them, or nothing does.
_FIXED: Final = frozenset({"id", "kind", "children"})
_OF_DASHBOARD: Final = frozenset({"name", "language", "timeFormat", "layout"})


@dataclass
class Changes:
    """A design that operations change, and which elements they were about."""

    design: Element
    # The last operation that added, set or moved an element, by its id. One that is
    # removed later can still be here.
    numbers: dict[str, int] = field(default_factory=dict)

    @property
    def affected(self) -> set[str]:
        """The ids of these elements and of all that is in them."""
        changed = [one for one in self._every() if one["id"] in self.numbers]
        return {one["id"] for one in every_item(changed)}

    @property
    def _is_basic(self) -> bool:
        return bool(self.design["mode"] == "basic")

    def named_for_errors(self) -> Element:
        """Return a copy in which each name says what the assistant knows it by."""
        design = deepcopy(self.design)
        for item in every_item(design["items"]):
            # A longer one could not be a name.
            shown = shown_id(item["id"])[:MAX_ID_LENGTH]
            number = self.numbers.get(item["id"])
            item["name"] = f"Operation {number} ({shown})" if number else shown
        return design

    def _every(self) -> list[Element]:
        return list(every_item(self.design["items"]))

    def apply(self, operation: object, number: int) -> None:
        """Apply one operation."""
        kinds = _BESIDE.keys() & operation if isinstance(operation, dict) else ()
        if not isinstance(operation, dict) or len(kinds) != 1:
            fail(f"it has to have one of {', '.join(_BESIDE)}")
        [kind] = kinds
        about = operation[kind]
        others = {key: value for key, value in operation.items() if key != kind}
        fields = {key: others[key] for key in others.keys() - _BESIDE[kind]}
        if fields and kind != "set":
            fail(f"{min(fields)} does not belong to {kind}")
        if kind == "dashboard":
            self._change_dashboard(about, others.get("clear", []), number)
        elif kind == "remove":
            self._remove(about)
        elif kind == "add":
            self._add(about, others, number)
        else:
            self._set(about, fields, others)
            self.numbers[about] = number

    def _path(self, item_id: object) -> list[Element]:
        """Return the containers around an element, the outermost first, and itself."""
        path = path_to(self.design["items"], item_id)
        if not path:
            fail(f"there is no element with the id {item_id}")
        return path

    def _beside(self, path: list[Element]) -> list[Element]:
        """Return the list that the last element of a path is in."""
        siblings = path[-2]["children"] if len(path) > 1 else self.design["items"]
        return cast("list[Element]", siblings)

    def _change_dashboard(self, fields: object, clear: object, number: int) -> None:
        if not isinstance(fields, dict):
            fail("dashboard must be an object")
        fields = dict(fields)
        if "background" in fields:
            self.design["display"]["background"] = fields.pop("background")
        if wrong := fields.keys() - _OF_DASHBOARD:
            fail(f"{min(wrong)} of the dashboard cannot be changed")
        _clear(self.design, clear, only=_OF_DASHBOARD)
        _merge(self.design, fields)
        if "layout" in fields:
            # Its regions place all elements.
            self.numbers.update((one["id"], number) for one in self._every())

    def _remove(self, item_id: object) -> None:
        path = self._path(item_id)
        if path[-1].get("children"):
            fail("this container is not empty. Move or remove its elements first")
        self._beside(path).remove(path[-1])

    def _add(self, item: Any, place: Element, number: int) -> None:
        used = {one["id"] for one in self._every()}
        for item_id in _new_ids(item):
            if item_id in used:
                fail(f"another element has the id {item_id}")
            used.add(item_id)
            self.numbers[item_id] = number
        self.design["items"].append(item)
        self._place(item, self.design["items"], place)

    def _set(self, item_id: object, fields: Element, place: Element) -> None:
        path = self._path(item_id)
        if fixed := fields.keys() & _FIXED:
            fail(f"{min(fixed)} of an element cannot be set")
        if self._is_basic and "frame" in fields:
            fail("in a basic dashboard the region decides the frame")
        _clear(path[-1], place.get("clear", []))
        _merge(path[-1], fields)
        if place.keys() & {"into", "after"}:
            self._place(path[-1], self._beside(path), place)

    def _place(self, item: Element, siblings: list[Element], place: Element) -> None:
        """Move an element from its siblings to where an operation wants it."""
        into, after = place.get("into"), place.get("after")
        if self._is_basic:
            if "after" in place:
                fail("a basic dashboard has no order. Leave out after")
            if "into" in place:
                item["region"] = into
            return
        around: list[Element] = []
        target = self.design["items"] if "into" in place else siblings
        if into is not None:
            around = self._path(into)
            if around[-1]["kind"] != CONTAINER_KIND:
                fail(f"{into} is not a container")
            target = around[-1].setdefault("children", [])
        elif after is not None and "into" not in place:
            around = self._path(after)
            target = self._beside(around)
        if any(one is item for one in around):
            fail("an element cannot be in or after itself")
        siblings.remove(item)
        ids = [one["id"] for one in target]
        if after is not None and after not in ids:
            fail(f"{after} is not where the element goes")
        # Without `after` it is on top of the others. None puts it below them.
        last = len(target) if "after" not in place else 0
        target.insert(last if after is None else ids.index(after) + 1, item)


def changed_design(design: Element, operations: object) -> Changes:
    """Return a copy of a valid design with all operations, or raise what is wrong."""
    if not isinstance(operations, list) or not 0 < len(operations) <= MAX_OPERATIONS:
        fail(f"changes must be a list of 1 to {MAX_OPERATIONS} operations")
    changes = Changes(deepcopy(design))
    for number, operation in enumerate(operations, 1):
        try:
            changes.apply(deepcopy(operation), number)
        except DashboardValidationError as err:
            message = f"Operation {number}: {err}"
            raise DashboardValidationError(message) from None
    return changes


def _new_ids(item: object) -> list[str]:
    """Return the ids in a new element, each of which an operation can name."""
    if not isinstance(item, dict) or not isinstance(item.get("id"), str):
        fail("each new element has to be an object with an id")
    children = item.get("children", [])
    if not isinstance(children, list):
        fail("children must be a list")
    return [item["id"], *(one for child in children for one in _new_ids(child))]


def _merge(old: Element, new: Element) -> None:
    """Set fields at any depth. A list is replaced as a whole."""
    for key, value in new.items():
        if isinstance(value, dict) and isinstance(old.get(key), dict):
            _merge(old[key], value)
        else:
            old[key] = value


def _clear(target: Element, names: object, only: frozenset[str] | None = None) -> None:
    """Remove fields. A dot leads into an object, as in `expressions.value`."""
    if not isinstance(names, list):
        fail("clear must be a list")
    for name in names:
        *outer, last = str(name).split(".")
        first = [*outer, last][0]
        if first in _FIXED or (only is not None and first not in only):
            fail(f"{name} cannot be cleared")
        place: Any = target
        for key in outer:
            place = place.get(key) if isinstance(place, dict) else None
        if not isinstance(place, dict) or last not in place:
            fail(f"there is no {name} to clear")
        del place[last]
