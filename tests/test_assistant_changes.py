"""How the operations of an AI assistant change a dashboard."""

from __future__ import annotations

from copy import deepcopy
from typing import Any

import pytest

from custom_components.opendisplay_studio.assistant_changes import (
    Changes,
    changed_design,
)
from custom_components.opendisplay_studio.dashboard_files import export_file
from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.validation import DashboardValidationError
from custom_components.opendisplay_studio.widgets import DEFAULT_REGISTRY

from .test_basic_layout import basic, in_region, two_by_two
from .test_items import container, dashboard, text

type Element = dict[str, Any]

TYPES = DEFAULT_REGISTRY.widget_types


def design(value: Element) -> Element:
    exported: Element = export_file(validate_dashboard(value, DEFAULT_REGISTRY))
    result: Element = exported["dashboard"]
    return result


@pytest.fixture(name="base")
def base_fixture() -> Element:
    """Return the design `a, box[b, inner[c]], d`, from the back to the front."""
    inner = container("inner", [text("c")])
    return design(
        dashboard([text("a"), container("box", [text("b"), inner]), text("d")])
    )


def tree(items: list[Element]) -> list[Any]:
    """Return the ids, with those in a container as a list after it."""
    result: list[Any] = []
    for item in items:
        result.append(item["id"])
        if item.get("children"):
            result.append(tree(item["children"]))
    return result


def changed(base: Element, *operations: object) -> Changes:
    """Apply operations, and see that the result is a valid dashboard."""
    before = deepcopy((base, operations))
    changes = changed_design(base, list(operations), TYPES)
    assert (base, operations) == before
    validate_dashboard({"schemaVersion": 1, **changes.design}, DEFAULT_REGISTRY)
    return changes


def refusal(base: Element, *operations: object) -> str:
    before = deepcopy(base)
    with pytest.raises(DashboardValidationError) as refused:
        changed_design(base, list(operations), TYPES)
    assert base == before
    return str(refused.value)


def test_set_changes_only_the_fields_that_it_names(base: Element) -> None:
    [first] = changed(
        base,
        {
            "set": "a",
            "primitive": {"x": 40},
            "expressions": {"value": "{{ 1 }}", "x": "{{ 2 }}"},
        },
        {"set": "a", "clear": ["expressions.x"], "locked": True},
    ).design["items"][:1]

    before = base["items"][0]
    assert first == {
        **before,
        "primitive": {**before["primitive"], "x": 40},
        "expressions": {"value": "{{ 1 }}"},
        "locked": True,
    }


@pytest.mark.parametrize(
    ("place", "expected"),
    [
        ({"after": None}, ["d", "a", "box", ["b", "inner", ["c"]]]),
        ({"after": "a"}, ["a", "d", "box", ["b", "inner", ["c"]]]),
        ({"after": "b"}, ["a", "box", ["b", "d", "inner", ["c"]]]),
        ({"into": "box"}, ["a", "box", ["b", "inner", ["c"], "d"]]),
        ({"into": "inner", "after": None}, ["a", "box", ["b", "inner", ["d", "c"]]]),
        ({"into": None}, ["a", "box", ["b", "inner", ["c"]], "d"]),
    ],
)
def test_set_and_add_put_an_element_where_they_say(
    base: Element, place: Element, expected: list[Any]
) -> None:
    [element] = [item for item in base["items"] if item["id"] == "d"]

    moved = changed(base, {"set": "d", **place})
    added = changed(base, {"remove": "d"}, {"add": element, **place})

    assert tree(moved.design["items"]) == expected
    assert tree(added.design["items"]) == expected


def test_a_child_can_move_to_the_display_and_its_empty_container_can_go(
    base: Element,
) -> None:
    changes = changed(base, {"set": "c", "into": None}, {"remove": "inner"})

    assert tree(changes.design["items"]) == ["a", "box", ["b"], "d", "c"]


def test_an_operation_can_use_what_an_earlier_one_added(base: Element) -> None:
    changes = changed(
        base,
        {"add": container(" new ", [text(" e ")])},
        {"set": "a", "into": "new"},
        {"set": "e", "primitive": {"value": "Later"}},
    )

    assert tree(changes.design["items"])[-2:] == ["new", ["e", "a"]]
    assert changes.affected == {"new", "a", "e"}


def test_the_affected_elements_include_all_that_is_in_a_changed_container(
    base: Element,
) -> None:
    assert changed(base, {"set": "box", "x": 0}).affected == {"box", "b", "inner", "c"}
    assert changed(base, {"set": "c", "locked": True}).affected == {"c"}
    assert changed(base, {"remove": "a"}).affected == set()


def test_the_dashboard_itself_can_change(base: Element) -> None:
    result = changed(base, {"dashboard": {"name": "New", "background": "black"}}).design

    assert result["name"] == "New"
    assert result["display"] == {**base["display"], "background": "black"}


@pytest.mark.parametrize(
    ("operation", "message"),
    [
        ("remove a", "it has to have one of"),
        ({"set": "a", "remove": "a"}, "it has to have one of"),
        ({"remove": "a", "into": "box"}, "into does not belong to remove"),
        ({"set": "x"}, "there is no element with the id x"),
        ({"set": ["a"]}, "there is no element"),
        ({"set": "a", "kind": "widget"}, "kind of an element cannot be set"),
        ({"set": "box", "grouped": True}, "the type and the version of an Inklet and"),
        ({"set": "box", "clear": ["grouped"]}, "the type and the version of an Inkl"),
        ({"set": "box", "clear": ["children"]}, "children cannot be cleared"),
        (
            {"set": "a", "clear": ["primitive.x.y"]},
            "there is no primitive.x.y to clear",
        ),
        ({"set": "a", "into": "d"}, "d is not a container"),
        ({"set": "box", "into": "inner"}, "an element cannot be in or after itself"),
        ({"set": "box", "after": "c"}, "an element cannot be in or after itself"),
        ({"set": "a", "into": "box", "after": "c"}, "c is not where the element goes"),
        ({"remove": "box"}, "this container is not empty"),
        ({"add": text("c")}, "another element has the id c"),
        ({"add": container("e", [text("e")])}, "another element has the id e"),
        ({"add": {"kind": "primitive"}}, "each new element has to be an object with"),
        ({"dashboard": {"status": "enabled"}}, "status of the dashboard cannot be"),
        ({"dashboard": {}, "clear": ["display"]}, "display cannot be cleared"),
    ],
)
def test_a_wrong_operation_is_named_by_its_number(
    base: Element, operation: object, message: str
) -> None:
    refused = refusal(base, {"set": "a", "locked": True}, operation)

    assert refused.startswith(f"Operation 2: {message}")


def test_an_element_without_a_kind_is_no_container(base: Element) -> None:
    refused = refusal(base, {"add": {"id": "x"}}, {"set": "a", "into": "x"})

    assert refused == "Operation 2: x is not a container"


@pytest.mark.parametrize("operations", [None, {}, [], [{"remove": "a"}] * 101])
def test_changes_are_a_list_of_limited_length(
    base: Element, operations: object
) -> None:
    with pytest.raises(DashboardValidationError, match="a list of 1 to 100"):
        changed_design(base, operations, TYPES)


def test_a_basic_dashboard_has_regions_instead_of_an_order() -> None:
    base = design(basic([in_region("a"), in_region("b")]))

    changes = changed(
        base,
        {"set": "w-a", "into": "b"},
        {"set": "w-b", "into": "a"},
        {"add": {**in_region("c"), "region": None}, "into": "c"},
        {"dashboard": {"layout": {"gap": 0}}},
    )

    regions = {item["id"]: item["region"] for item in changes.design["items"]}
    assert regions == {"w-a": "b", "w-b": "a", "w-c": "c"}
    assert changes.design["layout"] == {**base["layout"], "gap": 0}
    assert "no order" in refusal(base, {"set": "w-a", "after": None})
    assert "decides the frame" in refusal(base, {"set": "w-a", "frame": {"x": 1}})


def test_clearing_a_part_of_the_grid_touches_all_inklets() -> None:
    layout = two_by_two(columnSizes=[1, 3])
    base = design(basic([in_region("a")], layout))

    changes = changed(base, {"dashboard": {}, "clear": ["layout.columnSizes"]})

    assert changes.affected == {"w-a"}
