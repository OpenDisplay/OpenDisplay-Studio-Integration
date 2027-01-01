"""The Code view: the flat ODL a dashboard compiles to, with templates left in."""

from __future__ import annotations

from collections.abc import Collection, Mapping
from typing import TYPE_CHECKING, Any, Final

from .debug_grid import DEBUG_GRID
from .flatten import Placed, background_element, shift_primitive
from .prepared_primitives import PreparedPrimitive
from .primitives import DEFAULT_PRIMITIVES
from .turned_items import TurnedItems
from .validation import single_expression_body

if TYPE_CHECKING:
    from .compiler import CompiledDashboard
    from .pivots import MeasureInk
    from .quarter_turn import Size

type Element = dict[str, Any]

IMAGE: Final = "dlimg"


def _shifted_template(template: str, offset: int) -> str:
    """Add a container's offset to a position template so it stays absolute."""
    body = single_expression_body(template)
    if body is None or offset == 0:
        return template
    sign = "+" if offset > 0 else "-"
    return f"{{{{ ({body}) | float(0) {sign} {abs(offset)} }}}}"


def _visible(placed: Placed, template: str | None) -> str | None:
    """Combine the item's own `visible` template with those of its containers."""
    if not placed.conditions:
        return template
    own = single_expression_body(template) if template else None
    bodies = (*placed.conditions, *((own,) if own else ()))
    return "{{ " + " and ".join(f"({body})" for body in bodies) + " }}"


def _primitive_element(placed: Placed, prepared: PreparedPrimitive) -> Element:
    item = placed.item
    element = shift_primitive(item["primitive"], placed.x, placed.y)
    axes = {
        field["key"]: field["axis"]
        for field in DEFAULT_PRIMITIVES.definition(element["type"])["fields"]
        if field["shape"] == "coordinate"
    }
    for key, template in item.get("expressions", {}).items():
        if key in axes:
            offset = placed.x if axes[key] == "x" else placed.y
            element[key] = _shifted_template(template, offset)
        elif key != "visible":
            element[key] = template
    if prepared.element is None:
        return element
    if prepared.element.get("exact_layout"):
        # The renderer draws some texts only with its exact text layout.
        element["exact_layout"] = True
    return element | {key: prepared.element[key] for key in prepared.frame_fields}


def _drawn_element(
    item: dict[str, Any], prepared: PreparedPrimitive, *, is_turned: bool
) -> tuple[list[Element], Element]:
    """
    Return a primitive as it is drawn, and the templates that it keeps.

    These are all but those of what its frame decided, and of the place and the angle of
    something turned. Without pixels in its frame there is no element.
    """
    if prepared.element is None:
        return [], {}
    decided = prepared.frame_fields
    if is_turned:
        primitive_type = prepared.element["type"]
        decided |= DEFAULT_PRIMITIVES.coordinate_keys(primitive_type)
        decided |= {"points", "rotation"}
    templates = {
        key: template
        for key, template in item.get("expressions", {}).items()
        if key != "visible" and key not in decided
    }
    return [prepared.element], templates


class TurnedCode:
    """The turned items in the picture of the display alone, for its Code view."""

    def __init__(
        self, compiled: CompiledDashboard, size: Size, measure: MeasureInk
    ) -> None:
        """Take what is drawn, and what finds ink in a picture of this `size`."""
        self._items = TurnedItems(compiled, size, 0, None, measure)
        # They are loaded for the display already.
        self._pictures: dict[str, list[Element]] = {}
        for item_id, element in zip(
            compiled.element_items, compiled.elements, strict=True
        ):
            if element["type"] == IMAGE and item_id in self._items:
                self._pictures.setdefault(item_id, []).append(element)

    def turns(self, item: dict[str, Any]) -> bool:
        """Whether an item is turned, or in something turned."""
        # A debug grid shows places of the display.
        is_grid = (
            item["kind"] == "primitive" and item["primitive"]["type"] == DEBUG_GRID
        )
        return item["id"] in self._items and not is_grid

    async def async_turned(
        self, item_id: str, elements: list[Element]
    ) -> list[Element]:
        """Return the elements of an item with its turns and their own."""
        images = [element for element in elements if element["type"] == IMAGE]
        pictures = self._pictures.get(item_id, [])
        if len(pictures) != len(images):
            # One could not be loaded, and nobody knows which. None is loaded again.
            pictures = [{**image, "url": ""} for image in images]
        loaded = iter(pictures)
        return [
            element
            if element["type"] == DEBUG_GRID
            else await self._items.async_turned(
                item_id, element, next(loaded) if element["type"] == IMAGE else None
            )
            for element in elements
        ]


async def async_raw_elements(
    placed_items: list[Placed],
    widget_elements: dict[str, list[Element]],
    primitives: Mapping[str, PreparedPrimitive],
    arranged: Collection[str],
    turned: TurnedCode | None,
) -> list[Element]:
    """
    Return the elements of every visible item, expressions kept as written.

    `primitives` says how each one is drawn. That is shown for those whose ids are in
    `arranged`, which automatic containers placed, and for what is `turned`.
    """
    elements: list[Element] = []
    for placed in placed_items:
        item = placed.item
        if placed.hidden:
            continue
        is_turned = turned is not None and turned.turns(item)
        templates: Element = {}
        if item["kind"] == "container":
            drawn = (
                [background_element(item, placed.x, placed.y)]
                if item["background"] is not None
                else []
            )
        elif item["kind"] == "widget":
            drawn = [dict(element) for element in widget_elements.get(item["id"], [])]
        elif is_turned or item["id"] in arranged:
            prepared = primitives[item["id"]]
            drawn, templates = _drawn_element(item, prepared, is_turned=is_turned)
        else:
            drawn = [_primitive_element(placed, primitives[item["id"]])]
        if turned is not None and is_turned:
            drawn = await turned.async_turned(item["id"], drawn)
        visible = _visible(placed, item.get("expressions", {}).get("visible"))
        shown = {"visible": visible} if visible else {}
        elements.extend(
            DEFAULT_PRIMITIVES.without_studio_fields({**element, **templates}) | shown
            for element in drawn
        )
    return elements
