"""Draw a gray box for each picture that may not be loaded, and remember which."""

from __future__ import annotations

from math import isfinite
from typing import TYPE_CHECKING, Any, Final

from .images import may_use_web, picture_address
from .odl import ITEM_MARK, Box
from .outside_access import Access, UnloadedPicture
from .placeholders import unloaded_picture_elements
from .widgets import common_strings

if TYPE_CHECKING:
    from collections.abc import Callable, Coroutine

    type RunJob = Callable[..., Coroutine[Any, Any, Any]]

FRAME_KEYS: Final = ("x", "y", "xsize", "ysize")
# What a box takes over from its picture.
KEPT_KEYS: Final[tuple[str, ...]] = (ITEM_MARK, "visible", "rotation")


def _frame(element: dict[str, Any]) -> Box | None:
    """Return where a picture is, or None if an Inklet gave it no plain numbers."""
    sides = [element.get(key) for key in FRAME_KEYS]
    if not all(isinstance(side, int | float) and isfinite(side) for side in sides):
        return None
    box = Box(*(round(side) for side in sides if side is not None))
    return None if box.is_empty else box


def box_instead(
    element: dict[str, Any], language: str, reason: str
) -> list[dict[str, Any]]:
    """
    Return a gray box in the place of a picture, if it has one that is known.

    `reason` is the key of what it says. Reads files the first time.
    """
    box = _frame(element)
    if box is None:
        return []
    label = common_strings(language)[reason]
    kept = {key: element[key] for key in KEPT_KEYS if key in element}
    return [{**part, **kept} for part in unloaded_picture_elements(box, label)]


class PictureGate:
    """
    Decides which pictures of one dashboard may be loaded.

    All elements of a dashboard go through it, also those that an Inklet put together,
    before anything is loaded.
    """

    def __init__(self, access: Access, language: str, run_job: RunJob) -> None:
        """`run_job` runs the measuring of the words in the boxes."""
        self._access = access
        self._language = language
        self._run_job = run_job
        self._unloaded: dict[UnloadedPicture, None] = {}

    @property
    def unloaded(self) -> tuple[UnloadedPicture, ...]:
        """Return the pictures that did not pass, each address once for each item."""
        return tuple(self._unloaded)

    async def async_pass(self, elements: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Return elements, marked with their item, with boxes for refused pictures."""
        refused = [element for element in elements if self._refuses(element)]
        if not refused:
            return elements
        for element in refused:
            address = picture_address(element) if self._access.reads_home else None
            self._unloaded[UnloadedPicture(element[ITEM_MARK], address)] = None
        boxed: list[dict[str, Any]] = await self._run_job(self._with_boxes, elements)
        return boxed

    def _refuses(self, element: dict[str, Any]) -> bool:
        address = picture_address(element)
        if address is None or self._access is Access.FULL:
            return False
        return not self._access.reads_home or may_use_web(address)

    def _with_boxes(self, elements: list[dict[str, Any]]) -> list[dict[str, Any]]:
        result: list[dict[str, Any]] = []
        for element in elements:
            if not self._refuses(element):
                result.append(element)
            else:
                result += box_instead(element, self._language, "picture_not_loaded")
        return result
