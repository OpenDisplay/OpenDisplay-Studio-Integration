"""Primitives can be turned; one that is not turned is drawn exactly as before."""

from __future__ import annotations

from base64 import b64encode
from copy import deepcopy
from functools import partial
from io import BytesIO
from types import SimpleNamespace
from typing import TYPE_CHECKING, Any, cast

import pytest
import yaml  # type: ignore[import-untyped]
from odl_renderer import generate_image  # type: ignore[import-untyped]
from PIL import Image, ImageChops

from custom_components.opendisplay_studio import delivery
from custom_components.opendisplay_studio.const import DOMAIN
from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.delivery import async_render_dashboard
from custom_components.opendisplay_studio.flatten import (
    shift_primitive,
    translate_elements,
)
from custom_components.opendisplay_studio.fonts import STUDIO_FOLDER
from custom_components.opendisplay_studio.margins import Margins, fit_between
from custom_components.opendisplay_studio.pivots import (
    UNMEASURED_TYPES,
    async_find_middles,
)
from custom_components.opendisplay_studio.primitives import DEFAULT_PRIMITIVES
from custom_components.opendisplay_studio.render_warnings import WarningCode
from custom_components.opendisplay_studio.rendering import OdlRenderService
from custom_components.opendisplay_studio.validation import DashboardValidationError
from custom_components.opendisplay_studio.widgets import (
    BUILTIN_WIDGET_DIRECTORY,
    DEFAULT_REGISTRY,
    WidgetRegistry,
)
from tests.test_fit_elements import colors_of
from tests.test_items import dashboard as dashboard_with
from tests.test_measure import HEIGHT, WIDTH, ink_box, render
from tests.test_primitive_types import DRAWN_TYPES
from tests.test_widgets import HELLO_MANIFEST, package, widget_item

if TYPE_CHECKING:
    from collections.abc import Callable
    from pathlib import Path

    from homeassistant.core import HomeAssistant

    from custom_components.opendisplay_studio import OpenDisplayStudioData
    from custom_components.opendisplay_studio.delivery import RenderedDashboard

TURNABLE = sorted(DRAWN_TYPES)


# The drawings of the other tests sit near the corner; turned, the wide ones would leave
# the picture, which only draws what is in view. These are moved well inside it.
INSET = (250, 160)


def element(primitive_type: str, **fields: Any) -> dict[str, Any]:
    normalized = DEFAULT_PRIMITIVES.normalize(
        {"type": primitive_type, **DRAWN_TYPES[primitive_type], **fields}, WIDTH, HEIGHT
    )
    return shift_primitive(normalized, *INSET)


def centre(box: tuple[int, int, int, int]) -> tuple[float, float]:
    left, top, right, bottom = box
    return (left + right) / 2, (top + bottom) / 2


def size(box: tuple[int, int, int, int]) -> tuple[int, int]:
    return box[2] - box[0], box[3] - box[1]


def test_every_drawn_type_offers_a_rotation() -> None:
    types = {definition["type"] for definition in DEFAULT_PRIMITIVES.definitions}

    assert types - {"debug_grid"} == {
        definition["type"]
        for definition in DEFAULT_PRIMITIVES.definitions
        if any(field["key"] == "rotation" for field in definition["fields"])
    }


@pytest.mark.parametrize("primitive_type", TURNABLE)
def test_the_rotation_is_optional_and_in_degrees(primitive_type: str) -> None:
    field = DEFAULT_PRIMITIVES.field(primitive_type, "rotation")

    assert field["optional"] is True
    assert field["unit"] == "°"
    assert (field["min"], field["max"]) == (-360, 360)


@pytest.mark.parametrize("primitive_type", TURNABLE)
def test_a_primitive_without_a_rotation_does_not_send_one_to_the_renderer(
    primitive_type: str,
) -> None:
    assert "rotation" not in element(primitive_type)


@pytest.mark.parametrize("primitive_type", TURNABLE)
async def test_a_primitive_that_is_not_turned_is_drawn_as_before(
    primitive_type: str,
) -> None:
    before = dict(element(primitive_type))
    stored = DEFAULT_PRIMITIVES.normalize(
        {"type": primitive_type, **DRAWN_TYPES[primitive_type]}, WIDTH, HEIGHT
    )
    without_the_field = {
        key: value for key, value in stored.items() if key != "rotation"
    }
    reloaded = DEFAULT_PRIMITIVES.normalize(without_the_field, WIDTH, HEIGHT)

    first = await render([shift_primitive(stored, *INSET)])
    second = await render([shift_primitive(reloaded, *INSET)])

    assert ImageChops.difference(first, second).getbbox() is None
    assert shift_primitive(reloaded, *INSET) == before


@pytest.mark.parametrize("primitive_type", TURNABLE)
async def test_a_rotation_of_zero_changes_nothing(primitive_type: str) -> None:
    plain = await render([element(primitive_type)])
    zero = await render([element(primitive_type, rotation=0)])

    assert ImageChops.difference(plain, zero).getbbox() is None


@pytest.mark.parametrize("primitive_type", TURNABLE)
async def test_a_quarter_turn_swaps_the_sides_of_what_is_drawn(
    primitive_type: str,
) -> None:
    plain = ink_box(await render([element(primitive_type)]))
    turned = ink_box(await render([element(primitive_type, rotation=90)]))

    plain_width, plain_height = size(plain)
    turned_width, turned_height = size(turned)
    assert turned_width == pytest.approx(plain_height, abs=3)
    assert turned_height == pytest.approx(plain_width, abs=3)


@pytest.mark.parametrize("primitive_type", TURNABLE)
async def test_it_turns_about_the_middle_of_what_is_drawn(primitive_type: str) -> None:
    plain = ink_box(await render([element(primitive_type)]))
    turned = ink_box(await render([element(primitive_type, rotation=90)]))

    assert centre(turned)[0] == pytest.approx(centre(plain)[0], abs=2)
    assert centre(turned)[1] == pytest.approx(centre(plain)[1], abs=2)


async def test_turning_to_either_side_draws_something_different_about_one_middle() -> (
    None
):
    plain = ink_box(await render([element("text")]))
    clockwise = await render([element("text", rotation=30)])
    anticlockwise = await render([element("text", rotation=-30)])

    assert ImageChops.difference(clockwise, anticlockwise).getbbox() is not None
    for turned in (clockwise, anticlockwise):
        assert centre(ink_box(turned))[0] == pytest.approx(centre(plain)[0], abs=8)
        assert centre(ink_box(turned))[1] == pytest.approx(centre(plain)[1], abs=8)


def stored(primitive: dict[str, Any]) -> dict[str, Any]:
    item = {
        "id": "t",
        "kind": "primitive",
        "name": "text_1",
        "locked": False,
        "hidden": False,
        "primitive": primitive,
    }
    return validate_dashboard(dashboard_with([item]), DEFAULT_REGISTRY)["items"][0][
        "primitive"
    ]


def text_primitive(**fields: Any) -> dict[str, Any]:
    return {"type": "text", "value": "Hi", "x": 10, "y": 10, "size": 20, **fields}


def test_a_dashboard_saved_before_rotation_existed_loads_unchanged() -> None:
    primitive = stored(text_primitive())

    assert primitive["rotation"] is None


@pytest.mark.parametrize("rotation", [-360, -90, 0, 1, 45, 180, 360])
def test_a_rotation_in_range_is_kept(rotation: int) -> None:
    assert stored(text_primitive(rotation=rotation))["rotation"] == rotation


@pytest.mark.parametrize("rotation", [361, -361, 1000, "turn", True, [1]])
def test_a_rotation_that_makes_no_sense_is_refused(rotation: Any) -> None:
    with pytest.raises(DashboardValidationError, match="rotation"):
        stored(text_primitive(rotation=rotation))


def test_a_rotation_left_empty_is_the_same_as_none_at_all() -> None:
    assert stored(text_primitive(rotation=None))["rotation"] is None


def test_the_rotation_reaches_the_renderer_only_when_it_is_set() -> None:
    turned = DEFAULT_PRIMITIVES.normalize(text_primitive(rotation=15), WIDTH, HEIGHT)
    plain = deepcopy(turned)
    plain["rotation"] = None

    assert shift_primitive(turned, 5, 5)["rotation"] == 15
    assert "rotation" not in shift_primitive(plain, 5, 5)


def test_a_shifted_primitive_keeps_its_rotation() -> None:
    primitive = DEFAULT_PRIMITIVES.normalize(
        text_primitive(rotation=-20), WIDTH, HEIGHT
    )

    assert shift_primitive(primitive, 30, 40)["rotation"] == -20


RENDERER = OdlRenderService(cast("Any", None), concurrency=1)


async def pivots_of(
    turned: dict[str, dict[str, Any]], margin: int = 0
) -> dict[str, dict[str, float]]:
    measure = partial(
        RENDERER.async_ink_box,
        width=WIDTH + 2 * margin,
        height=HEIGHT + 2 * margin,
        accent_color="red",
    )
    return await async_find_middles(turned, measure, margin)


async def pivot_of(turned: dict[str, Any]) -> dict[str, float]:
    return (await pivots_of({"item": turned}))["item"]


@pytest.mark.parametrize("primitive_type", sorted(set(TURNABLE) - UNMEASURED_TYPES))
async def test_the_frame_turns_about_the_point_the_picture_turns_about(
    primitive_type: str,
) -> None:
    upright = element(primitive_type)
    pivot = await pivot_of(upright)

    quarter = ink_box(await render([{**upright, "rotation": 90}]))
    half = ink_box(await render([{**upright, "rotation": 180}]))

    # A half turn about a point sends the drawing to the other side of it.
    plain = ink_box(await render([upright]))
    assert centre(half)[0] == pytest.approx(2 * pivot["x"] - centre(plain)[0], abs=2)
    assert centre(half)[1] == pytest.approx(2 * pivot["y"] - centre(plain)[1], abs=2)
    assert centre(quarter) == pytest.approx((pivot["x"], pivot["y"]), abs=2.5)


async def test_a_white_drawing_is_found_as_well_as_a_black_one() -> None:
    white_text = element("text", color="white")

    pivot = await pivot_of(white_text)

    plain = ink_box(await render([element("text", color="black")]))
    assert pivot["x"] == pytest.approx(centre(plain)[0], abs=1)
    assert pivot["y"] == pytest.approx(centre(plain)[1], abs=1)


async def test_nothing_is_reported_for_a_drawing_that_cannot_be_measured() -> None:
    assert await pivots_of({"plot": {"type": "plot", "rotation": 90}}) == {}


async def test_a_pivot_is_given_in_display_coordinates_whatever_the_margin() -> None:
    turned = {"c": element("circle", rotation=10)}

    bare = await pivots_of(turned)
    framed = await pivots_of(turned, margin=80)

    assert framed == bare


def one_text(**fields: Any) -> dict[str, Any]:
    item = {
        "id": "label",
        "kind": "primitive",
        "name": "text_1",
        "locked": False,
        "hidden": False,
        "primitive": text_primitive(x=200, y=150, size=40, **fields),
    }
    return validate_dashboard(dashboard_with([item]), DEFAULT_REGISTRY)


def use_services(hass: HomeAssistant) -> None:
    hass.data[DOMAIN] = SimpleNamespace(widgets=DEFAULT_REGISTRY, renderer=RENDERER)


async def test_the_preview_reports_what_a_turned_primitive_turns_about(
    hass: HomeAssistant,
) -> None:
    use_services(hass)

    turned = await async_render_dashboard(
        hass, one_text(rotation=30), for_device=False, with_margin=True
    )

    assert set(turned.item_pivots) == {"label"}
    box = turned.compiled.item_bounds["label"]
    assert turned.item_pivots["label"]["x"] == pytest.approx(
        box["x"] + box["width"] / 2, abs=12
    )


async def test_the_preview_reports_the_angle_that_a_template_sets(
    call: Callable[..., Any],
) -> None:
    def item(
        item_id: str, primitive: dict[str, Any], template: str | None = None
    ) -> dict[str, Any]:
        expressions = {} if template is None else {"rotation": template}
        kept = {"id": item_id, "name": item_id, "expressions": expressions}
        return {**kept, "kind": "primitive", "primitive": primitive}

    label = text_primitive(x=200, y=150, size=40, rotation=90)
    url = black_picture_url(20, 10)
    image = {"type": "dlimg", "url": url, "x": 20, "y": 30, "xsize": 50, "ysize": 40}
    items = [
        item("image", image, "{{ 90 }}"),
        item("upright", label, "{{ 0 }}"),
        item("typed", label),
        item("failing", label, "{{ 1 / 0 }}"),
    ]

    answer = await call("compose_preview", dashboard=dashboard_with(items))

    assert answer["result"]["itemRotations"] == {"image": 90, "upright": 0}


async def test_nothing_is_reported_for_a_dashboard_that_is_not_turned(
    hass: HomeAssistant,
) -> None:
    use_services(hass)

    plain = await async_render_dashboard(
        hass, one_text(), for_device=False, with_margin=True
    )

    assert plain.item_pivots == {}


async def test_what_a_display_receives_is_not_slowed_by_finding_pivots(
    hass: HomeAssistant,
) -> None:
    use_services(hass)

    delivered = await async_render_dashboard(
        hass, one_text(rotation=30), for_device=True
    )

    assert delivered.item_pivots == {}


def black_picture_url(width: int, height: int) -> str:
    buffer = BytesIO()
    Image.new("RGB", (width, height), "black").save(buffer, format="PNG")
    return "data:image/png;base64," + b64encode(buffer.getvalue()).decode()


async def test_an_image_turns_about_its_middle_like_the_rest() -> None:
    image = {
        "type": "dlimg",
        "url": black_picture_url(120, 40),
        "x": 300,
        "y": 200,
        "xsize": 120,
        "ysize": 40,
    }

    plain = ink_box(await render([image]))
    turned = ink_box(await render([{**image, "rotation": 90}]))

    assert size(turned) == (size(plain)[1], size(plain)[0])
    assert centre(turned) == pytest.approx(centre(plain), abs=1)


# With the margin of the preview a picture of this display is 180 pixels wide and high.
SIDE = 100
MARGIN = 40
BLURRED_TEXT = {"type": "text", "value": "Hall", "x": 30, "y": 40, "size": 20}
SHARP_TEXT = {**BLURRED_TEXT, "size": 26}


def black_box(x: int, y: int, width: int, height: int, **fields: Any) -> dict[str, Any]:
    corners = {"x_start": x, "y_start": y}
    corners |= {"x_end": x + width - 1, "y_end": y + height - 1}
    return {"type": "rectangle", **corners, "fill": "black", "width": 1, **fields}


def small_display(
    items: list[dict[str, Any]], registry: WidgetRegistry = DEFAULT_REGISTRY
) -> dict[str, Any]:
    value = dashboard_with(items)
    value["display"] |= {"width": SIDE, "height": SIDE}
    return validate_dashboard(value, registry)


def own(primitive: dict[str, Any], **expressions: str) -> dict[str, Any]:
    kept = {"expressions": expressions} if expressions else {}
    return {"id": "own", "kind": "primitive", "primitive": primitive, **kept}


@pytest.fixture
def inklet(
    studio: OpenDisplayStudioData, tmp_path: Path
) -> Callable[..., dict[str, Any]]:
    """Return a dashboard with an Inklet of others that returns these elements."""

    def on_display(*elements: dict[str, Any]) -> dict[str, Any]:
        manifest = HELLO_MANIFEST.format(widget_id="told")
        renderer = f"RENDERER = lambda context: {list(elements)!r}\n"
        package(tmp_path, "told", manifest, renderer)
        studio.widgets = WidgetRegistry.from_directories(
            BUILTIN_WIDGET_DIRECTORY, tmp_path
        )
        assert studio.widgets.errors == []
        frame = {"x": 0, "y": 0, "width": SIDE, "height": SIDE}
        return small_display([widget_item("told", frame=frame)], studio.widgets)

    return on_display


async def drawn(
    hass: HomeAssistant, value: dict[str, Any], *, in_editor: bool = False
) -> Image.Image:
    """Return the display of a picture, as the editor or as the display gets it."""
    rendered = await async_render_dashboard(
        hass, value, for_device=not in_editor, with_margin=in_editor
    )
    shown = Image.open(BytesIO(rendered.picture.png)).convert("RGB")
    if in_editor:
        shown = shown.crop((MARGIN, MARGIN, MARGIN + SIDE, MARGIN + SIDE))
    return shown


async def by_the_renderer(
    elements: list[dict[str, Any]], margin: int = 0
) -> Image.Image:
    """Return what the ODL renderer alone draws of elements, with room around them."""
    side = SIDE + 2 * margin
    image = await generate_image(
        side, side, translate_elements(elements, margin, margin), accent_color="red"
    )
    return image.convert("RGB").crop((margin, margin, margin + SIDE, margin + SIDE))


def same(left: Image.Image, right: Image.Image) -> bool:
    assert left.size == right.size
    return ImageChops.difference(left, right).getbbox() is None


@pytest.mark.usefixtures("studio")
class TestQuarterTurnsAreSharp:
    @pytest.mark.parametrize(
        "turned",
        [
            {**BLURRED_TEXT, "rotation": 90},
            {**BLURRED_TEXT, "rotation": -90},
            {**BLURRED_TEXT, "rotation": 270},
            black_box(-41, 40, 80, 20, rotation=90),
        ],
        ids=["90", "-90", "270", "cut off by the picture with its margin"],
    )
    async def test_in_the_preview_and_on_the_display(
        self, hass: HomeAssistant, turned: dict[str, Any]
    ) -> None:
        assert len(colors_of(await by_the_renderer([turned], MARGIN))) > 2
        value = small_display([own(turned)])

        display = await drawn(hass, value)

        assert colors_of(display) == {(0, 0, 0), (255, 255, 255)}
        assert same(await drawn(hass, value, in_editor=True), display)

    async def test_after_it_was_made_smaller_for_the_frame_of_the_display(
        self, hass: HomeAssistant, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        half = fit_between((SIDE, SIDE), Margins(25, 25, 25, 25))
        monkeypatch.setattr(delivery, "fit_on", lambda *_: half)
        # Sharp as it is, and blurred at half the size.
        turned = black_box(10, 10, 20, 22, rotation=90)
        assert len(colors_of(await by_the_renderer([turned], MARGIN))) == 2

        display = await drawn(hass, small_display([own(turned)]))

        assert colors_of(display) == {(0, 0, 0), (255, 255, 255)}

    @pytest.mark.parametrize(
        "primitive",
        [
            {**SHARP_TEXT, "rotation": 90},
            black_box(-41, 40, 80, 21, rotation=90),
            {**BLURRED_TEXT, "rotation": 180},
            {**BLURRED_TEXT, "rotation": 45},
        ],
        ids=["sharp", "sharp because it is cut off", "half a turn", "another angle"],
    )
    async def test_everything_else_keeps_its_pixels(
        self, hass: HomeAssistant, primitive: dict[str, Any]
    ) -> None:
        """Compare with the renderer alone, which knows no whole points."""
        expected = await by_the_renderer([primitive], MARGIN)

        assert same(await drawn(hass, small_display([own(primitive)])), expected)

    @pytest.mark.parametrize(
        "changes",
        [{"mirror": "h"}, {"pivot": ["50%", "50%"]}, {"y": None}],
        ids=["mirrored", "about a point in percent", "below the text before it"],
    )
    async def test_what_is_not_measured_keeps_its_pixels(
        self,
        hass: HomeAssistant,
        inklet: Callable[..., dict[str, Any]],
        changes: dict[str, Any],
    ) -> None:
        turned = {**BLURRED_TEXT, "rotation": 90, **changes}
        if turned["y"] is None:
            del turned["y"]
        elements = [{**SHARP_TEXT, "y": 5}, turned]
        expected = await by_the_renderer(elements, MARGIN)

        assert same(await drawn(hass, inklet(*elements)), expected)

    async def test_ink_that_nobody_sees_does_not_move_it(
        self, hass: HomeAssistant, inklet: Callable[..., dict[str, Any]]
    ) -> None:
        """The renderer leaves see-through pixels out of the middle, such as these."""
        turned = black_box(61, 20, 80, 20, outline="#00000000", rotation=90)
        expected = await by_the_renderer([turned], MARGIN)
        assert len(colors_of(expected)) == 2

        assert same(await drawn(hass, inklet(turned)), expected)

    async def test_a_faulty_one_is_told_as_before(
        self, hass: HomeAssistant, inklet: Callable[..., dict[str, Any]]
    ) -> None:
        """The renderer cannot measure it, and JSON knows no bytes."""
        turned = {**BLURRED_TEXT, "rotation": 90, "font": "gone.ttf", "note": b"?"}

        rendered = await async_render_dashboard(hass, inklet(turned), for_device=True)

        [warning] = rendered.compiled.warnings
        assert warning.code is WarningCode.WIDGET_FAILED

    @pytest.mark.parametrize("rotation", [45, 90])
    async def test_an_inklet_can_turn_an_element_about_a_point(
        self,
        hass: HomeAssistant,
        inklet: Callable[..., dict[str, Any]],
        rotation: int,
    ) -> None:
        turned = black_box(20, 40, 40, 10, rotation=rotation, pivot=[20, 40])
        alone = await by_the_renderer([turned])

        assert same(await drawn(hass, inklet(turned)), alone)
        assert same(await drawn(hass, inklet(turned), in_editor=True), alone)


@pytest.mark.usefixtures("studio")
class TestTheCodeOfAQuarterTurn:
    async def in_code(
        self, hass: HomeAssistant, value: dict[str, Any]
    ) -> tuple[RenderedDashboard, dict[str, Any]]:
        rendered = await async_render_dashboard(
            hass, value, for_device=False, with_margin=True
        )
        [element] = yaml.safe_load(rendered.compiled.yaml)
        return rendered, element

    async def test_it_draws_the_same_picture(
        self, hass: HomeAssistant, inklet: Callable[..., dict[str, Any]]
    ) -> None:
        turned = {**BLURRED_TEXT, "rotation": 90}
        for value in (small_display([own(turned)]), inklet(turned)):
            _, element = await self.in_code(hass, value)

            picture = await by_the_renderer([element])

            assert colors_of(picture) == {(0, 0, 0), (255, 255, 255)}
            assert same(picture, await drawn(hass, value))

    async def test_its_point_is_whole_and_that_of_the_editor_is_exact(
        self, hass: HomeAssistant
    ) -> None:
        left, top, right, bottom = ink_box(await by_the_renderer([BLURRED_TEXT]))
        assert (left + right + top + bottom) % 2 == 1
        turned = own({**BLURRED_TEXT, "rotation": 90})

        rendered, element = await self.in_code(hass, small_display([turned]))

        assert element["pivot"] == [(left + right) // 2, (top + bottom) // 2]
        middle = {"x": (left + right) / 2, "y": (top + bottom) / 2}
        assert rendered.item_pivots == {"own": middle}

    async def test_a_template_leaves_the_point_out_unless_it_only_hides(
        self, hass: HomeAssistant
    ) -> None:
        turned = {**BLURRED_TEXT, "rotation": 90}
        changing = small_display([own(turned, value="{{ 'Hall' }}")])
        hiding = small_display([own(turned, visible="{{ true }}")])

        assert "pivot" not in (await self.in_code(hass, changing))[1]
        assert "pivot" in (await self.in_code(hass, hiding))[1]


async def test_a_font_that_was_replaced_is_measured_again(tmp_path: Path) -> None:
    font = tmp_path / "own.ttf"
    renderer = OdlRenderService(cast("Any", None), font_dirs=[str(tmp_path)])
    text = {**BLURRED_TEXT, "font": font.name}
    picture = {"width": 180, "height": 180, "accent_color": "red"}
    boxes = []

    for name in ("BarlowCondensed-Bold.ttf", "IBMPlexMono-Medium.ttf"):
        font.write_bytes((STUDIO_FOLDER / name).read_bytes())
        boxes.append(await renderer.async_ink_box(element=text, **picture))

    narrow, wide = boxes
    assert narrow is not None
    assert wide is not None
    assert size(wide)[0] > size(narrow)[0]
