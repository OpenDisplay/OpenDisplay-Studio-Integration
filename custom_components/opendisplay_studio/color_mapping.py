"""
Colors of imported elements, brought over to the palette of the dashboard they land in.

A file made for a display with six colors may be imported into a dashboard of three. The
colors both palettes have stay as they are; for each other color the user chooses one of
the dashboard's palette, and the nearest is suggested. Every place an element keeps a
color is visited by one walk, so finding the colors and replacing them cannot disagree.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from copy import deepcopy
from typing import TYPE_CHECKING, Any, Final, TypeGuard

from odl_renderer.colors import (  # type: ignore[import-untyped]
    ACCENT_ALIASES,
    COLOR_TOKEN_PATTERN,
    NAMED_COLORS,
    ColorResolver,
)

from custom_components.opendisplay_studio.bindings import (
    BINDINGS,
    MAX_PART_LENGTH,
    RULES_KIND,
    Binding,
)
from custom_components.opendisplay_studio.palette import (
    HEX_BY_COLOR,
    PALETTE_COLORS,
    VALUE_BY_HEX,
)
from custom_components.opendisplay_studio.primitives import PrimitiveRegistry

if TYPE_CHECKING:
    # Inklets ask which colors go together, so this must not load them.
    from custom_components.opendisplay_studio.widgets import WidgetRegistry

# Names the renderer resolves against the display itself: they exist in every palette.
EVERY_PALETTE: Final = frozenset({"accent", "transparent"})
COLOR_SELECTOR: Final = "opendisplay_color"
RANGES_SELECTOR: Final = "opendisplay_ranges"

# `[red]Hot[/red]`, as `parse_colored_text` of the renderer reads it.
_MARKUP: Final = re.compile(
    rf"\[({COLOR_TOKEN_PATTERN})\](.*?)\[/\1\]",
    re.DOTALL,
)

type Recolor = Callable[[str], str]
# This also gets the definition of the field, and every color, such as the accent.
type RecolorField = Callable[[str, dict[str, Any]], str]


def _is_color(value: object) -> TypeGuard[str]:
    return isinstance(value, str) and value not in EVERY_PALETTE


def walk_color_fields(
    fields: list[dict[str, Any]], values: dict[str, Any], recolor: RecolorField
) -> None:
    """Recolor the color fields of a primitive or of an object nested in one."""
    for field in fields:
        value = values.get(field["key"])
        shape = field["shape"]
        if shape == "color" and isinstance(value, str):
            values[field["key"]] = recolor(value, field)
        elif shape == "object" and isinstance(value, dict):
            walk_color_fields(field["nested"], value, recolor)
        elif shape == "objects" and isinstance(value, list):
            for entry in value:
                if isinstance(entry, dict):
                    walk_color_fields(field["nested"], entry, recolor)


def _walk_color_selectors(
    fields: list[dict[str, Any]], values: dict[str, Any], recolor: Recolor
) -> None:
    """Recolor the values of widget fields that are edited as a palette color."""
    for field in fields:
        value = values.get(field["key"])
        if RANGES_SELECTOR in field["selector"] and isinstance(value, list):
            for entry in value:
                if isinstance(entry, dict) and _is_color(entry.get("color")):
                    entry["color"] = recolor(entry["color"])
        if COLOR_SELECTOR in field["selector"] and _is_color(value):
            values[field["key"]] = recolor(value)


def _walk_widget(
    widget: dict[str, Any], registry: WidgetRegistry, recolor: Recolor
) -> None:
    if widget["type"] not in registry.widget_types:
        return
    definition = registry.definition(widget["type"])
    option_fields = [
        field for section in definition["options"] for field in section["fields"]
    ]
    _walk_color_selectors(option_fields, widget["options"], recolor)
    for source in definition["sources"]:
        for pick in widget["sources"].get(source["key"], []):
            _walk_color_selectors(source["perSource"], pick, recolor)


def _markup_color(name: str) -> str | None:
    """
    Return the color as stored that a name in the markup of a text stands for.

    The markup knows more names than a palette, such as `r` and `#f00`. The accent fits
    every display, and what is see-through cannot be stored.
    """
    if name in ACCENT_ALIASES:
        return None
    red, green, blue, opacity = ColorResolver().resolve(name)
    if opacity != 255:
        return None
    code = f"#{red:02x}{green:02x}{blue:02x}"
    return VALUE_BY_HEX.get(code, code)


def _recolored_markup(text: str, recolor: Recolor) -> str:
    """Recolor the colors written in a text; one that stays keeps its spelling."""

    def renamed(name: str) -> str:
        color = _markup_color(name)
        target = color and recolor(color)
        return name if target is None or target == color else target

    return renamed_markup(text, renamed)


def renamed_markup(text: str, rename: Recolor) -> str:
    """Replace the names of the colors written in a text."""

    def replaced(match: re.Match[str]) -> str:
        name = rename(match[1])
        return f"[{name}]{match[2]}[/{name}]"

    return _MARKUP.sub(replaced, text)


def change_markup(values: dict[str, Any], change: Callable[[str], str]) -> None:
    """Change each line of a text element that can have colors written in it."""
    text = values.get("value")
    if not values.get("parse_colors") or not isinstance(text, str):
        return
    # The renderer looks for markup in each line of a multiline text by itself.
    delimiter = values.get("delimiter")
    lines = text.split(delimiter) if delimiter else [text]
    values["value"] = (delimiter or "").join(map(change, lines))


def _shortest_name(color: str) -> str:
    """Return the shortest name in the markup of a text for a stored color."""
    if color in EVERY_PALETTE:
        return color
    code = HEX_BY_COLOR.get(color, color)
    names = (*NAMED_COLORS, f"#{code[1:7:2]}")
    return min(
        [color, *(name for name in names if _markup_color(name) == color)], key=len
    )


def _recolor_around_value(binding: Binding, recolor: Recolor) -> None:
    """
    Recolor the markup of the texts before and after the value of an entity.

    A color can begin in one and end in the other. A NUL character stands for the value;
    neither text can have one. Another color can have a longer name. Where that makes a
    text too long to be stored, the shortest name is written, and if that is too long as
    well, the colors stay as they are.
    """

    def shortly(color: str) -> str:
        target = recolor(color)
        return color if target == color else _shortest_name(target)

    text = f"{binding['before']}\0{binding['after']}"
    for change in (recolor, shortly):
        parts = _recolored_markup(text, change).split("\0")
        if all(len(part) <= MAX_PART_LENGTH for part in parts):
            binding["before"], binding["after"] = parts
            return


def _walk_color_rules(item: dict[str, Any], recolor: Recolor) -> None:
    """Recolor what a color of a primitive becomes in some states of an entity."""
    for binding in item.get(BINDINGS, {}).values():
        if binding["kind"] == RULES_KIND:
            for rule in binding["rules"]:
                if _is_color(rule["color"]):
                    rule["color"] = recolor(rule["color"])


def _walk_text(item: dict[str, Any], recolor: Recolor) -> None:
    """Recolor the markup of a text element, unless a template gives its text."""
    values = item["primitive"]
    if (binding := item.get(BINDINGS, {}).get("value")) is not None:
        if values.get("parse_colors") and isinstance(values.get("value"), str):
            _recolor_around_value(binding, recolor)
    elif "value" not in item.get("expressions", {}):
        change_markup(values, lambda line: _recolored_markup(line, recolor))


def _walk_background(background: object, recolor: Recolor) -> None:
    if not isinstance(background, dict):
        return
    for key in ("fill", "outline"):
        if _is_color(background.get(key)):
            background[key] = recolor(background[key])


def _walk_items(
    items: list[dict[str, Any]],
    recolor: Recolor,
    registry: WidgetRegistry,
    primitives: PrimitiveRegistry,
) -> None:
    def recolored_field(color: str, _field: dict[str, Any]) -> str:
        return recolor(color) if _is_color(color) else color

    for item in items:
        if item["kind"] == "primitive":
            definition = primitives.definition(item["primitive"]["type"])
            walk_color_fields(definition["fields"], item["primitive"], recolored_field)
            _walk_color_rules(item, recolor)
            _walk_text(item, recolor)
        elif item["kind"] == "widget":
            _walk_widget(item["widget"], registry, recolor)
        else:
            _walk_background(item.get("background"), recolor)
            _walk_background(item.get("savedBackground"), recolor)
            _walk_items(item.get("children", []), recolor, registry, primitives)


def used_colors(
    items: list[dict[str, Any]],
    registry: WidgetRegistry,
    primitives: PrimitiveRegistry,
) -> list[str]:
    """Return the colors the elements really use, each once, in order of first use."""
    found: dict[str, None] = {}

    def note(color: str) -> str:
        found.setdefault(color)
        return color

    _walk_items(items, note, registry, primitives)
    return list(found)


def recolored(
    items: list[dict[str, Any]],
    mapping: dict[str, str],
    registry: WidgetRegistry,
    primitives: PrimitiveRegistry,
) -> list[dict[str, Any]]:
    """Return the elements with every color in `mapping` replaced by its target."""
    result = deepcopy(items)
    _walk_items(result, lambda color: mapping.get(color, color), registry, primitives)
    return result


def _rgb(color: str) -> tuple[int, int, int]:
    text = HEX_BY_COLOR.get(color, color).removeprefix("#")
    return int(text[0:2], 16), int(text[2:4], 16), int(text[4:6], 16)


def nearest_color(color: str, palette: str) -> str:
    """Return the color of `palette` that looks most like `color`."""
    source = _rgb(color)

    def distance(candidate: str) -> int:
        return sum((a - b) ** 2 for a, b in zip(source, _rgb(candidate), strict=True))

    return min(PALETTE_COLORS[palette], key=distance)


def colors_to_map(used: list[str], palette: str) -> list[dict[str, str]]:
    """Return the used colors the palette lacks, each with its nearest color."""
    return [
        {"source": color, "suggestion": nearest_color(color, palette)}
        for color in used
        if color not in PALETTE_COLORS[palette]
    ]
