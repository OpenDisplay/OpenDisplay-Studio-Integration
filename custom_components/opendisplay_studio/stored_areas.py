"""The touch areas on a display, as they are in the file of the deliveries."""

from __future__ import annotations

from dataclasses import astuple
from typing import Any, Final

from .items import MAX_TOUCH_NAME_LENGTH
from .odl import Box
from .touch_areas import TouchArea
from .touch_point import PanelSetup, SentAreas
from .validation import fail, integer, rotation, string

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
    areas = SentAreas(
        tuple(
            _restored_area(area) for area in _typed(stored.get("areas"), list, "areas")
        ),
        _sides(stored.get("size"), "size"),
        rotation(stored.get("rotation"), "rotation"),
        _box(stored.get("window"), "window"),
        integer(stored.get("finger"), "finger", 0, MOST_PIXELS),
    )
    return areas, PanelSetup(width, height, rotation(turn, "panel"))


def _restored_area(value: object) -> TouchArea:
    area = _typed(value, dict, "touch areas")
    return TouchArea(
        string(area.get("id"), "id", MAX_ID_LENGTH),
        string(area.get("name"), "name", MAX_TOUCH_NAME_LENGTH),
        _box(area.get("box"), "box"),
    )


def _typed[Kind](value: object, kind: type[Kind], name: str) -> Kind:
    return value if isinstance(value, kind) else fail(f"{name} has another type")


def _numbers(value: object, name: str, count: int) -> list[int]:
    numbers = [integer(one, name, 0, MOST_PIXELS) for one in _typed(value, list, name)]
    return numbers if len(numbers) == count else fail(f"{name} needs {count} numbers")


def _sides(value: object, name: str) -> tuple[int, int]:
    width, height = _numbers(value, name, 2)
    return (width, height) if width and height else fail(f"{name} must not be empty")


def _box(value: object, name: str) -> Box:
    x, y, *sides = _numbers(value, name, 4)
    return Box(x, y, *_sides(sides, name))
