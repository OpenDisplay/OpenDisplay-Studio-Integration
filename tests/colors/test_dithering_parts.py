"""An element, an Inklet or a container can be made of dots, or not."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

import pytest

from custom_components.opendisplay_studio.widgets import (
    BUILTIN_WIDGET_DIRECTORY,
    WidgetRegistry,
)
from tests.test_items import container, text
from tests.test_output_matches_preview import (
    received_by_the_display,
    same_picture,
    shown_in_the_editor,
)
from tests.test_send_dashboard import design
from tests.test_widgets import FRAME, HELLO_MANIFEST, package, widget_item

from .test_native_colors import BLACK, INKS, RED, WHITE, colors_in
from .test_native_pictures import chart, photo, photo_url

if TYPE_CHECKING:
    from pathlib import Path

    from homeassistant.core import HomeAssistant

    from custom_components.opendisplay_studio import OpenDisplayStudioData

    from .test_native_colors import Color

PLACE = (30, 30, 130, 130)
BAR = (32, 68, 128, 92)
ORANGE = "#ff8000"


def bar(color: str = ORANGE) -> dict[str, Any]:
    """Return a thick line, whose color counts as that of a text."""
    ends = {"x_start": 10, "x_end": 109, "y_start": 60, "y_end": 60}
    primitive = {"type": "line", **ends, "fill": color, "width": 32}
    return {"id": "bar", "kind": "primitive", "primitive": primitive}


def panel(child: dict[str, Any], **settings: Any) -> dict[str, Any]:
    """Return an orange container around an element."""
    orange = {"fill": ORANGE, "outline": "black", "width": 0, "radius": 0}
    frame = {"x": 20, "y": 20, "width": 200, "height": 200, "background": orange}
    return container("panel", [child], **frame, **settings)


async def picture_of(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    *items: dict[str, Any],
    **display: Any,
) -> Any:
    """Return what the display gets, which has to be what the editor shows."""
    value = {**design(**{"palette": "bwr", **display}), "items": [*items]}
    dashboard = await studio.dashboards.async_create(value)
    picture = await received_by_the_display(hass, dashboard)
    assert same_picture(picture, await shown_in_the_editor(hass, dashboard))
    assert colors_in(picture) <= INKS[dashboard["display"]["palette"]]
    return picture


def dithering(value: str | None) -> dict[str, str]:
    return {} if value is None else {"dithering": value}


@pytest.mark.parametrize(
    ("is_native", "around", "own", "has_dots"),
    [
        (True, None, None, False),
        (True, "on", None, True),
        (True, "on", "inherit", True),
        (True, "on", "off", False),
        (True, "off", "on", True),
        (False, None, None, True),
        (False, "off", None, False),
        (False, "off", "on", True),
        (False, "on", "off", False),
        (False, None, "off", False),
    ],
)
async def test_the_closest_setting_wins(  # noqa: PLR0913, PLR0917
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    is_native: bool,  # noqa: FBT001
    around: str | None,
    own: str | None,
    has_dots: bool,  # noqa: FBT001
) -> None:
    item = panel({**bar(), **dithering(own)}, **dithering(around))

    picture = await picture_of(hass, studio, item, nativeColors=is_native)

    assert (len(colors_in(picture.crop(BAR))) > 1) is has_dots


@pytest.mark.parametrize("is_native", [True, False])
@pytest.mark.parametrize(
    ("around", "own", "has_dots"),
    [("off", None, True), ("on", "off", False), ("off", "inherit", False)],
)
async def test_a_photo_starts_with_dots_and_can_do_without(  # noqa: PLR0913, PLR0917
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    around: str,
    own: str | None,
    is_native: bool,  # noqa: FBT001
    has_dots: bool,  # noqa: FBT001
) -> None:
    item = panel({**photo(10, 10), **dithering(own)}, **dithering(around))
    # A light fill of the same color keeps the dots of its normal look.
    fill = {**chart(), "dithering": "off"}
    fill["primitive"] |= {"fill": "#969696", "x_start": 300, "x_end": 399}

    picture = await picture_of(hass, studio, item, fill, nativeColors=is_native)

    colors = colors_in(picture.crop(PLACE))
    assert colors >= {BLACK, WHITE} if has_dots else colors == {WHITE}
    assert colors_in(picture.crop((300, 60, 400, 160))) == {BLACK, WHITE}


@pytest.mark.parametrize(("palette", "red"), [("bw", BLACK), ("bwr", RED)])
async def test_red_does_not_vanish_from_a_photo_without_dots(
    hass: HomeAssistant, studio: OpenDisplayStudioData, palette: str, red: Color
) -> None:
    item = {**photo(20, 20), "dithering": "off"}
    item["primitive"]["url"] = photo_url((238, 17, 0))

    picture = await picture_of(hass, studio, item, palette=palette)

    assert colors_in(picture.crop((30, 30, 110, 110))) == {red}


async def test_a_part_without_dithering_changes_no_other_color(
    hass: HomeAssistant, studio: OpenDisplayStudioData
) -> None:
    off = {**text("off", x=10, y=200), "dithering": "off"}
    display = {"palette": "bw", "nativeColors": False, "ditherMode": "none"}

    picture = await picture_of(hass, studio, bar("red"), off, **display)

    assert colors_in(picture.crop((12, 48, 108, 72))) == {BLACK}


async def test_a_color_of_the_display_stays_solid_on_dots(
    hass: HomeAssistant, studio: OpenDisplayStudioData
) -> None:
    item = panel(bar("black"), dithering="on")

    picture = await picture_of(hass, studio, item)

    assert colors_in(picture.crop(BAR)) == {BLACK}
    assert colors_in(picture.crop((30, 140, 130, 200))) >= {RED, WHITE}


PHOTO_AND_BAR = """
def render(context):
    x, y = context.box.x, context.box.y
    size = {{"xsize": 50, "ysize": 50}}
    line = {{"x_start": x, "x_end": x + 49, "y_start": y + 25, "y_end": y + 25}}
    return [
        {{"type": "line", **line, "fill": "#ff8000", "width": 32}},
        {{"type": "dlimg", "url": "{url}", "x": x + 50, "y": y, **size}},
    ]


RENDERER = render
"""


@pytest.mark.parametrize(
    ("own", "dots"),
    [(None, (False, True)), ("on", (True, True)), ("off", (False, False))],
)
async def test_a_setting_of_an_inklet_counts_for_all_it_draws(
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    tmp_path: Path,
    own: str | None,
    dots: tuple[bool, bool],
) -> None:
    manifest = HELLO_MANIFEST.format(widget_id="frame")
    package(tmp_path, "frame", manifest, PHOTO_AND_BAR.format(url=photo_url()))
    studio.widgets = WidgetRegistry.from_directories(BUILTIN_WIDGET_DIRECTORY, tmp_path)

    item = {**widget_item("frame"), **dithering(own)}
    picture = await picture_of(hass, studio, item)

    x, y = FRAME["x"], FRAME["y"]
    line = picture.crop((x + 2, y + 12, x + 48, y + 38))
    shown_photo = picture.crop((x + 52, y + 2, x + 98, y + 48))
    found = tuple(len(colors_in(part)) > 1 for part in (line, shown_photo))
    assert found == dots
