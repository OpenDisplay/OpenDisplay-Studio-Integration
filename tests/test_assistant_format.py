"""An assistant is told the same about the form of a dashboard as the validators say."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

import pytest
import yaml
from homeassistant.helpers.json import json_bytes

from custom_components.opendisplay_studio.assistant_format import (
    LIMITS,
    LONGEST,
    RULES,
)
from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.primitives import DEFAULT_PRIMITIVES
from custom_components.opendisplay_studio.validation import DashboardValidationError
from custom_components.opendisplay_studio.widgets import DEFAULT_REGISTRY

from . import test_assistant_hiding, test_assistants

if TYPE_CHECKING:
    from collections.abc import Callable

    from .test_assistants import Assistant

    type Design = dict[str, Any]

assistant = test_assistants.assistant
reader = test_assistant_hiding.reader


async def test_the_format_fits_an_answer_and_its_example_is_a_valid_dashboard(
    reader: Assistant,
) -> None:
    answer = await reader.ask("describe_elements", types=["format"])

    assert len(json_bytes(answer)) < 10_000
    design = yaml.safe_load(answer["format"]["example"])
    stored = validate_dashboard({"schemaVersion": 1, **design}, DEFAULT_REGISTRY)
    assert [item["kind"] for item in stored["items"]] == ["widget", "container"]
    # Nothing in the example is ignored, such as a key that nobody knows.
    for item, normal in zip(design["items"], stored["items"], strict=True):
        assert item.keys() <= normal.keys()


def element(kind: str, **more: Any) -> Design:
    corner = {"x": 0, "y": 0, "width": 9, "height": 9}
    body = {"widget": {"widget": {"type": "clock"}, "frame": corner}}
    return {"id": "one", "kind": kind, **body.get(kind, corner), **more}


def primitive(primitive_type: str, **fields: Any) -> Design:
    place = {"x": 0, "y": 0} if primitive_type in {"text", "icon_sequence"} else {}
    return element("primitive", primitive={"type": primitive_type, **place, **fields})


def nested(levels: int) -> list[Design]:
    children: list[Design] = []
    for level in range(levels):
        children = [element("container", id=str(level), children=children)]
    return children


def background(**values: int) -> Design:
    return {"items": [element("container", background={"fill": None, **values})]}


def basic(lines: int, gap: int = 0) -> Design:
    span = {"rowSpan": lines, "columnSpan": lines}
    regions = [{"id": "a", "row": 0, "column": 0, **span}]
    grid = {"columns": lines, "rows": lines, "gap": gap, "regions": regions}
    return {"mode": "basic", "layout": grid}


def display(**values: int) -> Design:
    return {"display": {"width": 4096, "height": 4096, "palette": "bw", **values}}


def card(entity_id: str) -> Design:
    widget = {"type": "sensor-card", "sources": {"entities": [{"id": entity_id}]}}
    return {"items": [element("widget", widget=widget)]}


def plot(entity_id: str) -> Design:
    ends = {"x_start": 0, "y_start": 0, "x_end": 90, "y_end": 90}
    return {"items": [primitive("plot", data=[{"entity": entity_id}], **ends)]}


def title(**options: str) -> Design:
    widget = {"type": "section-title", "options": options}
    return {"items": [element("widget", widget=widget)]}


def template(value: str) -> Design:
    return {"items": [element("container", expressions={"visible": value})]}


# What a dashboard needs to have exactly this much of something.
AMOUNTS: dict[str, Callable[[int], Design]] = {
    "display.width, display.height": lambda n: display(width=n, height=n),
    "display.padding": lambda n: display(padding=n),
    "number of elements": lambda n: {
        "items": [element("widget", id=str(one)) for one in range(n)]
    },
    "containers in each other": lambda n: {"items": nested(n)},
    "x in display widths, y in display heights": lambda n: {
        "items": [element("container", x=400 * n, y=300 * n)]
    },
    "layout.padding of a widget": lambda n: {
        "items": [element("widget", layout={"padding": n})]
    },
    "background.width": lambda n: background(width=n),
    "background.radius": lambda n: background(radius=n),
    "layout.columns, layout.rows": basic,
    "layout.gap": lambda n: basic(1, n),
    "number of points": lambda n: {
        "items": [primitive("polygon", points=[[one, 5] for one in range(n)])]
    },
    "number of icons": lambda n: {
        "items": [primitive("icon_sequence", icons=["mdi:home"] * n)]
    },
    "name of the dashboard": lambda n: {"name": "a" * n},
    "name of an element": lambda n: {"items": [element("widget", name="a" * n)]},
    "id of an element": lambda n: {"items": [element("widget", id="a" * n)]},
    "id in sources": lambda n: card(f"a.{'b' * (n - 2)}"),
    "field of the shape entity": lambda n: plot(f"a.{'b' * (n - 2)}"),
    "template": lambda n: template("{{ 1 }}".ljust(n)),
    "field of the shape text": lambda n: {"items": [primitive("text", value="a" * n)]},
    "option with the selector text": lambda n: title(text="a" * n),
    "any other option that is a text": lambda n: title(icon="a" * n),
}


def is_valid(changes: Design) -> bool:
    design = {"schemaVersion": 1, "name": "One", "items": [], **changes}
    design.setdefault("display", {"width": 400, "height": 300, "palette": "bw"})
    try:
        validate_dashboard(design, DEFAULT_REGISTRY)
    except DashboardValidationError:
        return False
    return True


@pytest.mark.parametrize("what", [*LIMITS, *LONGEST])
def test_each_limit_is_exactly_that_of_the_validator(what: str) -> None:
    make = AMOUNTS[what]
    lowest, highest = LIMITS[what] if what in LIMITS else (None, LONGEST[what])

    assert is_valid(make(highest))
    assert not is_valid(make(highest + 1))
    if lowest is not None:
        assert is_valid(make(lowest))
        # There is nothing below a list without entries.
        below = make(lowest - 1)
        assert below == make(lowest) or not is_valid(below)


def test_every_kind_of_element_has_the_same_places_and_sizes() -> None:
    def framed(**place: int) -> list[Design]:
        frame = {"x": 0, "y": 0, "width": 9, "height": 9, **place}
        ends = {"x_start": 0, "y_start": 0, "x_end": frame["x"], "y_end": 9}
        return [
            element("widget", frame=frame),
            element("container", **frame),
            primitive("line", **ends),
        ]

    _, farthest = LIMITS["x in display widths, y in display heights"]
    assert "at most 2 times that side" in RULES["size"]
    assert all(is_valid({"items": [one]}) for one in framed(x=400 * farthest))
    assert not any(is_valid({"items": [one]}) for one in framed(x=400 * farthest + 1))
    [widget, container, _] = framed(width=800)
    assert all(is_valid({"items": [one]}) for one in (widget, container))
    [widget, container, _] = framed(width=801)
    assert not any(is_valid({"items": [one]}) for one in (widget, container))


def test_in_a_container_with_rules_a_child_has_what_the_format_says() -> None:
    """The sentences on the children are written by hand."""

    def is_child(primitive_type: str = "text", **more: Any) -> bool:
        fields = {
            field["key"]: 5 if field["shape"] == "coordinate" else field.get("default")
            for field in DEFAULT_PRIMITIVES.definition(primitive_type)["fields"]
            if field.get("required")
        }
        child = primitive(primitive_type, **fields) | {"id": "two", **more}
        rules = {"display": "flex"}
        return is_valid(
            {"items": [element("container", layoutRules=rules, children=[child])]}
        )

    assert "debug_grid and rectangle_pattern cannot" in RULES["layoutRules"]
    assert is_child(layoutRules={"grow": 1})
    assert is_child(expressions={"value": "{% if 1 %}a{% endif %}"})
    assert not is_child("debug_grid")
    assert not is_child(expressions={"x": "{{ 1 }}"})
    assert not is_child(expressions={"visible": "{% if 1 %}true{% endif %}"})
