"""Texts and icons that are hard to see on the display are found, and nothing else."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

import pytest
from PIL import Image

from custom_components.opendisplay_studio import rendering
from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.delivery import async_render_dashboard
from custom_components.opendisplay_studio.low_contrast import find_low_contrast
from custom_components.opendisplay_studio.widgets import (
    BUILTIN_WIDGET_DIRECTORY,
    WidgetRegistry,
)
from tests.test_items import container, text
from tests.test_send_dashboard import design
from tests.test_widgets import HELLO_MANIFEST, package, widget_item

from .test_native_pictures import photo_url

if TYPE_CHECKING:
    from collections.abc import Awaitable, Callable
    from pathlib import Path

    from homeassistant.core import HomeAssistant

    from custom_components.opendisplay_studio import OpenDisplayStudioData
    from custom_components.opendisplay_studio.delivery import RenderedDashboard

HARD = "low_contrast"
GONE = "text_invisible"
WORDS = {"value": "Kitchen 21.5", "x": 40, "y": 60, "size": 32}

INKLET = """
def render(context):
    words = {"type": "text", "value": "Kitchen", "x": 30, "size": 28}
    return [
        {**words, "y": 60, "color": "yellow"},
        {**words, "y": 110, "color": "white"},
        {**words, "y": 160, "color": "yellow"},
        {**words, "y": 210, "color": "black"},
    ]


RENDERER = render
"""


def words(item_id: str = "words", **fields: Any) -> dict[str, Any]:
    return text(item_id, **{**WORDS, **fields})


def area(fill: str, item_id: str = "area", **ends: int) -> dict[str, Any]:
    """Return a filled rectangle that lies behind all of the words, or over them."""
    ends = {"x_start": 10, "x_end": 350, "y_start": 40, "y_end": 110, **ends}
    primitive = {"type": "rectangle", **ends, "fill": fill, "width": 0}
    return {"id": item_id, "kind": "primitive", "primitive": primitive}


def photo(color: tuple[int, int, int]) -> dict[str, Any]:
    place = {"x": 10, "y": 40, "xsize": 340, "ysize": 70}
    primitive = {"type": "dlimg", "url": photo_url(color), **place}
    return {"id": "photo", "kind": "primitive", "primitive": primitive}


def icon(name: str, color: str, size: int, place: int) -> dict[str, Any]:
    primitive = {"type": "icon", "value": name, "x": place, "y": place, "size": size}
    primitive |= {"fill": color, "anchor": "mm"}
    return {"id": name, "kind": "primitive", "primitive": primitive}


async def drawn(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    *items: dict[str, Any],
    checks_contrast: bool = True,
    with_margin: bool = True,
    **display: Any,
) -> RenderedDashboard:
    value = {**design(**display), "items": [*items]}
    return await async_render_dashboard(
        hass,
        validate_dashboard(value, studio.widgets),
        for_device=False,
        with_margin=with_margin,
        checks_contrast=checks_contrast,
    )


def warned(rendered: RenderedDashboard) -> dict[str, str]:
    """Return the code for each item, which must have only one."""
    told = [
        (str(one.item_id), one.code.value)
        for one in rendered.compiled.warnings
        if one.code in {HARD, GONE}
    ]
    assert len(told) == len(dict(told))
    return dict(told)


@pytest.mark.parametrize(
    ("palette", "color", "behind", "code"),
    [
        # One that becomes the same, one that stays distinct, and a clear one.
        ("bw", "red", area("black"), GONE),
        ("bwry", "yellow", None, HARD),
        ("bw", "black", None, None),
        ("bw", "#eeeeee", None, GONE),
        ("spectra6", "green", area("blue"), HARD),
        ("bw", "black", area("black", x_end=130), HARD),
        # Studio draws it black there.
        ("bw", "yellow", None, None),
        ("spectra6", "green", None, None),
        ("bwr", "red", area("black"), None),
        ("spectra6", "black", area("#ff8000"), None),
        ("bw", "black", area("#808080"), None),
        ("bw", "white", area("#bfbfbf"), HARD),
        ("bw", "white", area("#404040"), None),
        ("bwr", "red", area("#800000"), HARD),
        ("bw", "white", photo((40, 40, 40)), None),
        ("bw", "white", photo((230, 230, 230)), HARD),
    ],
)
async def test_which_pairs_are_too_close(  # noqa: PLR0913, PLR0917
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    palette: str,
    color: str,
    behind: dict[str, Any] | None,
    code: str | None,
) -> None:
    items = [behind] if behind else []

    rendered = await drawn(hass, studio, *items, words(color=color), palette=palette)

    assert warned(rendered) == ({"words": code} if code else {})


@pytest.mark.parametrize(
    "items",
    [
        pytest.param([words(color="white"), area("black")], id="covered"),
        pytest.param(
            [words(color="white", stroke_width=2, stroke_fill="black")], id="outline"
        ),
        pytest.param(
            [icon("circle", "white", 100, 120), icon("home", "black", 40, 120)],
            id="backdrop",
        ),
        pytest.param([words(color="white", x=-700)], id="outside"),
        pytest.param([area("yellow")], id="shape"),
        pytest.param([area("black"), words(color="red", rotation=35)], id="turned"),
        pytest.param(
            [
                *(words(f"before{number}", x=-700) for number in range(7)),
                words(color="white", rotation=35, y=150),
                words("after", color="white", x=-700),
            ],
            id="turned beside others",
        ),
        pytest.param(
            [
                words(
                    type="multiline",
                    value="[black]Kitchen[/black]#[black]Home[/black]",
                    color="white",
                    delimiter="#",
                    offset_y=40,
                    parse_colors=True,
                )
            ],
            id="marks and a delimiter",
        ),
        pytest.param(
            [
                words(
                    value="[white]Kitchen[/white]",
                    parse_colors=True,
                    stroke_width=2,
                    stroke_fill="black",
                )
            ],
            id="marks and an outline",
        ),
    ],
)
async def test_what_is_not_checked(
    hass: HomeAssistant, studio: OpenDisplayStudioData, items: list[dict[str, Any]]
) -> None:
    assert warned(await drawn(hass, studio, *items, palette="bwry")) == {}


async def test_a_text_is_no_backdrop_of_another(
    hass: HomeAssistant, studio: OpenDisplayStudioData
) -> None:
    items = [words(color="white"), text("dot", value="a", x=60, y=66, size=12)]

    assert warned(await drawn(hass, studio, *items, palette="bwry")) == {"words": GONE}


async def test_a_text_covered_by_a_color_like_its_number_is_not_seen(
    hass: HomeAssistant, studio: OpenDisplayStudioData, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(rendering, "color_library", lambda: None)

    assert warned(await drawn(hass, studio, words(), area("#010000"))) == {}


def test_the_rest_of_a_row_of_squares_counts_by_its_pixels() -> None:
    """Of 16 pixels of ink, 12 are black on white, and 4 in half a square are white."""
    ink = Image.new("L", (12, 8))
    ink.paste(255, (1, 1, 5, 4))
    ink.paste(255, (9, 1, 11, 3))
    shown = Image.new("RGB", ink.size, "white")
    shown.paste("black", (1, 1, 5, 4))

    assert find_low_contrast([(0, (0, 0, 12, 8), ink, ink)], shown) == {}


async def test_the_margin_changes_no_warning(
    hass: HomeAssistant, studio: OpenDisplayStudioData
) -> None:
    items = [words(color="yellow", x=-40), words("dark", y=160, x=-40)]

    for with_margin in (True, False):
        rendered = await drawn(
            hass, studio, *items, palette="bwry", with_margin=with_margin
        )
        assert warned(rendered) == {"words": HARD}


async def test_an_inklet_is_named_once_for_the_worst(
    hass: HomeAssistant, studio: OpenDisplayStudioData, tmp_path: Path
) -> None:
    package(tmp_path, "words", HELLO_MANIFEST.format(widget_id="words"), INKLET)
    studio.widgets = WidgetRegistry.from_directories(BUILTIN_WIDGET_DIRECTORY, tmp_path)

    rendered = await drawn(hass, studio, widget_item("words"), palette="bwry")

    assert warned(rendered) == {"w": GONE}


async def test_a_text_in_a_turned_container_is_found(
    hass: HomeAssistant, studio: OpenDisplayStudioData
) -> None:
    children = [
        text("light", value="Kitchen", x=10, y=20, size=28, color="yellow"),
        text("dark", value="Kitchen", x=10, y=70, size=28, color="black"),
    ]
    turned = container("panel", children, width=160, height=120, rotation=90)

    rendered = await drawn(hass, studio, turned, palette="bwry")

    assert warned(rendered) == {"light": HARD}


async def test_the_picture_shown_counts_without_native_colors(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(rendering, "color_library", lambda: None)
    items = [words(color="yellow"), words("red", y=160, color="red")]

    assert warned(await drawn(hass, studio, *items, palette="bw")) == {"words": HARD}


@pytest.mark.parametrize("with_margin", [True, False])
async def test_the_check_changes_no_pixel(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    with_margin: bool,  # noqa: FBT001
) -> None:
    items = [photo((150, 90, 60)), words(color="#ff8000"), words("low", y=360, x=-20)]
    plain, checked = [
        await drawn(
            hass,
            studio,
            *items,
            palette="spectra6",
            checks_contrast=checks,
            with_margin=with_margin,
        )
        for checks in (False, True)
    ]

    assert checked.picture.png == plain.picture.png
    assert warned(plain) == {}


@pytest.mark.parametrize("step", ["number_texts", "find_texts", "find_low_contrast"])
async def test_a_failure_of_the_check_keeps_the_picture(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    step: str,
) -> None:
    def fail(*_: object) -> None:
        raise ValueError("secret")

    item = words(color="yellow")
    plain = await drawn(hass, studio, item, palette="bwry", checks_contrast=False)
    monkeypatch.setattr(rendering, step, fail)

    for _ in range(2):
        rendered = await drawn(hass, studio, item, palette="bwry")

    assert rendered.picture.png == plain.picture.png
    assert warned(rendered) == {}
    assert caplog.text.count("Could not check for low contrast") == 1
    assert "secret" not in caplog.text


async def test_only_the_editor_and_the_trial_of_a_display_ask_for_it(
    call: Callable[..., Awaitable[Any]],
) -> None:
    def tried(palette: str) -> dict[str, Any]:
        return {
            **design(palette=palette),
            "items": [{**words(color="yellow"), "name": "Sun"}],
        }

    told = {"code": HARD, "itemId": "words", "itemName": "Sun"}

    editor = await call("compose_preview", dashboard=tried("bwry"))
    trial = [
        await call("preview_sending", dashboard=tried(palette), checks_contrast=True)
        for palette in ("bwry", "bw")
    ]
    guide = await call("preview_sending", dashboard=tried("bwry"))

    assert editor["result"]["warnings"] == [told]
    assert [one["result"]["contrastWarnings"] for one in trial] == [[told], []]
    assert guide["result"]["contrastWarnings"] == []
