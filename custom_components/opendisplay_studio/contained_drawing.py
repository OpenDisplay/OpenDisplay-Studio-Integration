"""
Draw a dashboard even when the ODL renderer rejects one of its elements.

The renderer stops at the first element it cannot draw. The item of that element is
replaced, and the rest is drawn again: an Inklet gets a placeholder, because a part that
is silently missing would mislead, and any other item is left out. The preview, the
Media Source and sending all draw through here.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Final, Protocol

from .debug_grid import DEBUG_GRID, expand_debug_grids
from .fit_elements import fitted
from .flatten import Placed, flatten_items, translate_elements
from .item_failures import ItemFailures, error_text
from .odl import Box
from .pivots import async_sharp
from .placeholders import failed_widget_elements
from .render_warnings import RenderWarning, WarningCode, item_warning
from .rendering import OdlElementError, OdlRenderResult
from .turned_items import TurnedItems

if TYPE_CHECKING:
    from collections.abc import Iterable

    from .compiler import CompiledDashboard, RunJob
    from .margins import Fit
    from .pivots import MeasureInk
    from .widgets import WidgetRegistry

# An element and the id of the item that it belongs to.
type Part = tuple[str, dict[str, Any]]

# No item has an empty id, so this is none of the dashboard.
MARK_ID: Final = ""

# They are about a content that is not in the picture any more.
WARNINGS_ABOUT_CONTENT: Final = frozenset(
    {
        WarningCode.CONTENT_OVERFLOW,
        WarningCode.BELOW_MINIMUM_SIZE,
        WarningCode.TEXT_OVERFLOW,
        WarningCode.ELEMENTS_DROPPED,
        WarningCode.WIDGET_SLOW,
    }
)


class Draw(Protocol):
    """Draw elements, with everything else about the picture already given."""

    async def __call__(
        self, *, elements: list[dict[str, Any]], dithering: list[bool | None]
    ) -> OdlRenderResult:
        """Return the picture. `dithering` says for each element if it has dots."""


class ContainedDrawing:
    """The elements of a dashboard, each with the item that it belongs to."""

    def __init__(  # noqa: PLR0913
        self,
        dashboard: dict[str, Any],
        compiled: CompiledDashboard,
        registry: WidgetRegistry,
        margin: int,
        run_job: RunJob,
        *,
        measure: MeasureInk,
        fit: Fit | None = None,
        mark: Iterable[dict[str, Any]] = (),
        is_check: bool = False,
    ) -> None:
        """
        Prepare the elements for a picture with a margin around the display.

        `run_job` runs the drawing of a placeholder, and `measure` finds the ink of an
        element in the picture with its margin. With a `fit` the elements are made
        smaller for the frame of the display. The elements of a `mark` lie above
        everything else and belong to no item. With `is_check` the warnings tell nothing
        about the home.
        """
        display = dashboard["display"]
        self._size = (display["width"], display["height"])
        self._language = dashboard["language"]
        self._placed: dict[str, Placed] = {
            placed.item["id"]: placed for placed in flatten_items(dashboard["items"])
        }
        self.source_prompts = compiled.source_prompts.copy()
        self.example_messages = compiled.example_messages.copy()
        self.next_changes = compiled.next_changes.copy()
        self._bounds = compiled.item_bounds
        self._registry = registry
        self._margin = margin
        self._run_job = run_job
        self._measure = measure
        self._fit = fit
        self.turned = TurnedItems(compiled, self._size, margin, fit, measure)
        self._own_turned = {
            placed.item["id"]
            for placed in compiled.touchable
            if compiled.measured_primitives.get(placed.item["id"], {}).get("rotation")
        }
        # Where the touch areas among the primitives with a turn of their own are seen.
        self.seen_boxes: dict[str, Box] = {}
        # The items that the renderer could not draw.
        self.replaced: set[str] = set()
        self._compiled_parts = [
            *zip(compiled.element_items, compiled.elements, strict=True),
            *((MARK_ID, element) for element in mark),
        ]
        self._parts: list[Part] = []
        self.warnings: list[RenderWarning] = list(compiled.warnings)
        self._failures = ItemFailures.of_drawing(
            registry.failure_log,
            dashboard.get("id"),
            self.warnings,
            is_check=is_check,
        )

    async def async_draw(self, draw: Draw) -> OdlRenderResult:
        """Draw until nothing fails; every failure replaces or removes one item."""
        self._parts = await self._async_placed(self._compiled_parts)
        while True:
            try:
                picture = await draw(
                    elements=[element for _, element in self._parts],
                    dithering=[self._dithers(*part) for part in self._parts],
                )
            except OdlElementError as err:
                if err.index >= len(self._parts):
                    raise
                await self._async_contain(self._parts[err.index][0], err.reason)
            else:
                self._warn_of_low_contrast(picture.low_contrast)
                return picture

    def _warn_of_low_contrast(self, found: dict[int, WarningCode]) -> None:
        """Warn once about each item, of the worst that is in it."""
        codes: dict[str, WarningCode] = {}
        for position, code in found.items():
            item_id = self._parts[position][0]
            # The mark of a low battery is none of the dashboard.
            if item_id != MARK_ID and codes.get(item_id) != WarningCode.TEXT_INVISIBLE:
                codes[item_id] = code
        for item_id, code in codes.items():
            item = self._placed[item_id].item
            is_inklet = {"isInklet": True} if item["kind"] == "widget" else {}
            self.warnings.append(item_warning(item, code, None, **is_inklet))

    def _dithers(self, item_id: str, element: dict[str, Any]) -> bool | None:
        if item_id == MARK_ID:
            return None
        return self._placed[item_id].dithers(element)

    async def _async_placed(self, parts: list[Part]) -> list[Part]:
        """Return the elements as they are drawn, in the coordinates of the picture."""
        # A debug grid shows places of the display, so it is not turned with its item.
        explicit = [
            (item_id, element["type"] != DEBUG_GRID, drawn)
            for item_id, element in parts
            for drawn in expand_debug_grids([element], *self._size)
        ]
        elements = [element for _, _, element in explicit]
        if self._fit is not None:
            elements = await self._run_job(fitted, elements, self._fit)
        moved = translate_elements(elements, self._margin, self._margin)
        # The renderer turns what it draws of an element now, so it is measured last.
        return [
            (item_id, await self._async_turned(item_id, element, can_turn=can_turn))
            for (item_id, can_turn, _), element in zip(explicit, moved, strict=True)
        ]

    async def _async_turned(
        self, item_id: str, element: dict[str, Any], *, can_turn: bool
    ) -> dict[str, Any]:
        """Return an element as the renderer gets it, and note where it is touched."""
        drawn = (
            await self.turned.async_turned(item_id, element)
            if can_turn and item_id in self.turned
            else await async_sharp(element, self._measure)
        )
        if item_id in self._own_turned:
            box = Box(**self._bounds[item_id])
            seen = await self.turned.async_seen_box(box, element, drawn)
            self.seen_boxes[item_id] = seen
        return drawn

    async def _async_contain(self, item_id: str, error: BaseException) -> None:
        if item_id == MARK_ID:
            self._drop_mark(error)
            return
        item = self._placed[item_id].item
        placeholder: list[dict[str, Any]] = []
        if item_id in self.example_messages:
            placeholder = self.example_messages.pop(item_id)
        elif item_id not in self.replaced:
            self.source_prompts.pop(item_id, None)
            self.next_changes.pop(item_id, None)
            self.replaced.add(item_id)
            self.warnings[:] = [
                warning
                for warning in self.warnings
                if warning.item_id != item_id
                or warning.code not in WARNINGS_ABOUT_CONTENT
            ]
            self._failures.report(item, error)
            placeholder = await self._async_placeholder(item)
        position = next(
            index for index, (owner, _) in enumerate(self._parts) if owner == item_id
        )
        rest = [part for part in self._parts if part[0] != item_id]
        # Everything before the first element of the item belongs to other items.
        rest[position:position] = await self._async_placed(
            [(item_id, element) for element in placeholder]
        )
        self._parts = rest

    def _drop_mark(self, error: BaseException) -> None:
        """Draw without the mark. It may never cost the dashboard."""
        self._parts = [part for part in self._parts if part[0] != MARK_ID]
        self._registry.failure_log.write_once(
            (MARK_ID,), "draw the mark of a low battery", error_text(error), error
        )

    async def _async_placeholder(self, item: dict[str, Any]) -> list[dict[str, Any]]:
        """Return what takes the place of an Inklet; other items have no placeholder."""
        if item["kind"] != "widget":
            return []
        widget_type = item["widget"]["type"]
        if widget_type not in self._registry.widget_types:
            return []
        placeholder: list[dict[str, Any]] = await self._run_job(
            failed_widget_elements,
            Box(**self._bounds[item["id"]]),
            item["name"],
            self._registry.strings(widget_type, self._language),
        )
        return placeholder
