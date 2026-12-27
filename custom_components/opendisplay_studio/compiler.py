"""Compile semantic Studio dashboards into structured ODL elements."""

from __future__ import annotations

import asyncio
from collections.abc import Callable, Container, Coroutine, Iterable, Mapping
from dataclasses import dataclass, field, replace
from datetime import datetime
from functools import partial
from time import monotonic
from typing import TYPE_CHECKING, Any, Final

import yaml  # type: ignore[import-untyped]
from homeassistant.util import dt as dt_util
from odl_layout import LayoutError  # type: ignore[import-untyped]

from .absolute_layout import FreedContainer, free_container
from .automatic_layout import Arrangement, arrange, has_automatic_containers
from .bound_values import bound_values, note_bound_values
from .converted_widget import (
    NO_SOURCES,
    NOTHING,
    ConversionError,
    DrawnWidget,
    UndrawableElementsError,
    check_template,
    converted_widget,
)
from .data_providers.resolver import (
    HOME,
    NO_DISPLAY,
    DataResolver,
    RequestKey,
    provider_params,
)
from .element_check import checked_elements
from .expressions import (
    Resolution,
    async_resolve_expressions,
    has_expressions,
    without_values_of_home,
)
from .flatten import Placed, background_element, flatten_items, frame_box
from .font_fallback import InstalledFonts, with_installed_fonts
from .fonts import font_directories
from .hanging_runs import HangingRunError, RunLimit
from .history import (
    RecordedHistory,
    async_prefetch_history,
    plot_entities,
    with_example_history,
)
from .images import async_load_images, image_entities
from .item_failures import FailureLog, ItemFailures
from .items import CONTAINER_KIND, DEBUG_GRID, TOUCH, every_item
from .next_change import ask_next_change, first_change
from .odl import ITEM_MARK, Box, DisplayContext, WidgetContext
from .outside_access import Access, Unchecked
from .palette import accent_color_for_palette
from .picture_gate import PictureGate
from .placeholders import failed_widget_elements, missing_widget_elements
from .prepared_primitives import (
    PreparedPrimitive,
    prepare_primitives,
    with_exact_text,
)
from .quarter_turn import turn_of_frames
from .raw_yaml import TurnedCode, async_raw_elements
from .render_warnings import RenderWarning, WarningCode, item_warning
from .sdk.layout_overflow import render_with_overflows
from .svg_pictures import async_without_drawings
from .validation import is_expression
from .widget_fit import fit_warnings, inside
from .widgets import WidgetPackage, WidgetPackageError, WidgetRegistry
from .widgets.examples import example_elements, simulated_context
from .widgets.manifest import fields_with_data, is_awaiting_source
from .widgets.options import option_defaults

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .data_providers.resolver import DisplayData
    from .data_providers.shared_readings import SharedReadings
    from .quarter_turn import FrameTurn

# Runs a function with these arguments in a thread, and returns what it returns.
type RunJob = Callable[..., Coroutine[Any, Any, Any]]
# The same for a function that may never return, with its `RunLimit` as first argument.
type RunLimited = Callable[..., Coroutine[Any, Any, Any]]
# Returns an element of the Code view with what keeps it sharp after a quarter turn.
type MakeSharp = Callable[[dict[str, Any]], Coroutine[Any, Any, dict[str, Any]]]
# Returns what turns the Inklets and containers of the Code view.
type MakeTurned = Callable[[CompiledDashboard], TurnedCode]

RENDER_BUDGET_SECONDS: Final = 0.2
# How far beside the display something may be for each of its turns, and still count. Made
# smaller for the frame of a display it can get nearer: its point and its places are
# rounded down, by less than two pixels together, at half the size or more. One picture
# too many is better than a clock that stands still.
TURNED_REACH: Final = 4
# How long an Inklet may draw until it counts as one that never ends.
LATE_SECONDS: Final = 30


class DashboardCompileError(RuntimeError):
    """A semantic item could not be compiled into ODL."""


class _WidgetRunError(Exception):
    """Carry whatever a widget raised, even a `SystemExit`, out of its thread."""


@dataclass(frozen=True, slots=True)
class CompiledDashboard:
    """Renderer-ready ODL plus editor metadata."""

    elements: list[dict[str, Any]]
    # The id of the item that each of `elements` belongs to.
    element_items: list[str]
    # Where each item is before any turn.
    item_bounds: dict[str, dict[str, int]]
    warnings: list[RenderWarning]
    dependencies: Resolution
    # The text of the Code view, or empty for a picture that is not for the editor.
    yaml: str
    data_ms: float
    compile_ms: float
    # The turns of each item that is turned or in something turned, the outermost first.
    turns: dict[str, tuple[FrameTurn, ...]] = field(default_factory=dict)
    # The marked items that are shown, in drawing order. The renderer may still fail.
    touchable: tuple[Placed, ...] = ()
    example_messages: dict[str, list[dict[str, Any]]] = field(default_factory=dict)
    source_prompts: dict[str, str] = field(default_factory=dict)
    history: RecordedHistory | None = None
    # Primitives by item id whose middle the editor needs, to turn them about it.
    measured_primitives: dict[str, dict[str, Any]] = field(default_factory=dict)
    # The angle of each shown primitive that gets it from a template, 0 too.
    template_rotations: dict[str, int] = field(default_factory=dict)
    # When each Inklet goes out of date, in UTC, for those that know it.
    next_changes: dict[str, datetime] = field(default_factory=dict)
    unchecked: Unchecked = field(default_factory=Unchecked)
    # What it says about its display. Empty if nothing does, or if it is not to be sent.
    display_data: DisplayData = field(default_factory=dict)
    # Whether it is only for comparing: something, such as the time, may be old.
    is_settled: bool = False

    @property
    def next_change_at(self) -> datetime | None:
        """
        Return the first time at which an Inklet is known to go out of date.

        It is in UTC, in whole seconds, and None when no Inklet knows. The picture can
        still change earlier, for example with a state.
        """
        return min(self.next_changes.values(), default=None)


@dataclass(slots=True)
class _WidgetJob:
    """One widget instance to render, and where its data will come from."""

    placed: Placed
    package: WidgetPackage
    options: dict[str, Any]
    picks: dict[str, list[dict[str, Any]]]
    show_example: bool = False
    # Whether nothing of the home is read, so that its data is made up.
    is_simulated: bool = False
    example: list[dict[str, Any]] = field(default_factory=list)
    requests: dict[str, list[RequestKey]] = field(default_factory=dict)
    # For each pick, the requests for the entities in its fields.
    field_requests: dict[str, list[dict[str, RequestKey]]] = field(default_factory=dict)
    # Data about the display to draw instead of what was read, to compare the picture.
    settled: dict[RequestKey, Any] = field(default_factory=dict)
    # What the renderer reports, once it has drawn.
    next_change: datetime | None = None

    @property
    def awaiting_source(self) -> bool:
        """The normal drawing prompts for a first source."""
        return is_awaiting_source(self.package.manifest, self.picks)

    @property
    def requests_by_pick(self) -> dict[str, list[list[RequestKey]]]:
        """Return all requests of each pick: for itself and for its fields."""
        found = {
            key: [[request] for request in requests]
            for key, requests in self.requests.items()
        }
        for key, picks in self.field_requests.items():
            own = found.get(key, [[] for _ in picks])
            found[key] = [
                [*requests, *fields.values()]
                for requests, fields in zip(own, picks, strict=True)
            ]
        return found


def _bounds(placed: Placed, primitives: dict[str, PreparedPrimitive]) -> Box:
    """Return where an item is on the display."""
    item = placed.item
    if item["kind"] == "primitive":
        return primitives[item["id"]].box
    return frame_box(item, placed.x, placed.y)


def _on_display(placed: Placed, display: DisplayContext) -> bool:
    """Whether a nonempty frame survives the device crop, after its turns."""
    upright = frame_box(placed.item, placed.x, placed.y)
    bounds = turn_of_frames(placed.turns).box(upright)
    reach = TURNED_REACH * len(placed.turns)
    return (
        bounds.x < display.width + reach
        and bounds.right > -reach
        and bounds.y < display.height + reach
        and bounds.bottom > -reach
    )


def _next_changes(
    drawn: Iterable[_WidgetJob], resolver: DataResolver
) -> dict[str, datetime]:
    """Return when each widget or its data goes out of date, for those that know it."""
    changes: dict[str, datetime] = {}
    for job in drawn:
        if job.awaiting_source or job.is_simulated:
            continue
        reported = [
            resolver.next_change(request)
            for picks in job.requests_by_pick.values()
            for requests in picks
            for request in requests
        ]
        change = first_change([job.next_change, *reported], resolver.started_at)
        if change is not None:
            changes[job.placed.item["id"]] = change
    return changes


def _display_requests(job: _WidgetJob) -> list[RequestKey]:
    """Return the requests of an Inklet for data about the display."""
    return [
        request
        for requests in job.requests.values()
        for request in requests
        if request.is_about_display
    ]


def _display_data(jobs: dict[str, _WidgetJob], resolver: DataResolver) -> DisplayData:
    """Return what the Inklets were told about the display."""
    data: DisplayData = {}
    for item_id, job in jobs.items():
        for request in _display_requests(job):
            reading = resolver.shown_about_display(request)
            if reading is not None:
                data.setdefault(item_id, {})[request] = reading
    return data


async def _async_read_data(
    hass: HomeAssistant,
    language: str,
    jobs: dict[str, _WidgetJob],
    resolver: DataResolver,
    shown: DisplayData,
) -> None:
    """
    Read the data of all Inklets, and compare that about the display with `shown`.

    Each Inklet then draws what the display shows, except what is a reason to send. One
    that is not in `shown` gets the data as it was read.
    """
    await resolver.async_resolve(hass, language)
    for item_id in jobs.keys() & shown.keys():
        job, readings = jobs[item_id], shown[item_id]
        for request in _display_requests(job):
            if request not in readings:
                continue
            settled = resolver.settled(request, readings[request])
            if settled is not None:
                job.settled[request] = settled.value


def _own_elements(
    placed: Placed,
    primitives: dict[str, PreparedPrimitive],
    warnings: list[RenderWarning],
) -> list[dict[str, Any]]:
    """Return what a container or a primitive draws itself, if anything."""
    item = placed.item
    if item["kind"] == "container":
        if item["background"] is None:
            return []
        return [background_element(item, placed.x, placed.y)]
    primitive = primitives[item["id"]]
    warnings.extend(primitive.warnings)
    return [] if primitive.element is None else [primitive.element]


def _display_context(
    display: dict[str, Any], font_dirs: Iterable[str]
) -> DisplayContext:
    return DisplayContext(
        width=display["width"],
        height=display["height"],
        palette=display["palette"],
        background=display["background"],
        accent_color=accent_color_for_palette(display["palette"]),
        font_dirs=tuple(font_dirs),
    )


def _shown_primitives(
    placed_items: list[Placed], primitives: dict[str, PreparedPrimitive]
) -> dict[str, dict[str, Any]]:
    """Return the primitives that are drawn, by item id."""
    shown = {placed.item["id"] for placed in placed_items if not placed.hidden}
    return {
        item_id: primitive.element
        for item_id, primitive in primitives.items()
        if item_id in shown and primitive.element is not None
    }


def _measured_primitives(
    items: list[dict[str, Any]], shown: dict[str, dict[str, Any]]
) -> dict[str, dict[str, Any]]:
    """
    Return the shown primitives whose middle the editor needs.

    That is each turned one. With a turned container it is every one but the debug grid,
    because each can be moved into the container or out of it, also into an empty one.
    """
    has_turned_container = any(
        item["kind"] == "container" and item.get("rotation")
        for item in every_item(items)
    )
    return {
        item_id: element
        for item_id, element in shown.items()
        if element.get("rotation")
        or (has_turned_container and element["type"] != DEBUG_GRID)
    }


def _touchable(
    placed_items: list[Placed], widgets: Container[str], elements: Container[str]
) -> tuple[Placed, ...]:
    """
    Return the touch areas that are shown.

    `elements` are the items that have something in the picture. For a failed Inklet that
    is its placeholder, so `widgets` are those that did not fail. Only a container can be
    touched without drawing anything.
    """
    return tuple(
        placed
        for placed in placed_items
        if TOUCH in placed.item
        and not placed.hidden
        and (
            placed.item["kind"] == CONTAINER_KIND
            or (
                placed.item["id"] in elements
                and (placed.item["kind"] != "widget" or placed.item["id"] in widgets)
            )
        )
    )


def _template_rotations(
    items: list[dict[str, Any]], drawn: dict[str, dict[str, Any]]
) -> dict[str, int]:
    """Return the angle that each template gave. The `items` still have theirs."""
    return {
        item["id"]: drawn[item["id"]].get("rotation") or 0
        for item in every_item(items)
        if "rotation" in item.get("expressions", {}) and item["id"] in drawn
    }


def _marked(item_id: str, elements: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{**element, ITEM_MARK: item_id} for element in elements]


def _without_marks(
    elements: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[str]]:
    """Return the elements as the renderer gets them, and the item id of each."""
    items = [element[ITEM_MARK] for element in elements]
    plain = [
        {key: value for key, value in element.items() if key != ITEM_MARK}
        for element in elements
    ]
    return plain, items


@dataclass(frozen=True, slots=True)
class _WidgetSettings:
    """Dashboard choices applied to each Inklet's own options."""

    fonts: InstalledFonts
    time_format: str | None
    # The display that the picture is for, empty without one.
    device_id: str
    # Whether an Inklet that waits for a source shows an example.
    show_examples: bool = False
    # Whether the data of all Inklets is made up.
    is_simulated: bool = False


def _widget_settings(
    dashboard: dict[str, Any], fonts: InstalledFonts, device_id: str | None = None
) -> _WidgetSettings:
    """Return them for a picture for a display, or else for the linked one."""
    shown_on = device_id or dashboard["display"].get("deviceId") or NO_DISPLAY
    return _WidgetSettings(fonts, dashboard.get("timeFormat"), shown_on)


def _field_requests(
    job: _WidgetJob, source: dict[str, Any], resolver: DataResolver
) -> list[dict[str, RequestKey]]:
    """Register the entities in the fields of each pick that the user has set."""
    providers = fields_with_data(source)
    # Without the pick, whose attribute says nothing about the other entities.
    params = {
        provider: provider_params(job.package.manifest, provider, job.options)
        for provider in providers.values()
    }
    return [
        {
            field_key: resolver.request(provider, pick[field_key], params[provider])
            for field_key, provider in providers.items()
            if pick.get(field_key)
        }
        for pick in job.picks.get(source["key"], [])
    ]


def _plan_widget(
    placed: Placed,
    package: WidgetPackage,
    resolver: DataResolver,
    settings: _WidgetSettings,
    warnings: list[RenderWarning],
) -> _WidgetJob:
    """Register the data one widget needs."""
    item = placed.item
    widget = item["widget"]
    manifest = package.manifest
    options = {**option_defaults(manifest), **widget.get("options", {})}
    if "font" in options:
        options["font"] = settings.fonts.resolve(options["font"], item, warnings)
    # A provider can read @options.use24h too, so override it before making requests.
    if settings.time_format is not None:
        options["use24h"] = settings.time_format == "24"
    job = _WidgetJob(
        placed,
        package,
        options,
        widget.get("sources", {}),
        show_example=settings.show_examples,
        is_simulated=settings.is_simulated,
    )
    for source in manifest["sources"]:
        if fields_with_data(source):
            job.field_requests[source["key"]] = _field_requests(job, source, resolver)
        provider_name = source.get("data")
        if provider_name is None:
            continue
        job.requests[source["key"]] = [
            resolver.request(
                provider_name,
                pick["id"],
                provider_params(manifest, provider_name, options, pick),
            )
            for pick in job.picks.get(source["key"], [])
        ]
    for key, provider_name in manifest["homeData"].items():
        params = provider_params(manifest, provider_name, options)
        job.requests[key] = [resolver.request(provider_name, HOME, params)]
    for key, provider_name in manifest["displayData"].items():
        params = provider_params(manifest, provider_name, options)
        request = resolver.request_display(provider_name, settings.device_id, params)
        job.requests[key] = [request]
    return job


def _plan_widgets(
    placed_items: list[Placed],
    registry: WidgetRegistry,
    resolver: DataResolver,
    settings: _WidgetSettings,
    failures: ItemFailures,
) -> dict[str, _WidgetJob]:
    """Return a job for every visible, installed widget whose needs can be registered."""
    jobs: dict[str, _WidgetJob] = {}
    for placed in placed_items:
        item = placed.item
        if item["kind"] != "widget" or placed.hidden:
            continue
        widget = item["widget"]
        try:
            package = registry.package(widget["type"])
        except WidgetPackageError:
            failures.warnings.append(
                item_warning(
                    item, WarningCode.WIDGET_NOT_INSTALLED, widget=widget["type"]
                )
            )
            continue
        try:
            job = _plan_widget(placed, package, resolver, settings, failures.warnings)
        except Exception as err:  # noqa: BLE001 - its manifest and options can be anything
            failures.report(item, err)
            continue
        jobs[item["id"]] = job
    return jobs


def _run_widget(
    job: _WidgetJob,
    resolver: DataResolver,
    context_parts: tuple[Box, DisplayContext, str, datetime],
    registry: WidgetRegistry,
    failures: ItemFailures,
) -> tuple[list[dict[str, Any]], list[RenderWarning]]:
    """
    Render a widget in this thread; anything it raises becomes a `_WidgetRunError`.

    It has to be caught here: a `SystemExit` that leaves the thread ends the event loop,
    and with it Home Assistant, and a `StopIteration` never reaches it.
    """
    try:
        return _render_widget(job, resolver, context_parts, registry, failures)
    except BaseException as err:
        raise _WidgetRunError from err


async def _async_run_unlimited(_limit: RunLimit, job: Any, *args: Any) -> Any:
    """Run a function in a thread and wait for it, however long it takes."""
    return await asyncio.to_thread(job, *args)


async def _async_widget_elements(  # noqa: PLR0913, PLR0917
    run_limited: RunLimited,
    job: _WidgetJob | None,
    resolver: DataResolver,
    context_parts: tuple[Box, DisplayContext, str, datetime],
    registry: WidgetRegistry,
    failures: ItemFailures,
) -> list[dict[str, Any]] | None:
    """Return what a widget draws, or None when it has no job or fails with a warning."""
    if job is None:
        return None
    # Laying a widget out reads font files, so it runs off the event loop.
    item = job.placed.item
    limit = RunLimit(
        job.package.code, LATE_SECONDS, partial(failures.log_hanging, item)
    )
    try:
        rendered, found = await run_limited(
            limit, _run_widget, job, resolver, context_parts, registry, failures
        )
    except HangingRunError as err:
        failures.report_hanging(item, err)
        return None
    except _WidgetRunError as err:
        error = err if err.__cause__ is None else err.__cause__
        failures.report(item, error)
        return None
    failures.warnings.extend(found)
    drawn: list[dict[str, Any]] = rendered
    return drawn


def _placeholder_elements(
    item: dict[str, Any], frame: Box, registry: WidgetRegistry, language: str
) -> list[dict[str, Any]]:
    """Draw the frame of a widget that is not installed or that failed."""
    widget_type = item["widget"]["type"]
    if widget_type not in registry.widget_types:
        return missing_widget_elements(frame, widget_type)
    strings = registry.strings(widget_type, language)
    return failed_widget_elements(frame, item["name"], strings)


def _oldest(resolver: DataResolver, requests: list[RequestKey]) -> datetime | None:
    """Return when the oldest data of some requests was read, or None if all is new."""
    times = (resolver.old_since(request) for request in requests)
    return min((time for time in times if time is not None), default=None)


def _with_real_data(
    context: WidgetContext, job: _WidgetJob, resolver: DataResolver
) -> WidgetContext:
    """Return the context with what the providers found for a widget."""
    return replace(
        context,
        data={
            key: [
                job.settled.get(request, resolver.value(request))
                for request in requests
            ]
            for key, requests in job.requests.items()
        },
        old_data={
            key: [_oldest(resolver, requests) for requests in picks]
            for key, picks in job.requests_by_pick.items()
        },
        field_data={
            key: [
                {name: resolver.value(request) for name, request in fields.items()}
                for fields in picks
            ]
            for key, picks in job.field_requests.items()
        },
    )


def _render_widget(
    job: _WidgetJob,
    resolver: DataResolver,
    context_parts: tuple[Box, DisplayContext, str, datetime],
    registry: WidgetRegistry,
    failures: ItemFailures,
) -> tuple[list[dict[str, Any]], list[RenderWarning]]:
    """Return what a widget draws inside its frame, and the warnings about it."""
    frame, display, language, now = context_parts
    item = job.placed.item
    box = frame.inset(item.get("layout", {}).get("padding", 0))
    context = WidgetContext(
        instance_id=item["id"],
        box=box,
        display=display,
        language=language,
        options=job.options,
        sources=job.picks,
        data={},
        now=now,
        strings=registry.strings(item["widget"]["type"], language),
    )
    context = (
        simulated_context(job.package, context, registry)
        if job.is_simulated
        else _with_real_data(context, job, resolver)
    )
    started = monotonic()
    rendered, overflows = render_with_overflows(job.package.renderer, context)
    slow = monotonic() - started > RENDER_BUDGET_SECONDS
    elements = checked_elements(rendered)
    warnings: list[RenderWarning] = []
    if slow:
        budget_ms = round(RENDER_BUDGET_SECONDS * 1000)
        warnings.append(item_warning(item, WarningCode.WIDGET_SLOW, budget=budget_ms))
    minimum = job.package.manifest["layout"]["minSize"]
    warnings.extend(fit_warnings(item, minimum, box, elements, overflows))
    if job.show_example and job.awaiting_source:
        job.example = example_elements(job.package, context, registry)
    visible = with_exact_text(element for element in elements if inside(box, element))
    has_own_data = not (job.awaiting_source or job.is_simulated)
    if job.package.next_change is not None and has_own_data:
        job.next_change = ask_next_change(
            partial(job.package.next_change, context),
            partial(failures.log_next_change, item),
        )
    return visible, warnings


async def _async_code(  # noqa: PLR0913, PLR0917
    written: list[dict[str, Any]],
    widget_elements: dict[str, list[dict[str, Any]]],
    primitives: dict[str, PreparedPrimitive],
    arrangement: Arrangement,
    sharp: MakeSharp | None,
    turned: TurnedCode | None,
    exchange: Callable[..., Coroutine[Any, Any, list[dict[str, Any]]]] | None,
) -> str:
    """Return the text of the Code view."""
    elements = await async_raw_elements(
        flatten_items(arrangement.place(written)),
        widget_elements,
        primitives,
        arrangement.primitives.keys(),
        turned,
    )
    if exchange is not None:
        # The picture itself has told already what cannot be drawn.
        elements = await exchange(elements, warnings=[])
    if sharp is not None:
        elements = [
            element if _is_changing(element) else await sharp(element)
            for element in elements
        ]
    # In a thread, because the text of a picture inside the dashboard can be long.
    text_of_elements: str = await asyncio.to_thread(
        yaml.safe_dump, elements, sort_keys=False, allow_unicode=True
    )
    return text_of_elements


def _is_changing(element: dict[str, Any]) -> bool:
    """Whether a template decides more than whether an element is shown."""
    return any(is_expression(element[key]) for key in element.keys() - {"visible"})


async def _async_arrange(
    items: list[dict[str, Any]],
    registry: WidgetRegistry,
    display: DisplayContext,
    run_job: RunJob,
) -> Arrangement:
    """Calculate the automatic layouts of a dashboard, if it has any."""
    if not has_automatic_containers(items):
        return Arrangement()
    try:
        arrangement: Arrangement = await run_job(arrange, items, registry, display)
    except LayoutError as err:
        raise DashboardCompileError(str(err)) from err
    return arrangement


def _place_items(
    items: list[dict[str, Any]], arrangement: Arrangement, jobs: dict[str, _WidgetJob]
) -> list[Placed]:
    """Flatten the items where they are drawn, and tell the widgets about their frames."""
    placed_items = flatten_items(arrangement.place(items))
    for placed in placed_items:
        if job := jobs.get(placed.item["id"]):
            job.placed = placed
    return placed_items


async def _async_primitives(
    placed_items: list[Placed],
    arrangement: Arrangement,
    display: DisplayContext,
    run_job: RunJob,
) -> dict[str, PreparedPrimitive]:
    """Return how each primitive is drawn, by item id."""
    absolute = [
        placed
        for placed in placed_items
        if placed.item["kind"] == "primitive"
        and placed.item["id"] not in arrangement.primitives
    ]
    if not absolute:
        return arrangement.primitives
    prepared: dict[str, PreparedPrimitive] = await run_job(
        prepare_primitives, absolute, (display.width, display.height)
    )
    return prepared | arrangement.primitives


def _skip_drawing(
    placed: Placed, bounds: Box, arrangement: Arrangement, failures: ItemFailures
) -> bool:
    """Keep selection bounds for hidden, failed and empty items."""
    item = placed.item
    if (error := arrangement.failures.get(item["id"])) is not None:
        failures.report(item, error)
        return True
    return placed.hidden or (item["kind"] == "widget" and bounds.is_empty)


@dataclass(frozen=True, slots=True)
class _Inputs:
    """The items of a dashboard with the values and fonts they have now."""

    # What is drawn.
    items: list[dict[str, Any]]
    # As the user wrote them, but with the values of entities if they may be read.
    written: list[dict[str, Any]]
    resolution: Resolution
    installed: InstalledFonts


async def _async_with_values_of_home(
    hass: HomeAssistant, dashboard: dict[str, Any]
) -> tuple[list[dict[str, Any]], Resolution]:
    """Return the items with the values of entities, and also with those of templates."""
    display_value = dashboard["display"]
    bound = bound_values(hass, dashboard["items"], dashboard["language"])
    resolution = Resolution(items=bound.items)
    if has_expressions(bound.items):
        resolution = await async_resolve_expressions(
            hass,
            bound.items,
            display_value["width"],
            display_value["height"],
        )
    note_bound_values(resolution, bound)
    return bound.items, resolution


async def _async_inputs(
    hass: HomeAssistant,
    dashboard: dict[str, Any],
    warnings: list[RenderWarning],
    access: Access = Access.FULL,
) -> _Inputs:
    """Resolve bindings, templates and fonts before collecting requests for data."""
    if access.reads_home:
        written, resolution = await _async_with_values_of_home(hass, dashboard)
    else:
        written = dashboard["items"]
        resolution = without_values_of_home(hass, written)
    warnings.extend(resolution.warnings)
    installed = await InstalledFonts.for_items(hass, resolution.items)
    items = with_installed_fonts(resolution.items, installed, warnings)
    return _Inputs(items, written, resolution, installed)


async def async_free_container(
    hass: HomeAssistant,
    dashboard: dict[str, Any],
    container: dict[str, Any],
    registry: WidgetRegistry,
    run_job: RunJob,
) -> FreedContainer:
    """
    Return a container of a valid dashboard with its elements where they are now.

    Only fonts and templates decide that, so no data is loaded and nothing is stored.
    `run_job` runs the calculation, which also draws every text and icon in it.
    """
    inputs = await _async_inputs(hass, dashboard, [])
    display = _display_context(dashboard["display"], ())
    try:
        freed: FreedContainer = await run_job(
            free_container, container, inputs.items, registry, display
        )
    except LayoutError as err:
        raise DashboardCompileError(str(err)) from err
    return freed


async def async_convert_widget(  # noqa: PLR0913
    hass: HomeAssistant,
    dashboard: dict[str, Any],
    item: dict[str, Any],
    registry: WidgetRegistry,
    type_names: Mapping[str, str],
    *,
    run_job: RunJob,
    run_limited: RunLimited,
) -> dict[str, Any]:
    """
    Return the group of elements that looks like an Inklet of a valid dashboard now.

    The Inklet is compiled as for a picture, always with real data. Nothing is stored.
    Raises `ConversionError` when it cannot look the same, and `DashboardCompileError`
    when it cannot be drawn.
    """
    check_template(item)
    warnings: list[RenderWarning] = []
    inputs = await _async_inputs(hass, dashboard, warnings)
    items = inputs.items
    failures = ItemFailures(registry.failure_log, dashboard.get("id"), warnings)
    resolver = DataResolver(
        registry.providers, registry.last_data, registry.failure_log
    )
    display = _display_context(dashboard["display"], font_directories(hass))
    arrangement = await _async_arrange(items, registry, display, run_job)
    placed = _shown_widget(item, items, arrangement)
    if item["widget"]["type"] not in registry.widget_types:
        raise ConversionError(NOTHING, "its widget is not installed", item)
    settings = _widget_settings(dashboard, inputs.installed)
    job = _plan_widgets([placed], registry, resolver, settings, failures).get(
        item["id"]
    )
    if job is not None and job.awaiting_source:
        raise ConversionError(NO_SOURCES, "it has no sources yet", item)
    await resolver.async_resolve(hass, dashboard["language"])
    if job is not None and (gone := _sources_gone(hass, job, resolver)):
        names = ", ".join(gone)
        message = f"Home Assistant does not have {names}"
        raise ConversionError(NO_SOURCES, message, item, sources=names)
    bounds = _bounds(placed, {})
    drawn = await _async_widget_elements(
        run_limited,
        job,
        resolver,
        (bounds, display, dashboard["language"], dt_util.now()),
        registry,
        failures,
    )
    if drawn is None:
        reason = warnings[-1].details["message"]
        raise DashboardCompileError(f"{item['name']}: {reason}")
    frame = Box(**placed.item["frame"])
    widget = DrawnWidget(item, bounds, frame, drawn, items, arrangement)
    try:
        group: dict[str, Any] = await run_job(
            converted_widget, widget, registry, display, type_names
        )
    except (LayoutError, UndrawableElementsError) as err:
        raise DashboardCompileError(f"{item['name']}: {err}") from err
    return group


def _sources_gone(
    hass: HomeAssistant, job: _WidgetJob, resolver: DataResolver
) -> list[str]:
    """Return the chosen sources of an Inklet that do not exist, each one once."""
    gone: dict[str, None] = {}
    for source in job.package.manifest["sources"]:
        picks = [pick["id"] for pick in job.picks.get(source["key"], [])]
        if "entity" in source["selector"]:
            gone |= dict.fromkeys(pick for pick in picks if not hass.states.get(pick))
        # Those of the entities in the fields of a pick too.
        for requests in job.requests_by_pick.get(source["key"], []):
            gone |= dict.fromkeys(
                key[1] for key in requests if resolver.is_missing(key)
            )
    return list(gone)


def _shown_widget(
    item: dict[str, Any], items: list[dict[str, Any]], arrangement: Arrangement
) -> Placed:
    """Return where an Inklet is, or refuse one that is not drawn."""
    if (error := arrangement.failures.get(item["id"])) is not None:
        raise DashboardCompileError(f"{item['name']}: {error}") from error
    for placed in flatten_items(arrangement.place(items)):
        if placed.item["id"] == item["id"] and not placed.hidden:
            if _bounds(placed, {}).is_empty:
                break
            return placed
    raise ConversionError(NOTHING, "it is not shown now", item)


async def _async_load_contents(  # noqa: PLR0913, PLR0917
    hass: HomeAssistant,
    elements: list[dict[str, Any]],
    gate: PictureGate,
    dependencies: Resolution,
    warnings: list[RenderWarning],
    log: FailureLog,
    access: Access,
    language: str,
) -> tuple[list[dict[str, Any]], RecordedHistory | None]:
    """
    Load the pictures and the history that elements show, and note their entities.

    An element without its content is left out. It can come back once its entity
    changes, so that one is a dependency too. Without `access` to the home no element
    has a picture any more, and the values of plots are made up.
    """
    elements = await gate.async_pass(elements)
    if not access.reads_home:
        return with_example_history(elements)
    dependencies.entities |= plot_entities(elements) | image_entities(elements)
    elements = await async_without_drawings(hass, elements, language, warnings)
    loaded = await async_load_images(hass, elements, warnings)
    return await async_prefetch_history(hass, loaded, warnings, log)


async def _async_passed_messages(
    hass: HomeAssistant,
    language: str,
    gate: PictureGate,
    messages: dict[str, list[dict[str, Any]]],
) -> dict[str, list[dict[str, Any]]]:
    """
    Return the messages behind the examples without pictures that may not be loaded.

    They take the place of an example that the renderer cannot draw. All are loaded
    together, so that an address that does not answer is waited for only once.
    """
    marked = [part for item in messages.items() for part in _marked(*item)]
    elements = await gate.async_pass(marked)
    # Hardly ever is one drawn, so a picture that fails in it is no warning.
    elements = await async_without_drawings(hass, elements, language, [])
    loaded = await async_load_images(hass, elements, [])
    passed: dict[str, list[dict[str, Any]]] = {item_id: [] for item_id in messages}
    for element, item_id in zip(*_without_marks(loaded), strict=True):
        passed[item_id].append(element)
    return passed


async def async_compile_dashboard(  # noqa: PLR0913 - independent editor outputs
    hass: HomeAssistant,
    dashboard: dict[str, Any],
    registry: WidgetRegistry,
    *,
    with_code: bool = True,
    sharp: MakeSharp | None = None,
    turned: MakeTurned | None = None,
    examples: bool = False,
    run_job: RunJob = asyncio.to_thread,
    run_limited: RunLimited = _async_run_unlimited,
    device_id: str | None = None,
    shared: SharedReadings | None = None,
    shown: DisplayData | None = None,
    access: Access = Access.FULL,
) -> CompiledDashboard:
    """
    Resolve declared data once, then compile every item in z-order.

    Without `with_code` the text of the Code view is left out. Writing it can take a
    quarter of the time of a picture, and only the editor shows it. `sharp` gives its
    turned elements the point that they turn about in the picture. Without `turned`
    it shows turned Inklets and containers upright.

    `run_job` runs each calculation in a thread, one job for the layouts and one for the
    primitives. `run_limited` does it for each Inklet, which is code that may never
    return. So other pictures get their turn between the Inklets of this one.

    `displayData` is about the display `device_id`, or else about the linked one. With
    `shared` the picture shows the same time and data as others of the same dashboard.
    With `shown`, the data in the picture that the display has, it only differs from that
    one if there is a reason to send it.

    `access` says what may be read. `unchecked` of the result names what was left out.
    After a check, `Access.NOTHING`, neither it nor the warnings, bounds and dependencies
    depend on the home.
    """
    started = monotonic()
    warnings: list[RenderWarning] = []
    inputs = await _async_inputs(hass, dashboard, warnings, access)
    items, resolution = inputs.items, inputs.resolution
    resolver = DataResolver(
        registry.providers, registry.last_data, registry.failure_log, shared
    )
    failures = ItemFailures.of_drawing(
        registry.failure_log,
        dashboard.get("id"),
        warnings,
        is_check=not access.reads_home,
    )
    jobs = _plan_widgets(
        flatten_items(items),
        registry,
        resolver,
        replace(
            _widget_settings(dashboard, inputs.installed, device_id),
            show_examples=examples and access.reads_home,
            is_simulated=not access.reads_home,
        ),
        failures,
    )
    if access.reads_home:
        await _async_read_data(hass, dashboard["language"], jobs, resolver, shown or {})
    warnings.extend(resolver.warnings)
    resolution.entities |= resolver.source_ids
    data_done = monotonic()
    # Only widgets lay text out by font name; most dashboards never need the folder.
    display = _display_context(
        dashboard["display"], font_directories(hass) if jobs else ()
    )
    arrangement = await _async_arrange(items, registry, display, run_job)
    warnings.extend(arrangement.warnings)
    placed_items = _place_items(items, arrangement, jobs)
    primitives = await _async_primitives(placed_items, arrangement, display, run_job)
    elements: list[dict[str, Any]] = []
    widget_elements: dict[str, list[dict[str, Any]]] = {}
    example_messages: dict[str, list[dict[str, Any]]] = {}
    item_bounds: dict[str, dict[str, int]] = {}
    now = dt_util.now() if shared is None else shared.now
    for placed in placed_items:
        item = placed.item
        try:
            bounds = _bounds(placed, primitives)
            item_bounds[item["id"]] = bounds.as_dict()
            if _skip_drawing(placed, bounds, arrangement, failures):
                continue
            if item["kind"] != "widget":
                elements.extend(
                    _marked(item["id"], _own_elements(placed, primitives, warnings))
                )
                continue
            job = jobs.get(item["id"])
            rendered = await _async_widget_elements(
                run_limited,
                job,
                resolver,
                (bounds, display, dashboard["language"], now),
                registry,
                failures,
            )
            if rendered is None:
                rendered = await run_job(
                    _placeholder_elements, item, bounds, registry, dashboard["language"]
                )
            else:
                widget_elements[item["id"]] = rendered
                if job is not None and job.example:
                    example_messages[item["id"]] = rendered
                    rendered = job.example
            elements.extend(_marked(item["id"], rendered))
        except (KeyError, TypeError, ValueError) as err:
            raise DashboardCompileError(f"Item {item['id']}: {err}") from err
    gate = PictureGate(access, dashboard["language"], run_job)
    elements, history = await _async_load_contents(
        hass,
        elements,
        gate,
        resolution,
        warnings,
        registry.failure_log,
        access,
        dashboard["language"],
    )
    elements, element_items = _without_marks(elements)
    shown_primitives = _shown_primitives(placed_items, primitives)
    compiled_done = monotonic()
    compiled = CompiledDashboard(
        elements=elements,
        element_items=element_items,
        example_messages=await _async_passed_messages(
            hass, dashboard["language"], gate, example_messages
        ),
        source_prompts={
            item_id: jobs[item_id].placed.item["name"]
            for item_id, drawn in widget_elements.items()
            if drawn
            and jobs[item_id].awaiting_source
            and _on_display(jobs[item_id].placed, display)
        },
        item_bounds=item_bounds,
        turns={
            placed.item["id"]: placed.turns for placed in placed_items if placed.turns
        },
        touchable=_touchable(placed_items, widget_elements, set(element_items)),
        warnings=warnings,
        dependencies=resolution,
        yaml="",
        data_ms=round((data_done - started) * 1000, 2),
        compile_ms=round((compiled_done - data_done) * 1000, 2),
        history=history,
        measured_primitives=_measured_primitives(items, shown_primitives),
        template_rotations=_template_rotations(dashboard["items"], shown_primitives),
        next_changes=_next_changes(
            [
                jobs[item_id]
                for item_id in widget_elements
                # A picture or a plot that could not be read is left out by now.
                if item_id in element_items
                and _on_display(jobs[item_id].placed, display)
            ],
            resolver,
        ),
        unchecked=Unchecked(resolution.unchecked, gate.unloaded),
        # Only what is drawn for a display that it is sent to has readings to share.
        display_data={} if shared is None else _display_data(jobs, resolver),
        is_settled=any(job.settled for job in jobs.values()),
    )
    return (
        replace(
            compiled,
            yaml=await _async_code(
                inputs.written,
                widget_elements,
                primitives,
                arrangement,
                sharp,
                turned(compiled) if turned and compiled.turns else None,
                partial(async_without_drawings, hass, language=dashboard["language"])
                if access.reads_home
                else None,
            ),
        )
        if with_code
        else compiled
    )
