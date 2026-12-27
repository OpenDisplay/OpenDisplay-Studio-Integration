"""What is drawn instead of a color that a display lacks."""

from __future__ import annotations

from copy import deepcopy
from typing import Any

import pytest

from custom_components.opendisplay_studio.missing_colors import replace_missing
from custom_components.opendisplay_studio.native_colors import Dots
from custom_components.opendisplay_studio.palette import (
    HEX_BY_COLOR,
    PALETTE_COLORS,
    palette_inks,
)

BLACK, WHITE, RED, YELLOW = "#000000", "#ffffff", "#ff0000", "#ffff00"
ORANGE = (255, 128, 0)


def replaced(element: dict[str, Any], palette: str) -> tuple[dict[str, Any], Any]:
    """Return what is drawn for an element, and the colors that become dots."""
    drawn = replace_missing([element], "white", "red", palette)
    return drawn.elements[0], drawn.dots


@pytest.mark.parametrize(
    ("palette", "color", "expected"),
    [
        ("spectra6", "yellow", "yellow"),
        ("spectra6", "#ff8000", RED),
        ("bwy", "#ff8000", YELLOW),
        ("bw", "red", BLACK),
        ("bw", "accent", BLACK),
        ("bw", "yellow", BLACK),
        ("bw", "#eeeeee", WHITE),
        ("spectra6", "#cccccc", BLACK),
        ("bwr", "blue", BLACK),
        ("grayscale4", "red", "red"),
    ],
)
def test_ink_is_always_solid(palette: str, color: str, expected: str) -> None:
    text = {"type": "text", "value": "Bins", "color": color, "x": 1, "y": 1}
    drawn, dots = replaced(text, palette)
    assert drawn["color"] == expected
    assert dots == {}


@pytest.mark.parametrize(
    ("palette", "color", "solid", "dots"),
    [
        ("spectra6", "#888888", None, Dots((136, 136, 136), "bw")),
        ("bw", "#333333", None, Dots((51, 51, 51), "bw")),
        ("spectra6", "#ff8000", None, Dots(ORANGE, "spectra6")),
        ("bwry", "#ff8000", None, Dots(ORANGE, "bwry")),
        # Dots of red and white, but none of a blue from red and black.
        ("bwr", "#ff8080", None, Dots((255, 128, 128), "bwr")),
        ("bwr", "blue", BLACK, None),
        ("bw", "red", BLACK, None),
        ("bw", "yellow", None, Dots((226, 226, 226), "bw")),
        ("bwr", "red", "red", None),
        ("grayscale4", "#ff8000", None, None),
    ],
)
def test_a_fill_is_made_of_dots_or_black(
    palette: str, color: str, solid: str | None, dots: Dots | None
) -> None:
    area = {"type": "rectangle", "fill": color, "outline": "black"}
    drawn, made = replaced(area, palette)
    # It keeps its color until the picture is drawn, and only then becomes dots.
    assert drawn["fill"] == (solid or color)
    assert [*made.values()] == ([dots] if dots else [])
    background = replace_missing([], color, "red", palette)
    assert background.background == drawn["fill"]
    assert background.dots == made


@pytest.mark.parametrize("palette", sorted(PALETTE_COLORS))
def test_every_color_of_studio_has_an_answer_on_every_display(palette: str) -> None:
    own = {*palette_inks(palette).values()}
    for color, hex_color in HEX_BY_COLOR.items():
        area = {"type": "rectangle", "fill": color, "outline": color}
        drawn, dots = replaced(area, palette)
        if tuple(bytes.fromhex(hex_color[1:])) in own or "gray" in palette:
            assert drawn is area
            assert not dots
        else:
            assert drawn["outline"] in {f"#{bytes(ink).hex()}" for ink in own}, color
            assert dots or drawn["fill"] == BLACK, color


def test_colors_inside_an_element_are_ink_too() -> None:
    elements = [
        {
            "type": "multiline",
            "value": "[red]Bins[/red] today|[yellow]Paper[/yellow]",
            "delimiter": "|",
            "parse_colors": True,
        },
        {"type": "text", "value": "[red]as written[/red]"},
        {"type": "plot", "data": [{"entity": "sensor.a", "color": "#ff8000"}]},
        # An Inklet writes `color`, and the renderer prefers it to `fill`.
        {"type": "icon", "value": "lock", "color": "red"},
        # The renderer fills this with red if nothing is said.
        {"type": "progress_bar", "progress": 40},
        {"type": "qrcode", "data": "x", "bgcolor": "#cccccc", "color": "red"},
        {"type": "unknown", "color": "red"},
        {"visible": False},
    ]
    before = deepcopy(elements)

    lines, plain, plot, icon, bar, code, *others = replace_missing(
        elements, "white", "red", "bw"
    ).elements

    # What is drawn differs, but not the dashboard, its code or an export.
    assert elements == before
    assert lines["value"] == ("[#000000]Bins[/#000000] today|[#000000]Paper[/#000000]")
    assert plain is elements[1]
    assert plot["data"][0]["color"] == BLACK
    assert icon["color"] == BLACK
    assert bar["fill"] == BLACK
    assert (code["bgcolor"], code["color"]) == (WHITE, BLACK)
    assert others == before[-2:]
