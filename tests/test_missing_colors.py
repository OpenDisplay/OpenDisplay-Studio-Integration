"""What is drawn instead of a color that a display lacks."""

from __future__ import annotations

from copy import deepcopy
from typing import TYPE_CHECKING, Any, cast

import pytest
from odl_renderer.colors import ColorResolver

from custom_components.opendisplay_studio.missing_colors import (
    is_readable,
    replace_missing,
)
from custom_components.opendisplay_studio.native_colors import Dots
from custom_components.opendisplay_studio.palette import (
    HEX_BY_COLOR,
    PALETTE_COLORS,
    is_gray,
    palette_inks,
)

if TYPE_CHECKING:
    from custom_components.opendisplay_studio.palette import Rgb

BLACK, WHITE, RED, YELLOW = "b", "w", "r", "y"
ORANGE = (255, 128, 0)


def replaced(element: dict[str, Any], palette: str) -> tuple[dict[str, Any], Any]:
    """Return what is drawn for an element, and the colors that become dots."""
    drawn = replace_missing([element], "white", "red", palette, [False])
    return drawn.elements[0], drawn.dots


@pytest.mark.parametrize(
    ("palette", "color", "expected"),
    [
        ("spectra6", "#ff8000", RED),
        ("bwy", "#ff8000", YELLOW),
        ("bw", "red", BLACK),
        ("bw", "accent", BLACK),
        ("bw", "yellow", BLACK),
        ("bw", "#eeeeee", WHITE),
        ("spectra6", "#cccccc", BLACK),
        ("bwr", "blue", BLACK),
        # The gray that is as dark as the color looks.
        ("grayscale4", "red", "#555"),
        ("grayscale16", "red", "#444"),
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
        ("grayscale4", "red", "#555", None),
        ("grayscale16", "yellow", "#ddd", None),
        ("grayscale4", "#888888", None, None),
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
    background = replace_missing([], color, "red", palette, [])
    assert background.background == drawn["fill"]
    assert background.dots == made


@pytest.mark.parametrize("palette", sorted(PALETTE_COLORS))
def test_every_color_of_studio_has_an_answer_on_every_display(palette: str) -> None:
    own = {*palette_inks(palette).values()}
    for color, hex_color in HEX_BY_COLOR.items():
        area = {"type": "rectangle", "fill": color, "outline": color}
        drawn, dots = replaced(area, palette)
        rgb = cast("Rgb", tuple(bytes.fromhex(hex_color[1:])))
        if rgb in own or ("gray" in palette and is_gray(rgb)):
            assert drawn is area
            assert not dots
        elif "gray" in palette:
            assert ColorResolver().resolve(drawn["fill"])[:3] in own, color
            assert drawn["outline"] == drawn["fill"]
            assert not dots
        else:
            assert ColorResolver().resolve(drawn["outline"])[:3] in own, color
            assert dots or drawn["fill"] == BLACK, color


def test_the_percentage_of_a_progress_bar_is_solid() -> None:
    bar = {"type": "progress_bar", "fill": "#cccccc", "background": "#888888"}
    # Its text has the one color or the other, depending on the progress.
    drawn, dots = replaced({**bar, "show_percentage": True}, "bw")
    assert (drawn["fill"], drawn["background"], dots) == (BLACK, WHITE, {})
    drawn, dots = replaced({**bar, "show_percentage": False}, "bw")
    assert drawn["fill"] == "#cccccc"
    assert len(dots) == 2


@pytest.mark.parametrize(
    ("marks", "paper", "expected"),
    [
        ("blue", "black", WHITE),
        ("yellow", "white", BLACK),
        ("red", "#555555", WHITE),
        ("red", "#aaaaaa", "#aaaaaa"),
        # Somebody wants to see nothing.
        ("black", "black", "black"),
    ],
)
def test_marks_stay_visible_on_grays(marks: str, paper: str, expected: str) -> None:
    code, _ = replaced(
        {"type": "qrcode", "data": "x", "color": marks, "bgcolor": paper}, "grayscale4"
    )
    bar = {"type": "progress_bar", "fill": marks, "background": paper}
    percentage, _ = replaced({**bar, "show_percentage": True}, "grayscale4")
    assert code["bgcolor"] == percentage["background"] == expected


@pytest.mark.parametrize(("thickness", "is_solid"), [(1, True), (2, True), (3, False)])
@pytest.mark.parametrize("sides", ["xy", "yx"])
def test_a_thin_rectangle_is_a_line(
    thickness: int, sides: str, *, is_solid: bool
) -> None:
    short, long = sides
    ends = {f"{short}_start": 5, f"{short}_end": 5 + thickness - 1}
    ends |= {f"{long}_start": 0, f"{long}_end": 90}
    divider = {"type": "rectangle", "fill": "#888888", "outline": "black", **ends}
    drawn, dots = replaced(divider, "spectra6")
    assert drawn["fill"] == (BLACK if is_solid else "#888888")
    assert bool(dots) != is_solid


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
        elements, "white", "red", "bw", [False] * len(elements)
    ).elements

    # What is drawn differs, but not the dashboard, its code or an export.
    assert elements == before
    assert lines["value"] == ("[b]Bins[/b] today|[b]Paper[/b]")
    assert plain is elements[1]
    assert plot["data"][0]["color"] == BLACK
    assert icon["color"] == BLACK
    assert bar["fill"] == BLACK
    assert (code["bgcolor"], code["color"]) == (WHITE, BLACK)
    assert others == before[-2:]


@pytest.mark.parametrize(
    ("palette", "ink", "fill", "expected"),
    [
        ("spectra6", "black", "red", True),
        ("spectra6", "white", "green", True),
        ("spectra6", "white", "yellow", False),
        # Both become black, or both the same dots.
        ("bw", "black", "red", False),
        ("bw", "blue", "accent", False),
        ("bw", "white", "yellow", False),
        ("bw", "black", "yellow", True),
        # Dots of red and black are darker than the color, and those of cyan are white.
        ("bwr", "black", "#800000", False),
        ("spectra6", "white", "#00ffff", False),
        ("grayscale4", "red", "#555555", False),
        # Two grays that become the same one.
        ("grayscale4", "#555555", "#777777", False),
        # Yellow text becomes black, but stays yellow without a library for the colors.
        ("bw", "yellow", "yellow", False),
        ("bw", "#ffffff00", "black", False),
        ("bw", "black", "#00000000", True),
    ],
)
def test_which_text_can_be_read_on_a_fill(
    palette: str, ink: str, fill: str, *, expected: bool
) -> None:
    assert is_readable(ink, fill, "red", palette) is expected
