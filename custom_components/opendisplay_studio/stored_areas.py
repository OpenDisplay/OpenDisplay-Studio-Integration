"""The touch areas on a display, as they are in the file of the deliveries."""

from __future__ import annotations

from dataclasses import astuple
from typing import TYPE_CHECKING, Any, Final

from .items import MAX_TOUCH_AREAS, touch_name
from .odl import Box
from .quarter_turn import overlap
from .touch_areas import MOST_OF_SIDE, TouchArea
from .touch_point import PanelSetup, SentAreas
from .validation import fail, integer, rotation, string

if TYPE_CHECKING:
    from .quarter_turn import Size

# The key in the entry of a display. It is there only while Home Assistant is off.
STORED_AREAS: Final = "touchAreas"
# More than any place or side on a display.
MOST_PIXELS: Final = 0xFFFF
MAX_ID_LENGTH: Final = 64


def areas_as_dict(sent: SentAreas, panel: PanelSetup) -> dict[str, Any]:
    """Return what the file has for a display."""
    return {
        "panel": list(panel),
        "size": list(sent.size),
        "rotation": sent.rotation,
        "window": list(astuple(sent.window)),
        "finger": sent.finger,
        "areas": [
            {"id": area.item_id, "name": area.name, "box": list(astuple(area.box))}
            for area in sent.areas
        ],
    }


def restored_areas(value: object) -> tuple[SentAreas, PanelSetup]:
    """Return stored areas and the panel they are for, or raise what is wrong."""
    stored = _typed(value, dict, "touch areas")
    width, height, turn = _numbers(stored.get("panel"), "panel", 3)
    size = _sides(stored.get("size"), "size")
    listed = _typed(stored.get("areas"), list, "areas")
    if len(listed) > MAX_TOUCH_AREAS:
        fail(f"there are more than {MAX_TOUCH_AREAS} areas")
    areas = SentAreas(
        tuple(_restored_area(area, size) for area in listed),
        size,
        rotation(stored.get("rotation"), "rotation"),
        _box(stored.get("window"), "window"),
        integer(stored.get("finger"), "finger", 0, min(size) // MOST_OF_SIDE),
    )
    return areas, PanelSetup(width, height, rotation(turn, "panel"))


def _restored_area(value: object, size: Size) -> TouchArea:
    area = _typed(value, dict, "touch areas")
    box = _box(area.get("box"), "box")
    if overlap(box, Box(0, 0, *size)) != box:
        fail("box is not on the dashboard")
    return TouchArea(
        string(area.get("id"), "id", MAX_ID_LENGTH),
        touch_name(area.get("name")),
        box,
    )


def _typed[Kind](value: object, kind: type[Kind], name: str) -> Kind:
    return value if isinstance(value, kind) else fail(f"{name} has another type")


def _numbers(value: object, name: str, count: int) -> list[int]:
    numbers = _typed(value, list, name)
    if len(numbers) != count:
        fail(f"{name} needs {count} numbers")
    return [integer(number, name, 0, MOST_PIXELS) for number in numbers]


def _sides(value: object, name: str) -> Size:
    width, height = _numbers(value, name, 2)
    return (width, height) if width and height else fail(f"{name} must not be empty")


def _box(value: object, name: str) -> Box:
    x, y, *sides = _numbers(value, name, 4)
    return Box(x, y, *_sides(sides, name))
