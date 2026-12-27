"""The picture of a media folder whose turn it is, for a photo frame."""

from __future__ import annotations

import os
from datetime import date, datetime, time
from heapq import nsmallest
from random import Random
from typing import TYPE_CHECKING, Any, Final, override

from homeassistant.util import dt as dt_util

from custom_components.opendisplay_studio.images import (
    MEDIA_PREFIX,
    ImageSourceError,
    local_path,
)
from custom_components.opendisplay_studio.sdk.changes import in_utc

from . import DataProvider, missing_source

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

PICTURE_ENDINGS: Final = (".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp")
MAX_PICTURES: Final = 5000
HOURS_PER_DAY: Final = 24
# How long each picture is shown.
HOURS_BY_CHANGE: Final = {"hour": 1, "6_hours": 6, "day": 24, "week": 7 * 24}


class MediaFolderProvider(DataProvider):
    """
    The picture that is shown now from a folder, and until when.

    The source is the path of any picture in the folder, `/media/<source>/…`. That
    picture need not exist any more.

    Which one it is depends only on the time and the files. So nothing is stored, and
    all displays and the editor show the same one, also after a restart.
    """

    name = "media_folder"

    @override
    async def async_fetch(
        self,
        hass: HomeAssistant,
        source_id: str,
        params: dict[str, Any],
        language: str,
    ) -> dict[str, Any]:
        del language
        number, until = period(dt_util.now(), HOURS_BY_CHANGE[params["change"]])
        folder = source_id.rpartition("/")[0]
        is_mixed = params["order"] == "mixed"

        def choose() -> dict[str, Any]:
            # The errors can have the path, which says something about the home.
            try:
                pictures = _pictures_in(hass, folder)
            except ImageSourceError, OSError:
                return self.placeholder(source_id)
            picture = picture_in_turn(pictures, number, is_mixed=is_mixed)
            return {
                "id": source_id,
                "missing": False,
                "picture": picture and f"{folder}/{picture}",
                "until": until if len(pictures) > 1 else None,
            }

        return await hass.async_add_executor_job(choose)

    @override
    def entities_read(self, source_id: str, value: dict[str, Any]) -> set[str]:
        """Return nothing: a folder is no entity."""
        return set()

    @override
    def next_change(self, source_id: str, value: dict[str, Any]) -> datetime | None:
        """Return when it is the turn of the next picture."""
        until: datetime | None = value["until"]
        return until

    @override
    def placeholder(self, source_id: str) -> dict[str, Any]:
        return {**missing_source(source_id), "picture": None, "until": None}


def period(now: datetime, hours: int) -> tuple[int, datetime]:
    """
    Return the number of the period that `now` is in, and when that ends, in UTC.

    Counted is what the clock on the wall shows, from a Monday on, so that a day begins
    at midnight. An hour that comes twice in autumn is one period.
    """
    hours_before = (now.toordinal() - 1) * HOURS_PER_DAY + now.hour
    number = hours_before // hours
    days, hour = divmod((number + 1) * hours, HOURS_PER_DAY)
    end = datetime.combine(date.fromordinal(days + 1), time(hour), now.tzinfo)
    return number, in_utc(end)


def _pictures_in(hass: HomeAssistant, folder: str) -> list[str]:
    """Return the names of the pictures in a folder, in their order."""
    if not folder.startswith(MEDIA_PREFIX):
        raise ImageSourceError("only the media of Home Assistant can be used")
    with os.scandir(local_path(hass, folder)) as entries:
        names = (entry.name for entry in entries if _is_picture(entry))
        # So that not all names of a very large folder are in the memory.
        return nsmallest(MAX_PICTURES, names, key=lambda name: (name.casefold(), name))


def _is_picture(entry: os.DirEntry[str]) -> bool:
    """Tell a picture by its name. A link can lead out of the folder, so it is none."""
    name = entry.name
    return (
        name.lower().endswith(PICTURE_ENDINGS)
        and not name.startswith(".")
        # A name that is no proper text could not be sent to the panel.
        and name.encode(errors="ignore").decode() == name
        and entry.is_file(follow_symlinks=False)
    )


def picture_in_turn(names: list[str], number: int, *, is_mixed: bool) -> str | None:
    """Return the picture of a period. Each comes once before the first comes again."""
    if not names:
        return None
    count = len(names)
    finished_rounds, place = divmod(number, count)
    # Two pictures can only take turns, or one would come twice in a row.
    if is_mixed and count > 2:
        place = _mixed_places(count, finished_rounds)[place]
    return names[place]


def _mixed_places(count: int, number: int) -> list[int]:
    """Return the order of a round. No picture ends one and begins the next."""
    places = _shuffled(count, number)
    if places[0] == _shuffled(count, number - 1)[-1]:
        places[:2] = places[1::-1]
    return places


def _shuffled(count: int, seed: int) -> list[int]:
    places = list(range(count))
    Random(seed).shuffle(places)  # noqa: S311 - this protects nothing
    return places
