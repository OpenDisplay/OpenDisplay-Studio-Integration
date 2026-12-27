"""
What an assistant is told about the form of a dashboard.

Every limit and every choice comes from the validators and the definitions. Only the
sentences and the example are written here.
"""

from __future__ import annotations

from typing import Any, Final

from . import basic_layout, dashboards, items, primitives
from .fonts import MAX_FONT_NAME_LENGTH
from .layout_rules import LAYOUT_PROPERTIES, LAYOUT_VALUES
from .palette import PALETTE_COLORS
from .validation import (
    MAX_EXPRESSION_LENGTH,
    MAX_ID_LENGTH,
    MAX_TEXT_LENGTH,
    ROTATIONS,
    reach,
    size_limit,
)
from .widgets import options

_PRIMITIVES: Final = primitives.DEFAULT_PRIMITIVES
_ONLY_PLACED_FREELY: Final = sorted(
    one for one in _PRIMITIVES.types if not _PRIMITIVES.allows_automatic_placement(one)
)
_TURNS: Final = ", ".join(map(str, ROTATIONS))

# The lowest and the highest that is allowed, by what it is for.
LIMITS: Final[dict[str, tuple[int, int]]] = {
    "display.width, display.height": dashboards.SIDE_LIMITS,
    "display.padding": (0, dashboards.MAX_PADDING),
    "number of elements": (0, items.MAX_ITEMS),
    "containers in each other": (0, items.MAX_DEPTH),
    "x in display widths, y in display heights": reach(1),
    "layout.padding of a widget": (0, items.MAX_WIDGET_PADDING),
    "background.width": (0, items.MAX_BACKGROUND_OUTLINE),
    "background.radius": (0, items.MAX_BACKGROUND_RADIUS),
    "layout.columns, layout.rows": (basic_layout.MIN_LINES, basic_layout.MAX_LINES),
    "layout.gap": (0, basic_layout.MAX_GAP),
    "number of points": (primitives.MIN_POINTS, primitives.MAX_POINTS),
    "number of icons": (1, primitives.MAX_ICONS),
}
# The most characters of a text.
LONGEST: Final = {
    "name of the dashboard": dashboards.MAX_NAME_LENGTH,
    "name of an element": items.MAX_NAME_LENGTH,
    "id of an element": MAX_ID_LENGTH,
    "id in sources": options.MAX_ID_LENGTH,
    "field of the shape entity": primitives.ENTITY_ID_LENGTH,
    "template": MAX_EXPRESSION_LENGTH,
    "field of the shape text": MAX_TEXT_LENGTH,
    "name of a font": MAX_FONT_NAME_LENGTH,
    "option with the selector text": MAX_TEXT_LENGTH,
    "option that is an icon, an attribute, a state or an id": options.MAX_TEXT_OPTION,
}

RULES: Final[dict[str, str]] = {
    "general": "Write YAML as in the example. Places and sizes are whole pixels from "
    "the top left corner. Leave out what has a default, unless it is required or its "
    "default is above a limit. Keep what read_dashboard shows and this does not "
    "explain. Studio adds schemaVersion, so leave it out.",
    "mode": f"{' or '.join(sorted(dashboards.MODES))}. In an advanced dashboard "
    "elements are placed freely. A basic one is a grid of Inklets.",
    "language": "Such as en, de or pt-BR.",
    "timeFormat": f"{' or '.join(dashboards.TIME_FORMATS)} as a text, or left out.",
    "display": "width, height and palette as list_displays tells them. Also "
    "background, a color, and padding, which has to leave some room. With nativeColors "
    "false everything is made of dots, also text, except in colors of the display and "
    "what has dithering off.",
    "items": "The elements. Later ones are on top. Each has kind and an id that no "
    "other has, also not in a container, and can have name and hidden. Only one can be "
    "a debug_grid.",
    "size": "The width and height of a widget or container are at least 1 pixel and at "
    f"most {size_limit(1)} times that side of the display.",
    "kind widget": "An Inklet, with frame and widget. sources has a list of objects "
    "for the key of each source: id, such as the id of an entity, and the keys of "
    "perSource. Without one in a required source the Inklet asks for it. options has "
    "the value of each option that is not the default.",
    "kind primitive": "primitive has type and the fields. x_end has to be larger than "
    "x_start and y_end than y_start. The two points of a line only have to differ.",
    "kind container": "x, y, width, height, children and background, which has fill, "
    "outline, width and radius. Children count their places from its corner.",
    "rotation": f"{_TURNS} for a widget or container, but not in a basic dashboard.",
    "expressions": "Templates of Home Assistant by the key of a field of a primitive, "
    "or by visible for any element. The field keeps a plain value too. visible of a "
    "container, and visible and coordinates of what is in one, are a single {{ }}. "
    "points in a container take none.",
    "layoutRules": "With display, a container arranges its children. Rules with the "
    "role child stand in layoutRules of a child, those with both roles only there. The "
    "children still have a place, but it does not count, and takes no template. They "
    "have no rotation. "
    f"{' and '.join(_ONLY_PLACED_FREELY)} cannot be such a child.",
    "basic": "layout has columns, rows, gap and regions, a list of objects with "
    "their own id, row, column, rowSpan and columnSpan. row and column begin with 0. "
    "The regions cover each cell once. Each element is a widget with region, the id of "
    "a region of its own, and needs no frame.",
    "dithering": "on makes an element, and what is in it, of dots of the colors of the "
    "display. off keeps text and lines solid. inherit is the same as what it is in, "
    "and on an Inklet counts for its photos too. The closest one counts. "
    "Leave it out unless asked: an image starts with on, the rest with inherit.",
    "color": "accent, a color of a palette or a code such as '#12ab34' in quotes. What "
    "the display lacks is replaced, or made of dots where dithering is on, as it is "
    "everywhere with nativeColors false. null is none where nullable is true.",
    "shapes of fields": "number is whole unless decimal is true. A limit such as "
    f"display_width is {size_limit(1)} times that side. flags is one text with commas. "
    "points is a list of [x, y]. icon is a name such as mdi:home, font one such as "
    "ppb.ttf. image is an entity of domains, a file or a web address. objects is a "
    "list of min to max objects with the fields in nested. slider takes no template.",
    "selectors of options": "opendisplay_color is a color or transparent, "
    "opendisplay_font a font. opendisplay_ranges is a list of objects with color and "
    "from, the number where it starts, or null. Without max it has at most "
    f"{options.MAX_RANGES} of them. select takes a value as a text, date a day in "
    'quotes, such as "2026-12-31".',
}

# A small design with an element of each kind.
EXAMPLE: Final = """\
name: Kitchen
mode: advanced
language: en
display: {width: 400, height: 300, palette: bwr}
items:
  - id: card
    kind: widget
    frame: {x: 20, y: 20, width: 360, height: 160}
    widget:
      type: sensor-card
      sources:
        entities: [{id: sensor.kitchen, label: Now}]
      options: {decimals: "1"}
  - id: box
    kind: container
    x: 20
    y: 200
    width: 360
    height: 80
    background: {fill: white, outline: black, radius: 8}
    children:
      - id: humidity
        kind: primitive
        primitive: {type: text, value: 45%, x: 10, y: 20}
        expressions: {value: "{{ states('sensor.humidity') }}%"}
"""


def dashboard_format() -> dict[str, Any]:
    """Return the rules that all dashboards share, with one example."""
    return {
        "rules": RULES,
        "limits": LIMITS,
        "longestTexts": LONGEST,
        "palettes": PALETTE_COLORS,
        "layoutRules": LAYOUT_PROPERTIES,
        "layoutValues": {
            key: kind["description"] for key, kind in LAYOUT_VALUES.items()
        },
        "example": EXAMPLE,
    }
