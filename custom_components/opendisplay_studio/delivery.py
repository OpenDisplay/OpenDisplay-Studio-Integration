"""Render a dashboard into the picture a display shows, for preview and for sending."""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from functools import partial
from time import monotonic
from typing import TYPE_CHECKING, Any, Final, NamedTuple

from .battery_mark import battery_mark
from .compiler import CompiledDashboard, async_compile_dashboard
from .const import DOMAIN, LOGGER, NATIVE_COLORS
from .contained_drawing import ContainedDrawing
from .data_providers.shared_readings import SharedReadings
from .devices import native_palette, png_digest
from .display_settings import fit_on, needs_battery_mark
from .items import every_item
from .native_colors import DEFAULT_METHOD, NativeColors, color_library
from .outside_access import Access
from .palette import accent_color_for_palette
from .pivots import async_find_middles, async_sharp
from .raw_yaml import TurnedCode
from .render_warnings import WarningCode
from .rendering import OdlRenderResult
from .send_checks import is_resized
from .touch_areas import TouchArea, touch_areas
from .turned_items import margin_with_room

if TYPE_CHECKING:
    from collections.abc import Callable, Iterable

    from homeassistant.core import HomeAssistant

    from .data_providers.resolver import DisplayData
    from .margins import Fit
    from .pivots import MeasureInk
    from .widgets import WidgetRegistry

PREVIEW_MARGIN_LIMIT: Final = 256


class DashboardCheckError(RuntimeError):
    """A check could not be drawn; the message says nothing about the home."""


class PictureTraits(NamedTuple):
    """What the display of a picture changes about it, whatever the dashboard shows."""

    # How it is made smaller for the frame of the display, None if it is not.
    fit: Fit | None
    # Whether it says that the battery of the display is low.
    has_battery_mark: bool
    # The colors that it can show, None if the picture stays in full color.
    colors: NativeColors | None = None


# Those of a picture for no display.
NO_TRAITS: Final = PictureTraits(fit=None, has_battery_mark=False)


@dataclass(frozen=True, slots=True)
class RenderedDashboard:
    """A compiled dashboard, its picture and what the pipeline took."""

    compiled: CompiledDashboard
    picture: OdlRenderResult
    pipeline_ms: float
    # What the display changed about it when it was drawn.
    traits: PictureTraits
    # Pixels of the picture beyond each edge of the display; 0 for one of its size.
    margin: int = 0
    # Where the renderer turns each rotated primitive about; only the preview needs it.
    item_pivots: dict[str, dict[str, float]] = field(default_factory=dict)
    # They belong to this very picture, whatever the dashboard is later.
    touch_areas: tuple[TouchArea, ...] = ()
    # The same before it got the colors of the display, if that is another picture.
    original_png: bytes | None = None

    @property
    def display_data(self) -> DisplayData:
        """
        Return what this picture says about its display, to compare the next with it.

        An Inklet that could not be drawn is left out. If the data was the reason and
        came back with each comparison, it would fail for ever.
        """
        data = self.compiled.display_data
        if not data:
            return {}
        failed = {
            warning.item_id
            for warning in self.compiled.warnings
            if warning.code is WarningCode.WIDGET_FAILED
        }
        return {
            item_id: readings
            for item_id, readings in data.items()
            if item_id not in failed
        }


class ShownPicture(NamedTuple):
    """The picture of a dashboard that a display has or gets."""

    digest: str
    # What it says about the display.
    display_data: DisplayData


def _nothing_shown(_device_id: str) -> ShownPicture | None:
    return None


def picture_traits(
    hass: HomeAssistant, dashboard: dict[str, Any], device_id: str | None
) -> PictureTraits:
    """Return what a display changes about a picture of a dashboard now."""
    return PictureTraits(
        fit_on(hass, dashboard, device_id),
        needs_battery_mark(hass, device_id),
        _native_colors(hass, dashboard, device_id),
    )


def _native_colors(
    hass: HomeAssistant, dashboard: dict[str, Any], device_id: str | None
) -> NativeColors | None:
    """
    Return the colors of a display for a picture, None if it stays in full color.

    It only gets them if OpenDisplay then sends exactly these pixels. Resizing would
    mix the dots of a photo.
    """
    display = dashboard["display"]
    method = display.get("ditherMode", DEFAULT_METHOD)
    colors = colors_of_display(hass, device_id, display["palette"], method)
    if colors is None:
        return None
    if device_id is not None and is_resized(hass, dashboard, device_id):
        return None
    return colors._replace(dithers_all=not display.get(NATIVE_COLORS, True))


def colors_of_display(
    hass: HomeAssistant,
    device_id: str | None,
    designed_for: str,
    method: str = DEFAULT_METHOD,
) -> NativeColors | None:
    """Return the colors of a display for a picture of its size, None for full color."""
    # Asked here, so that a picture from before OpenDisplay was loaded is drawn again.
    if color_library() is None:
        return None
    palette = native_palette(hass, device_id, designed_for)
    return None if palette is None else NativeColors(palette, method)


def preview_margin(display: dict[str, Any]) -> int:
    """
    Return how much of what hangs out of the display the editor's picture shows.

    Elements may lie partly outside the display; seeing them makes moving them back
    easy. A margin of two fifths of the shorter side, at most 256 px, keeps the picture
    small enough to render quickly. The picture for a display is drawn with the same
    margin and then cut to the display, see `async_render_dashboard`.
    """
    shorter_side: int = min(display["width"], display["height"])
    return min(PREVIEW_MARGIN_LIMIT, round(shorter_side * 0.4))


async def async_render_dashboard(  # noqa: PLR0913
    hass: HomeAssistant,
    dashboard: dict[str, Any],
    *,
    for_device: bool,
    with_margin: bool = False,
    examples: bool = False,
    access: Access = Access.FULL,
    original_colors: bool = False,
    checks_contrast: bool = False,
) -> RenderedDashboard:
    """
    Compile and render a validated dashboard for the display that it is linked to.

    The editor shows the canvas as it is designed. A picture meant for a display,
    from the Media Source or sent to a device, is turned by the dashboard's rotation
    so it has the display's own width and height. With `with_margin` the picture also
    shows a margin around the display, where elements that hang out of it are drawn.
    Only the editor asks for that, so only then the text of the Code view is written.

    Either way the dashboard is drawn once, on the picture with its margin, and the
    margin is cut off afterwards when it is not wanted. The renderer draws an element
    that hangs out of the picture only as far as the picture goes, and a turned text is
    turned after it is drawn, so drawing the display on its own would give another
    picture than the editor shows. Only the editor requests marked examples in place
    of the messages that ask the user to pick a source.

    If the frame of the display hides some pixels, the dashboard is made smaller. If its
    battery is low, a small mark says so. With `checks_contrast` the warnings name what
    has a text or icon that is hard to see.

    Without full `access` the picture is for a proposal of an assistant, see `Access`. A
    check raises `DashboardCheckError` for whatever goes wrong with all of it.

    With `original_colors` it is also drawn in full color. Only the editor asks for
    that, to compare.
    """
    started = monotonic()

    async def draw() -> RenderedDashboard:
        traits = (
            picture_traits(hass, dashboard, dashboard["display"].get("deviceId"))
            if access.reads_home
            else NO_TRAITS
        )
        compiled = await _async_compile(
            hass,
            dashboard,
            with_code=with_margin,
            examples=examples and not for_device,
            access=access,
        )
        return await _async_draw(
            hass,
            dashboard,
            compiled,
            traits,
            started,
            for_device=for_device,
            with_margin=with_margin,
            access=access,
            original_colors=original_colors,
            checks_contrast=checks_contrast,
        )

    if access.reads_home:
        return await draw()
    try:
        return await draw()
    except Exception as err:
        message = f"The dashboard cannot be drawn ({type(err).__name__})"
        raise DashboardCheckError(message) from err


def _shows_display(dashboard: dict[str, Any], registry: WidgetRegistry) -> bool:
    """Return whether an Inklet shows something about the display that it is on."""
    types = {
        item["widget"]["type"]
        for item in every_item(dashboard["items"])
        if item["kind"] == "widget"
    }
    return any(
        registry.definition(widget_type)["displayData"]
        for widget_type in types & registry.widget_types
    )


async def _async_render_for_each(
    hass: HomeAssistant,
    dashboard: dict[str, Any],
    device_ids: Iterable[str],
    shown_on: Callable[[str], ShownPicture | None],
) -> dict[str, RenderedDashboard]:
    """
    Compile and draw a dashboard for each display, because each shows its own data.

    The time and the data of all other sources are the same in these pictures.
    Templates, images and the history of plots are read for each one.

    The time or the signal alone is no reason for a new picture. So the dashboard is
    first drawn with those that the display shows. Only if that is another picture, it
    is drawn again with the new ones, from the same readings.
    """
    shared = SharedReadings()

    async def draw(
        device_id: str, traits: PictureTraits, shown: DisplayData | None
    ) -> RenderedDashboard:
        started = monotonic()
        compiled = await _async_compile(
            hass, dashboard, device_id=device_id, shared=shared, shown=shown
        )
        return await _async_draw(
            hass, dashboard, compiled, traits, started, for_device=True
        )

    rendered = {}
    for device_id in device_ids:
        # Read just before the data of an Inklet, which follows the same rule. They only
        # differ if the battery changes in between.
        traits = picture_traits(hass, dashboard, device_id)
        shown = shown_on(device_id)
        picture = await draw(device_id, traits, shown and shown.display_data)
        if (
            shown is not None
            and picture.compiled.is_settled
            and png_digest(picture.picture.png) != shown.digest
        ):
            picture = await draw(device_id, traits, None)
        rendered[device_id] = picture
    return rendered


async def async_render_for_displays(
    hass: HomeAssistant,
    dashboard: dict[str, Any],
    *,
    device_ids: Iterable[str],
    shown_on: Callable[[str], ShownPicture | None] = _nothing_shown,
) -> dict[str, RenderedDashboard]:
    """
    Compile a validated dashboard once and return its picture for each display.

    It is drawn once for all displays whose frames hide the same and whose batteries are
    all low, or all are not. If an Inklet shows something about its display, it is
    compiled and drawn for each one. `shown_on` then tells which picture of the
    dashboard a display has. If nothing but the time or the signal would be new, that
    picture is returned, and its `compiled.is_settled` is true.
    """
    if _shows_display(dashboard, hass.data[DOMAIN].widgets):
        return await _async_render_for_each(hass, dashboard, device_ids, shown_on)
    started = monotonic()
    traits = {
        device_id: picture_traits(hass, dashboard, device_id)
        for device_id in device_ids
    }
    compiled = await _async_compile(hass, dashboard)
    rendered: dict[PictureTraits, RenderedDashboard] = {}
    for its_traits in traits.values():
        if its_traits not in rendered:
            rendered[its_traits] = await _async_draw(
                hass, dashboard, compiled, its_traits, started, for_device=True
            )
    return {device_id: rendered[its] for device_id, its in traits.items()}


def _measure_ink(
    hass: HomeAssistant, display: dict[str, Any], margin: int
) -> MeasureInk:
    """Return what finds the ink of an element in a picture with its margin."""
    return partial(
        hass.data[DOMAIN].renderer.async_ink_box,
        width=display["width"] + 2 * margin,
        height=display["height"] + 2 * margin,
        accent_color=accent_color_for_palette(display["palette"]),
    )


async def _async_compile(  # noqa: PLR0913
    hass: HomeAssistant,
    dashboard: dict[str, Any],
    *,
    with_code: bool = False,
    examples: bool = False,
    device_id: str | None = None,
    shared: SharedReadings | None = None,
    shown: DisplayData | None = None,
    access: Access = Access.FULL,
) -> CompiledDashboard:
    data = hass.data[DOMAIN]
    display = dashboard["display"]
    margin = preview_margin(display)
    return await async_compile_dashboard(
        hass,
        dashboard,
        data.widgets,
        with_code=with_code,
        sharp=partial(
            async_sharp,
            measure=_measure_ink(hass, display, margin),
            margin=margin,
        ),
        # What draws the text of the Code view has no margin.
        turned=partial(
            TurnedCode,
            size=(display["width"], display["height"]),
            measure=_measure_ink(hass, display, 0),
        ),
        examples=examples,
        run_job=data.renderer.async_run_job,
        run_limited=data.renderer.async_run_limited,
        device_id=device_id,
        shared=shared,
        shown=shown,
        access=access,
    )


async def _async_draw(  # noqa: PLR0913
    hass: HomeAssistant,
    dashboard: dict[str, Any],
    compiled: CompiledDashboard,
    traits: PictureTraits,
    started: float,
    *,
    for_device: bool,
    with_margin: bool = False,
    access: Access = Access.FULL,
    original_colors: bool = False,
    checks_contrast: bool = False,
) -> RenderedDashboard:
    """Draw a compiled dashboard, see `async_render_dashboard`."""
    data = hass.data[DOMAIN]
    display = dashboard["display"]
    margin = margin_with_room(
        compiled, (display["width"], display["height"]), preview_margin(display)
    )
    fit = traits.fit
    accent_color = accent_color_for_palette(display["palette"])
    mark = (
        battery_mark(display["width"], display["height"], accent_color)
        if traits.has_battery_mark
        else []
    )
    measure = _measure_ink(hass, display, margin)
    drawing = ContainedDrawing(
        dashboard,
        compiled,
        data.widgets,
        margin,
        data.renderer.async_run_job,
        measure=measure,
        fit=fit,
        mark=mark,
        is_check=not access.reads_home,
    )
    pivots = {}
    if with_margin:
        measured = compiled.measured_primitives
        moves = drawing.turned.moves_inside(measured)
        pivots = await async_find_middles(measured, measure, margin, moves)
    render = partial(
        data.renderer.async_render,
        width=display["width"] + 2 * margin,
        height=display["height"] + 2 * margin,
        history=compiled.history,
        background=display["background"],
        accent_color=accent_color,
        rotation=display["rotation"] if for_device else 0,
        margin=margin,
        show_margin=with_margin,
        window=fit and fit.window,
        uses_web=access is Access.FULL,
    )
    original_png = None

    async def draw(**parts: Any) -> OdlRenderResult:
        nonlocal original_png
        shown: OdlRenderResult = await render(
            **parts, colors=traits.colors, checks_contrast=checks_contrast
        )
        if original_colors and traits.colors is not None:
            original = await render(**parts)
            original_png = original.png if original.png != shown.png else None
        return shown

    picture = await drawing.async_draw(draw)
    compiled = replace(
        compiled,
        warnings=drawing.warnings,
        example_messages=drawing.example_messages,
        source_prompts=drawing.source_prompts,
        next_changes=drawing.next_changes,
    )
    size = (display["width"], display["height"])
    areas = touch_areas(compiled, drawing.replaced, drawing.seen_boxes, size)
    pipeline_ms = round((monotonic() - started) * 1000, 2)
    LOGGER.info(
        "Rendered dashboard=%s canvas=%dx%d rotation=%d queue=%.2f ms data=%.2f ms "
        "compile=%.2f ms render=%.2f ms colors=%.2f ms encode=%.2f ms "
        "pipeline=%.2f ms bytes=%d",
        dashboard.get("id", "unsaved"),
        display["width"],
        display["height"],
        display["rotation"] if for_device else 0,
        picture.timings["queue"],
        compiled.data_ms,
        compiled.compile_ms,
        picture.timings["render"],
        picture.timings["colors"],
        picture.timings["encode"],
        pipeline_ms,
        len(picture.png),
    )
    shown_margin = margin if with_margin else 0
    return RenderedDashboard(
        compiled,
        picture,
        pipeline_ms,
        traits,
        shown_margin,
        pivots,
        areas,
        original_png,
    )
