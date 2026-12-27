"""The picture of a short message: a text as large as it fits on the display."""

from __future__ import annotations

import re
from bisect import bisect_left
from typing import TYPE_CHECKING, Any, Final
from unicodedata import category

from homeassistant.util import dt as dt_util

from .battery_mark import battery_mark
from .const import DOMAIN
from .delivery import colors_of_display
from .devices import list_display_devices, png_digest, sent_picture_size
from .display_settings import fit_on, needs_battery_mark
from .exact_text import TextFitter
from .fit_elements import fitted
from .hanging_rotation import hanging_rotation
from .kept_pictures import KeptPicture
from .margins import NO_MARGINS, Margins, visible_box
from .measure import font_directories_in_use
from .odl import Box
from .palette import accent_color_for_palette
from .rendering import OdlRenderError
from .send_checks import known_name, refusal
from .upload_settings import settings_of_picture
from .validation import fail, string

if TYPE_CHECKING:
    from collections.abc import Callable

    from homeassistant.core import HomeAssistant

    from .rendering import OdlRenderService

type Element = dict[str, Any]

MAX_CHARACTERS: Final = 500
# A longer text is not even read, because that would stop Home Assistant for a while.
MAX_TYPED: Final = 10 * MAX_CHARACTERS
# Below that nobody can read it.
SMALLEST_SIZE: Final = 12
# How much stays empty at each edge, as a part of the shorter side.
EMPTY_EDGE: Final = 1 / 20
CONTROL_CHARACTER: Final = "Cc"
# Joiners and direction marks belong into a text, but alone they draw nothing.
FORMAT_CHARACTER: Final = "Cf"
WORD: Final = re.compile(r"\S+")
# Most words are not longer.
FIRST_TRY: Final = 10


def message_text(value: object) -> str:
    """
    Return the text of a message as it is drawn, or raise what is wrong with it.

    Its line breaks stay. Spaces around a line would only move it out of the middle.
    """
    if not isinstance(value, str):
        fail("message must be a string")
    is_huge = len(value) > MAX_TYPED
    lines = [] if is_huge else [_visible(line).strip() for line in value.splitlines()]
    text = "\n".join(lines)
    can_be_seen = any(
        category(character) != FORMAT_CHARACTER
        for character in text
        if not character.isspace()
    )
    return string(text if can_be_seen else "", "message", MAX_CHARACTERS)


def _visible(line: str) -> str:
    """Return a line without control characters, and with a space for a tab."""
    return "".join(
        character
        for character in line.replace("\t", " ")
        if category(character) != CONTROL_CHARACTER
    )


def message_box(size: tuple[int, int], hidden: Margins) -> Box:
    """Return the room for the text, beside what the frame of the display hides."""
    visible = visible_box(size, hidden)
    edge = round(min(visible.width, visible.height) * EMPTY_EDGE)
    return Box(
        visible.x + edge,
        visible.y + edge,
        visible.width - 2 * edge,
        visible.height - 2 * edge,
    )


def message_element(message: str, box: Box) -> Element:
    """
    Return the text of `message_text`, as large as it fits into the box.

    It is never refused because of a small display. At the smallest size a word that is
    too long goes on in the next line, and what has no room is cut off.

    This reads font files: call it from an executor job.
    """
    fitter = TextFitter(font_directories_in_use())
    element = {
        "type": "text",
        "value": message,
        "x": box.x + box.width // 2,
        "y": box.y + box.height // 2,
        "anchor": "mm",
        "align": "center",
        "color": "black",
        "size": max(SMALLEST_SIZE, box.height),
    }
    fitted = fitter.fit(
        element, width=box.width, height=box.height, min_size=SMALLEST_SIZE
    )
    if not fitted.shortages:
        return fitted.element
    smallest = {**element, "size": SMALLEST_SIZE}

    def fits(part: str) -> bool:
        return not fitter.fit({**smallest, "value": part}, width=box.width).shortages

    line_count = _line_count(smallest, box.height, fitter)
    shortened = {
        **smallest,
        "value": _with_broken_words(message, line_count, fits),
        "max_lines": line_count,
    }
    return fitter.fit(shortened, width=box.width).element


def _with_broken_words(
    message: str, line_count: int, fits: Callable[[str], bool]
) -> str:
    """
    Return the message with a line break wherever a word leaves its line.

    After `line_count` of them the rest is below the last line, so it stays as it is.
    """
    lines: list[str] = []
    line_start = 0
    for word in WORD.finditer(message):
        start = word.start()
        while len(lines) < line_count:
            start += _fitting_length(message[start : word.end()], fits)
            if start == word.end():
                break
            lines.append(message[line_start:start])
            line_start = start
    return "\n".join([*lines, message[line_start:]])


def _fitting_length(word: str, fits: Callable[[str], bool]) -> int:
    """
    Return how many letters of a word have room in one line, at least one.

    It begins with few letters, because a word can be as long as the whole message.
    """
    end = FIRST_TRY
    while fits(word[:end]):
        if end >= len(word):
            return len(word)
        end *= 2

    def is_too_long(length: int) -> bool:
        return not fits(word[:length])

    return max(1, bisect_left(range(1, end), True, key=is_too_long))  # noqa: FBT003


def _line_count(element: Element, height: int, fitter: TextFitter) -> int:
    """Return how many lines of a text have room, at least one."""
    one, two = (
        fitter.fit({**element, "value": lines}).box.height for lines in ("A", "A\nA")
    )
    return max(1, 1 + (height - one) // (two - one))


async def async_draw_message(
    hass: HomeAssistant, device_id: str, message: str
) -> KeptPicture:
    """
    Return the picture of a message for a display.

    `message` is what `message_text` returned. It is upright and beside the frame, as a
    dashboard would be, and has the same mark if the battery is low.

    Nothing that comes out of here says anything of the text, because errors are logged.
    """
    devices = {device["id"]: device for device in list_display_devices(hass)}
    device = devices.get(device_id)
    if device is None:
        raise refusal("display_unavailable", display=known_name(hass, device_id))
    try:
        return await _async_draw(hass, device, message)
    except Exception:  # noqa: BLE001, S110 - the error may quote the text
        pass
    # Raised here and not above, or it would still lead to the first one.
    raise OdlRenderError("The picture of the message could not be drawn")


async def _async_draw(
    hass: HomeAssistant, device: dict[str, Any], message: str
) -> KeptPicture:
    begun_at = dt_util.utcnow()
    device_id, size = device["id"], (device["width"], device["height"])
    renderer: OdlRenderService = hass.data[DOMAIN].renderer
    rotation = hanging_rotation(hass, device_id)
    sent = {"width": size[0], "height": size[1], "rotation": rotation}
    # A quarter turn swaps the sides, whether it is there or back.
    width, height = sent_picture_size({"display": sent})
    upright = {"width": width, "height": height, "rotation": rotation}
    fit = fit_on(hass, {"display": upright}, device_id)
    box = message_box((width, height), NO_MARGINS if fit is None else fit.hidden)
    elements = [await renderer.async_run_job(message_element, message, box)]
    accent_color = accent_color_for_palette(device["palette"])
    if needs_battery_mark(hass, device_id):
        mark = battery_mark(width, height, accent_color)
        if fit is not None:
            mark = await renderer.async_run_job(fitted, mark, fit)
        elements += mark
    result = await renderer.async_render(
        width=width,
        height=height,
        elements=elements,
        background="white",
        accent_color=accent_color,
        rotation=rotation,
        colors=colors_of_display(hass, device_id, device["palette"]),
    )
    digest = png_digest(result.png)
    settings = settings_of_picture(result)
    return KeptPicture(result.png, digest, settings, size, rotation, begun_at)
