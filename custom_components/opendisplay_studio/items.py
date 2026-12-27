"""Validation of the item tree: widgets, primitives and containers."""

from __future__ import annotations

from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from copy import deepcopy
from dataclasses import dataclass, field
from typing import Any, Final

import voluptuous as vol

from .bindings import (
    BINDINGS,
    VISIBLE,
    BindableField,
    bindable_fields,
    validate_bindings,
)
from .const import DITHERING, DITHERING_CHOICES
from .display_fill import FULL_SIDES
from .layout_rules import LAYOUT_RULES, layout_mode, validate_layout_rules
from .primitives import PrimitiveRegistry
from .strangers_text import is_printable
from .validation import (
    MAX_EMBEDDED_LENGTH,
    MAX_ID_LENGTH,
    DashboardValidationError,
    boolean,
    box,
    check_nesting,
    color,
    expression,
    fail,
    integer,
    is_data_address,
    reach,
    rotation,
    single_expression_body,
    size_limit,
    string,
)
from .widgets import WidgetPackage, WidgetRegistry
from .widgets.manifest import MAX_VERSION_LENGTH, SIZE_SCHEMA
from .widgets.migrations import (
    ConversionKey,
    Migration,
    MigrationFailedError,
    WidgetConfig,
    is_newer,
    migrations_since,
)
from .widgets.options import normalize_options, normalize_sources

MAX_ITEMS: Final = 256
MAX_DEPTH: Final = 8
MAX_NAME_LENGTH: Final = 100
MAX_WIDGET_PADDING: Final = 128
MAX_BACKGROUND_OUTLINE: Final = 32
MAX_BACKGROUND_RADIUS: Final = 256
MAX_TOUCH_AREAS: Final = 50
MAX_TOUCH_NAME_LENGTH: Final = 50
CONTAINER_KIND: Final = "container"
TOUCH: Final = "touch"
# The types of event for a swipe, by the direction in which the finger moves.
SWIPES: Final = ("swipe_left", "swipe_right", "swipe_up", "swipe_down")
# A tap is told by the name of its area. These say something else in the same place.
RESERVED_TOUCH_NAMES: Final = frozenset({*SWIPES, "unknown", "unavailable"})
ROTATION: Final = "rotation"
# The grid covers the whole display, so a second one would only draw over the first.
DEBUG_GRID: Final = "debug_grid"
# Every kind of item can be shown or hidden by a template.
ITEM_EXPRESSIONS: Final = frozenset({VISIBLE})
# How an error ends about what only an absolute container can place.
PLACEMENT_ADVICE: Final = (
    "cannot be used directly in an automatic container; put it in an absolute "
    "container there"
)


@dataclass
class _Walk:
    """What one pass over the tree needs to remember."""

    registry: WidgetRegistry
    primitives: PrimitiveRegistry
    width: int
    height: int
    ids: set[str] = field(default_factory=set)
    used_names: set[str] = field(default_factory=set)
    has_debug_grid: bool = False
    touch_areas: int = 0
    # The characters of the pictures inside the dashboard so far.
    embedded_length: int = 0


@dataclass(frozen=True, slots=True)
class _Place:
    """Where in the tree an item is."""

    # What an error calls the item.
    label: str
    depth: int = 1
    # The `display` of the automatic container right around it.
    parent_mode: str | None = None

    @property
    def relative(self) -> bool:
        """Return whether its coordinates are relative to a container."""
        return self.depth > 1


def every_item(items: list[dict[str, Any]]) -> Iterator[dict[str, Any]]:
    """Yield validated elements at any depth, each before what is in it."""
    for item in items:
        yield item
        yield from every_item(item.get("children", []))


def path_to(items: list[dict[str, Any]], item_id: object) -> list[dict[str, Any]]:
    """Return the containers around an item, the outermost first, and the item."""
    for item in items:
        if item["id"] == item_id:
            return [item]
        if path := path_to(item.get("children", []), item_id):
            return [item, *path]
    return []


def element_label(value: object, place: str) -> str:
    """
    Return what an error calls an element that is not validated yet.

    That is its name, or its id without one, or else its `place` in the tree.
    """
    if isinstance(value, dict):
        for key in ("name", "id"):
            text = value.get(key)
            if isinstance(text, str) and 0 < len(text.strip()) <= MAX_NAME_LENGTH:
                return text.strip()
    return place


@contextmanager
def _naming(label: str) -> Iterator[None]:
    """Put the element before the field in an error; its children name themselves."""
    try:
        yield
    except DashboardValidationError as error:
        if not error.names_element:
            error.args = (f"{label}.{error}",)
            error.names_element = True
        raise


def count_items(raw_items: list[Any]) -> int:
    """Return the number of elements at any depth, before they are validated."""
    count = len(raw_items)
    for raw in raw_items:
        children = raw.get("children") if isinstance(raw, dict) else None
        if isinstance(children, list):
            count += count_items(children)
    return count


def container_levels(raw: object) -> int:
    """Return how many containers are in each other, before they are validated."""
    if not isinstance(raw, dict) or raw.get("kind") != CONTAINER_KIND:
        return 0
    children = raw.get("children")
    inside = children if isinstance(children, list) else []
    return 1 + max(map(container_levels, inside), default=0)


def touch_name(value: object) -> str:
    """Return the name of a touch area, or raise what is wrong with it."""
    field_name = f"{TOUCH}.name"
    name = string(value, field_name, MAX_TOUCH_NAME_LENGTH)
    if not is_printable(name):
        fail(f"{field_name} has characters that cannot be shown")
    if name.casefold() in RESERVED_TOUCH_NAMES:
        fail(f"{field_name} cannot be {name}, which has another meaning")
    return name


def _touch(value: object, walk: _Walk) -> dict[str, str]:
    """Return what makes an item a touch area. Several can have the same name."""
    if not isinstance(value, dict):
        fail(f"{TOUCH} must be an object")
    name = touch_name(value.get("name"))
    walk.touch_areas += 1
    if walk.touch_areas > MAX_TOUCH_AREAS:
        fail(f"{TOUCH}: a dashboard can have at most {MAX_TOUCH_AREAS} touch areas")
    return {"name": name}


def _item_state(
    value: dict[str, Any], walk: _Walk, parent_mode: str | None
) -> dict[str, Any]:
    item_id = string(value.get("id"), "id", MAX_ID_LENGTH)
    if item_id in walk.ids:
        fail(f"id must be unique, and another element has {item_id} too")
    walk.ids.add(item_id)
    state: dict[str, Any] = {
        "id": item_id,
        "locked": boolean(value.get("locked", False), "locked"),
        "hidden": boolean(value.get("hidden", False), "hidden"),
    }
    name = value.get("name")
    if name is not None:
        state["name"] = string(name, "name", MAX_NAME_LENGTH)
        walk.used_names.add(state["name"])
    if LAYOUT_RULES in value:
        state[LAYOUT_RULES] = validate_layout_rules(
            value[LAYOUT_RULES],
            is_container=value.get("kind") == CONTAINER_KIND,
            parent_mode=parent_mode,
        )
    if TOUCH in value:
        state[TOUCH] = _touch(value[TOUCH], walk)
    if DITHERING in value:
        if value[DITHERING] not in DITHERING_CHOICES:
            fail(f"{DITHERING} must be one of {', '.join(DITHERING_CHOICES)}")
        state[DITHERING] = value[DITHERING]
    return state


def _own_rotation(value: dict[str, Any], place: _Place) -> dict[str, int]:
    """Return the quarter turn of an Inklet or a container, or nothing without one."""
    raw = value.get(ROTATION)
    degrees = 0 if raw is None else rotation(raw, ROTATION)
    if degrees == 0:
        return {}
    if place.parent_mode is not None:
        # The layout engine decides these frames and knows no turns.
        fail(f"{ROTATION} {PLACEMENT_ADVICE}")
    return {ROTATION: degrees}


def _expressions(
    value: dict[str, Any],
    allowed: frozenset[str],
    *,
    single: frozenset[str] = frozenset(),
) -> dict[str, str]:
    """
    Validate the templates beside an item's literal fields.

    The fields in `single` must be one `{{ ... }}` expression, so the Code view can
    fold a container's offset or visibility into it.
    """
    name = "expressions"
    raw = value.get("expressions", {})
    if not isinstance(raw, dict):
        fail(f"{name} must be an object")
    result: dict[str, str] = {}
    for key, template in raw.items():
        if key not in allowed:
            fail(f"{name}.{key} is not a field that can be an expression")
        result[key] = expression(template, f"{name}.{key}")
        if key in single and single_expression_body(result[key]) is None:
            fail(f"{name}.{key} must be a single {{{{ ... }}}} expression")
    return result


def _single(*, relative: bool) -> frozenset[str]:
    """Return the templates that must be a single expression inside a container."""
    return ITEM_EXPRESSIONS if relative else frozenset()


def primitive_expressions(
    value: dict[str, Any],
    primitives: PrimitiveRegistry,
    primitive_type: str,
    *,
    relative: bool,
) -> dict[str, str]:
    """Validate the templates of an element. One without a type only has `visible`."""
    known = primitives.template_keys(primitive_type)
    single = _single(relative=relative)
    if relative:
        single |= primitives.coordinate_keys(primitive_type)
    expressions = _expressions(value, known | ITEM_EXPRESSIONS, single=single)
    if relative:
        points = primitives.keys_of_shape(primitive_type, "points")
        _reject_relative_points(points & expressions.keys())
    return expressions


def _add_driven_fields(
    item: dict[str, Any],
    value: dict[str, Any],
    expressions: dict[str, str],
    bindable: Mapping[str, BindableField],
) -> None:
    """Store the templates and the bindings of an item, each map only if it has any."""
    bindings = validate_bindings(value, bindable, expressions)
    if expressions:
        item["expressions"] = expressions
    if bindings:
        item[BINDINGS] = bindings


def stored_form(
    widget: dict[str, Any], package: WidgetPackage
) -> tuple[ConversionKey, WidgetConfig, tuple[Migration, ...]]:
    """
    Return what a widget stores and what names this, with the migrations it needs.

    A part of the wrong type needs none, because the check refuses it as it is.
    """
    check_nesting(widget)
    version = widget.get("version", package.manifest["version"])
    stored = string(version, "widget.version", MAX_VERSION_LENGTH)
    config = {key: widget.get(key, {}) for key in ("sources", "options")}
    is_whole = all(isinstance(part, dict) for part in config.values())
    migrations = migrations_since(package.migrations, stored) if is_whole else ()
    return (package.manifest["id"], stored, repr(config)), config, migrations


def _installed_body(
    widget: dict[str, Any], package: WidgetPackage, registry: WidgetRegistry
) -> dict[str, Any]:
    """Return what an installed widget stores, in the form of its installed version."""
    definition = package.manifest
    widget_type = definition["id"]
    installed = definition["version"]
    key, config, migrations = stored_form(widget, package)
    stored = key[1]
    not_converted = (
        f"widget: {widget_type} was not converted from {stored} to {installed}"
    )
    try:
        if migrations:
            config = registry.converted(key)
        return {
            "type": widget_type,
            "version": installed,
            "sources": normalize_sources(definition, config["sources"]),
            "options": normalize_options(definition, config["options"]),
        }
    except MigrationFailedError as err:
        registry.failure_log.write_once(
            ("migration", widget_type),
            f"convert {widget_type} from {stored} to {installed}",
            str(err),
            # An error can count as false.
            err if err.__cause__ is None else err.__cause__,
        )
        message = f"{not_converted}: {err}"
        raise DashboardValidationError(message) from err
    except DashboardValidationError as err:
        if migrations:
            message = f"{not_converted}: {err}"
        elif is_newer(stored, installed):
            message = (
                f"widget: made with {widget_type} {stored}, which is newer than the "
                f"installed {installed}: {err}"
            )
        else:
            raise
        raise DashboardValidationError(message) from err


def _widget_body(widget: dict[str, Any], registry: WidgetRegistry) -> dict[str, Any]:
    """Validate what an item stores for its widget, in the form of its version here."""
    body = _content_body(widget, registry)
    if "fallbackSize" in widget:
        body["fallbackSize"] = _fallback_size(widget["fallbackSize"])
    return body


def _content_body(widget: dict[str, Any], registry: WidgetRegistry) -> dict[str, Any]:
    """Validate a widget's sources and options; keep those of an uninstalled widget."""
    widget_type = string(widget.get("type"), "widget.type", MAX_ID_LENGTH)
    if widget_type in registry.widget_types:
        return _installed_body(widget, registry.package(widget_type), registry)
    # The package may return; until then the item keeps everything it had.
    version = string(
        widget.get("version", "0.0.0"), "widget.version", MAX_VERSION_LENGTH
    )
    sources = widget.get("sources", {})
    options = widget.get("options", {})
    if not isinstance(sources, dict):
        fail("widget.sources must be an object")
    if not isinstance(options, dict):
        fail("widget.options must be an object")
    return {
        "type": widget_type,
        "version": version,
        "sources": deepcopy(sources),
        "options": deepcopy(options),
    }


def convert_widget(widget: dict[str, Any], registry: WidgetRegistry) -> dict[str, Any]:
    """
    Return what an item stores for its widget, in the form of the installed version.

    Raises `DashboardValidationError` when it cannot be converted or is not valid.
    """
    check_nesting(widget)
    return _widget_body(widget, registry)


def _fallback_size(value: object) -> dict[str, int]:
    """Check a saved size even when its package is no longer installed."""
    try:
        size: dict[str, int] = SIZE_SCHEMA(value)
    except vol.Invalid as error:
        message = f"widget.fallbackSize: {error}"
        raise DashboardValidationError(message) from error
    return size


def _validate_widget(
    value: dict[str, Any], walk: _Walk, place: _Place
) -> dict[str, Any]:
    state = _item_state(value, walk, place.parent_mode)
    widget = value.get("widget")
    if not isinstance(widget, dict):
        fail("widget must be an object")
    layout = value.get("layout", {})
    if not isinstance(layout, dict):
        fail("layout must be an object")
    body = _widget_body(widget, walk.registry)
    if place.parent_mode is not None and body["type"] in walk.registry.widget_types:
        package = walk.registry.package(body["type"])
        default_size = package.manifest["layout"]["defaultSize"]
        body.setdefault("fallbackSize", dict(default_size))
    item = {
        **state,
        "kind": "widget",
        "widget": body,
        "frame": box(value.get("frame"), walk.width, walk.height),
        "layout": {
            "padding": integer(
                layout.get("padding", 0), "layout.padding", 0, MAX_WIDGET_PADDING
            )
        },
        **_own_rotation(value, place),
    }
    if "region" in value:
        # The region of a basic dashboard the widget fills; its frame follows from it.
        item["region"] = string(value["region"], "region", MAX_ID_LENGTH)
    _add_driven_fields(
        item,
        value,
        _expressions(value, ITEM_EXPRESSIONS, single=_single(relative=place.relative)),
        bindable_fields(walk.primitives),
    )
    item["_type"] = body["type"]
    return item


def _count_embedded(primitive: dict[str, Any], key: str, walk: _Walk) -> None:
    """Count the picture inside a field, or refuse one that is too much."""
    value = primitive.get(key)
    if not isinstance(value, str) or not is_data_address(value):
        return
    length = len(value.strip())
    left = MAX_EMBEDDED_LENGTH - walk.embedded_length
    if length > left:
        error = DashboardValidationError(
            f"primitive.{key}: the pictures inside a dashboard can have at most "
            f"{MAX_EMBEDDED_LENGTH} characters together; this one has {length}, and "
            f"{left} are left"
        )
        error.field = key
        raise error
    walk.embedded_length += length


def _validate_primitive(
    value: dict[str, Any], walk: _Walk, place: _Place
) -> dict[str, Any]:
    state = _item_state(value, walk, place.parent_mode)
    primitive = value.get("primitive")
    if not isinstance(primitive, dict):
        fail("primitive must be an object")
    primitive_type = primitive.get("type")
    if not isinstance(primitive_type, str):
        fail(f"primitive.type: Unsupported primitive type: {primitive_type}")
    # An unknown type has no fields; `normalize` reports it.
    if primitive_type == DEBUG_GRID:
        if walk.has_debug_grid:
            fail("primitive.type: a dashboard can have only one debug_grid")
        walk.has_debug_grid = True
    for key in walk.primitives.keys_of_shape(primitive_type, "image"):
        _count_embedded(primitive, key, walk)
    expressions = primitive_expressions(
        value, walk.primitives, primitive_type, relative=place.relative
    )
    item = {
        **state,
        "kind": "primitive",
        "primitive": walk.primitives.normalize(
            primitive,
            walk.width,
            walk.height,
            relative=place.relative,
            expressed=frozenset(expressions),
        ),
    }
    bindable = bindable_fields(walk.primitives, primitive_type)
    _add_driven_fields(item, value, expressions, bindable)
    if place.parent_mode is not None:
        _check_direct_placement(item, walk.primitives)
    item["_type"] = primitive_type
    return item


def _check_direct_placement(
    item: dict[str, Any], primitives: PrimitiveRegistry
) -> None:
    """
    Refuse a primitive that an automatic container cannot place itself.

    The panel applies the same rules in `automatic-placement.ts`. An absolute container
    around the primitive is placed in its stead, so all of these are allowed in there.
    """
    primitive_type = item["primitive"]["type"]
    if not primitives.allows_automatic_placement(primitive_type):
        fail(f"primitive.type {primitive_type} {PLACEMENT_ADVICE}")
    if item["primitive"].get(ROTATION):
        fail(f"primitive.{ROTATION} {PLACEMENT_ADVICE}")
    placed = primitives.coordinate_keys(primitive_type) | {ROTATION}
    for key in item.get("expressions", {}):
        if key in placed:
            fail(f"expressions.{key} {PLACEMENT_ADVICE}")


def _reject_relative_points(expressed: frozenset[str]) -> None:
    """
    Refuse a template for the points of a shape inside a container.

    The container's offset has to be added to every point, which the Code view can do
    for a single coordinate but not for the points a template returns.
    """
    for key in expressed:
        fail(f"expressions.{key} cannot be an expression inside a container")


def validate_background(value: object, name: str) -> dict[str, Any] | None:
    """Return the background of a container; an error calls it `name`."""
    if value is None:
        return None
    if not isinstance(value, dict):
        fail(f"{name} must be an object")
    return {
        "fill": color(value.get("fill"), f"{name}.fill", allow_none=True),
        "outline": color(value.get("outline", "black"), f"{name}.outline"),
        "width": integer(
            value.get("width", 1), f"{name}.width", 0, MAX_BACKGROUND_OUTLINE
        ),
        "radius": integer(
            value.get("radius", 0), f"{name}.radius", 0, MAX_BACKGROUND_RADIUS
        ),
    }


def _full_sides(
    value: dict[str, Any], *, grouped: bool, relative: bool
) -> dict[str, bool]:
    """Return the switches for a full width and height, of those that are written."""
    switches = {key: boolean(value[key], key) for key in FULL_SIDES if key in value}
    for key, is_full in switches.items():
        if is_full and (relative or grouped):
            fail(
                f"{key} is only for a container that is directly on the display and "
                "is not a group"
            )
    return switches


def _validate_container(
    value: dict[str, Any], walk: _Walk, place: _Place
) -> dict[str, Any]:
    if place.depth > MAX_DEPTH:
        fail(f"children: containers can be nested at most {MAX_DEPTH} levels")
    state = _item_state(value, walk, place.parent_mode)
    width, height = walk.width, walk.height
    x = integer(value.get("x"), "x", *reach(width))
    y = integer(value.get("y"), "y", *reach(height))
    grouped = boolean(value.get("grouped", False), "grouped")
    if grouped and layout_mode(state) is not None:
        # A group is as large as its members, so there is no space to arrange them in.
        fail(f"grouped cannot be used with {LAYOUT_RULES}.display")
    background = (
        None if grouped else validate_background(value.get("background"), "background")
    )
    turn = _own_rotation(value, place)
    full_sides = _full_sides(value, grouped=grouped, relative=place.relative)
    if turn and any(full_sides.values()):
        fail(f"{ROTATION} cannot be used with {' or '.join(FULL_SIDES)}")
    raw_children = value.get("children", [])
    if not isinstance(raw_children, list):
        fail("children must be a list")
    item = {
        **state,
        "kind": CONTAINER_KIND,
        "x": x,
        "y": y,
        "width": integer(value.get("width"), "width", 1, size_limit(width)),
        "height": integer(value.get("height"), "height", 1, size_limit(height)),
        **full_sides,
        **turn,
        "grouped": grouped,
        "background": background,
        "children": [
            _validate_item(
                child,
                walk,
                _Place(
                    element_label(child, f"{place.label}.children[{index}]"),
                    place.depth + 1,
                    layout_mode(state),
                ),
            )
            for index, child in enumerate(raw_children)
        ],
    }
    if grouped and "savedBackground" in value:
        # What the container looked like before it became a group, kept so that
        # ungrouping can give it back instead of dissolving it.
        item["savedBackground"] = validate_background(
            value["savedBackground"], "savedBackground"
        )
    _add_driven_fields(
        item,
        value,
        _expressions(value, ITEM_EXPRESSIONS, single=_single(relative=True)),
        bindable_fields(walk.primitives),
    )
    item["_type"] = CONTAINER_KIND
    return item


def _validate_item(value: object, walk: _Walk, place: _Place) -> dict[str, Any]:
    if not isinstance(value, dict):
        error = DashboardValidationError(f"{place.label} must be an object")
        error.names_element = True
        raise error
    with _naming(place.label):
        kind = value.get("kind")
        if kind != CONTAINER_KIND and "children" in value:
            fail("children: only a container can have them")
        if kind == "widget":
            return _validate_widget(value, walk, place)
        if kind == "primitive":
            return _validate_primitive(value, walk, place)
        if kind == CONTAINER_KIND:
            return _validate_container(value, walk, place)
        message = "kind must be widget, primitive or container"
        raise DashboardValidationError(message)


def _name_items(items: list[dict[str, Any]], walk: _Walk) -> None:
    """Give every unnamed item `<type>_<n>`, numbering per type in document order."""
    counters: dict[str, int] = {}
    stack = list(reversed(items))
    while stack:
        item = stack.pop()
        item_type = item.pop("_type")
        if "name" not in item:
            number = counters.get(item_type, 0) + 1
            while f"{item_type}_{number}" in walk.used_names:
                number += 1
            counters[item_type] = number
            item["name"] = f"{item_type}_{number}"
            walk.used_names.add(item["name"])
        stack.extend(reversed(item.get("children", [])))


def validate_items(
    raw_items: object,
    registry: WidgetRegistry,
    primitives: PrimitiveRegistry,
    width: int,
    height: int,
) -> list[dict[str, Any]]:
    """Validate and normalize the whole item tree of a dashboard."""
    if not isinstance(raw_items, list):
        fail("items must be a list")
    if count_items(raw_items) > MAX_ITEMS:
        fail(f"items must contain at most {MAX_ITEMS} items")
    walk = _Walk(registry, primitives, width, height)
    items = [
        _validate_item(raw, walk, _Place(element_label(raw, f"items[{index}]")))
        for index, raw in enumerate(raw_items)
    ]
    _name_items(items, walk)
    return items
