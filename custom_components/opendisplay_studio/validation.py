"""Field validators shared by dashboards and primitive definitions."""

from __future__ import annotations

import re
from datetime import time
from typing import NoReturn

from custom_components.opendisplay_studio.palette import (
    SUPPORTED_COLORS,
    VALUE_BY_HEX,
)

MAX_TEXT_LENGTH = 4096
MAX_EXPRESSION_LENGTH = 2048
# The characters of all pictures inside one dashboard. With little else in it, ten
# versions fit into the limit of `versions.py`; else fewer are kept.
MAX_EMBEDDED_LENGTH = 400_000
# An address that holds its picture itself. Capital letters mean the same.
DATA_ADDRESS = re.compile(r"\s*data:", re.IGNORECASE)
# The kinds of picture whose address may be longer than others.
LONG_ADDRESS = re.compile(
    r"\s*data:image/(?:png|jpeg|webp|gif|svg\+xml);base64,", re.IGNORECASE
)
# The same address anywhere in a text, up to a quotation mark or a web address. An SVG
# can hold those itself, or a template can put it together, so nothing after it stays.
DATA_IN_TEXT = re.compile(
    r"(data:image/svg\+xml)(?s:.*)"
    r"|(data:[\w/+.-]{0,40})(?:[^'\"{}:]|:(?!//)){0,200}?;base64,"
    r"(?:[^'\"{}:]|:(?!//))*",
    re.IGNORECASE,
)
# Home Assistant cannot store or send JSON nested more than 254 levels deep, and one
# such dashboard would keep all the others from being stored.
MAX_NESTING = 200
MAX_ID_LENGTH = 64
# Not `\d`, which takes the digits of every script.
CLOCK_TIME = re.compile(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]")
COLORS = SUPPORTED_COLORS | {"accent"}
COLOR_CODE = re.compile(r"#[0-9a-fA-F]{6}")


class DashboardValidationError(ValueError):
    """A dashboard submitted by the frontend is invalid."""

    # What the panel knows this failure by. It is stable, unlike the message.
    code: str = "invalid_dashboard"
    # The field of Studio's own definitions that is wrong, when it is known.
    field: str | None = None
    # Whether the message says already which element is wrong.
    names_element: bool = False


class RefusedError(DashboardValidationError):
    """Something cannot be stored, for a reason that the panel knows by its code."""

    def __init__(self, code: str, message: str) -> None:
        """Keep the code beside the message."""
        super().__init__(message)
        self.code = code


class LayoutDoesNotFitError(DashboardValidationError):
    """
    The layout of a basic dashboard has too little room on the display.

    Its grid puts a widget too far outside, or sizes or splits leave a column, a row or
    a part of a region without a pixel, even where there is no widget.
    """

    code = "layout_does_not_fit"


class ModeIsFixedError(DashboardValidationError):
    """A basic dashboard cannot become an advanced one, and the other way round."""

    code = "mode_is_fixed"


def fail(message: str) -> NoReturn:
    """Reject the dashboard with a message naming the field."""
    raise DashboardValidationError(message)


def check_nesting(value: object, name: str = "a dashboard") -> None:
    """Refuse a value nested too deeply, before anything walks it recursively."""
    level = [value]
    for _ in range(MAX_NESTING):
        children: list[object] = []
        for entry in level:
            if isinstance(entry, dict):
                children.extend(entry.values())
            elif isinstance(entry, list):
                children.extend(entry)
        if not children:
            return
        level = children
    fail(f"{name} can be nested at most {MAX_NESTING} levels")


def reach(extent: int) -> tuple[int, int]:
    """
    Return how far a position may lie from the display along a side of `extent` pixels.

    An element may hang out of the display, as in the designer it is modelled on; ODL
    has no clipping and the renderer draws what lies inside. One side's length beyond
    each edge is far enough to place anything partly in view.
    """
    return -extent, 2 * extent


def size_limit(extent: int) -> int:
    """
    Return the largest size an element may have along a side of `extent` pixels.

    As far as it may reach beyond the display: an imported design made for a bigger
    display keeps its sizes, and the user moves and resizes it afterwards.
    """
    return 2 * extent


def integer(value: object, name: str, minimum: int, maximum: int) -> int:
    """Return `value` when it is an integer (not a bool) inside the range."""
    if isinstance(value, bool) or not isinstance(value, int):
        fail(f"{name} must be an integer")
    if not minimum <= value <= maximum:
        fail(f"{name} must be between {minimum} and {maximum}")
    return value


def box(value: object, width: int, height: int) -> dict[str, int]:
    """Return the frame of a widget when it may lie there on a display of this size."""
    if not isinstance(value, dict):
        fail("frame must be an object")
    return {
        "x": integer(value.get("x"), "frame.x", *reach(width)),
        "y": integer(value.get("y"), "frame.y", *reach(height)),
        "width": integer(value.get("width"), "frame.width", 1, size_limit(width)),
        "height": integer(value.get("height"), "frame.height", 1, size_limit(height)),
    }


def decimal(value: object, name: str, minimum: int, maximum: int) -> float:
    """Return `value` when it is a finite number (not a bool) inside the range."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        fail(f"{name} must be a number")
    # Neither NaN nor an infinity is between two numbers.
    if not minimum <= value <= maximum:
        fail(f"{name} must be between {minimum} and {maximum}")
    return value


ROTATIONS = (0, 90, 180, 270)
MAX_DEVICE_ID_LENGTH = 64


def rotation(value: object, name: str) -> int:
    """Return a clockwise turn, in degrees."""
    if isinstance(value, bool) or value not in ROTATIONS:
        fail(f"{name} must be one of {', '.join(map(str, ROTATIONS))}")
    return int(value)


def device_id(value: object) -> str | None:
    """Return the id of the device a dashboard is sent to, or `None` for no device."""
    if value is None:
        return None
    return string(value, "display.deviceId", MAX_DEVICE_ID_LENGTH)


def string(value: object, name: str, maximum: int = MAX_TEXT_LENGTH) -> str:
    """Return `value` stripped, when it is a non-empty string of allowed length."""
    if not isinstance(value, str):
        fail(f"{name} must be a string")
    result = value.strip()
    if not result or len(result) > maximum:
        fail(f"{name} must contain 1-{maximum} characters")
    return result


def is_data_address(value: str) -> bool:
    """Return whether an address holds its picture itself."""
    return DATA_ADDRESS.match(value) is not None


def without_picture_data(text: str) -> str:
    """Return a text to show, in which only the kind of each picture is left."""
    return DATA_IN_TEXT.sub(r"\1\2…", text)


def boolean(value: object, name: str) -> bool:
    """Return `value` when it is a bool."""
    if not isinstance(value, bool):
        fail(f"{name} must be a boolean")
    return value


def clock_time(value: object, name: str) -> time:
    """Return a time of the day, given as `HH:MM`."""
    if not isinstance(value, str) or CLOCK_TIME.fullmatch(value) is None:
        fail(f"{name} must be a time such as 22:00")
    return time.fromisoformat(value)


def color(value: object, name: str, *, allow_none: bool = False) -> str | None:
    """
    Return a color as it is stored; `None` and "transparent" only if allowed.

    That is the value of a palette, or a code such as `#12ab34` for one that none has. A
    code is always accepted, or a dashboard would break with `nativeColors` on.
    """
    if allow_none and (value is None or value == "transparent"):
        return None
    if not isinstance(value, str):
        fail(f"{name} is not a supported palette color")
    if COLOR_CODE.fullmatch(value):
        code = value.lower()
        return VALUE_BY_HEX.get(code, code)
    if value not in COLORS:
        fail(f"{name} is not a supported palette color or a code such as #12ab34")
    return value


def is_expression(value: object) -> bool:
    """Return whether a value is a Home Assistant template (`{{ }}` or `{% %}`)."""
    return isinstance(value, str) and ("{{" in value or "{%" in value)


def expression(value: object, name: str) -> str:
    """Return a template unchanged; only its type and length are checked."""
    if not is_expression(value):
        fail(f"{name} must be a template ({{{{ … }}}} or {{% … %}})")
    assert isinstance(value, str)
    if len(value) > MAX_EXPRESSION_LENGTH:
        fail(f"{name} must be at most {MAX_EXPRESSION_LENGTH} characters")
    return value


def single_expression_body(value: str) -> str | None:
    """Return the inside of a lone `{{ ... }}` template, or None for anything else."""
    text = value.strip()
    if not (text.startswith("{{") and text.endswith("}}")):
        return None
    body = text[2:-2]
    if any(token in body for token in ("{{", "}}", "{%", "%}")):
        return None
    return body.strip()
