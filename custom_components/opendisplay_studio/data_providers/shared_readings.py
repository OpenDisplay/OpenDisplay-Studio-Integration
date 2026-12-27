"""What is read once for all pictures of a dashboard that are drawn for one send."""

from __future__ import annotations

from copy import deepcopy
from functools import cached_property
from typing import TYPE_CHECKING, Any

from homeassistant.util import dt as dt_util

if TYPE_CHECKING:
    from datetime import datetime

    from .resolver import RequestKey


class SharedReadings:
    """
    The time and the data that these pictures show.

    There is one for each display, and a second one if the first was only compared. The
    data about a display has its ID in the key, so another one never gets it.

    Data is copied on its way in and out, because an Inklet can change what it is given.
    """

    def __init__(self) -> None:
        """Start without data."""
        self._readings: dict[RequestKey, Any] = {}

    @cached_property
    def started_at(self) -> datetime:
        """When the reading for the first picture began, in UTC."""
        return dt_util.utcnow()

    @cached_property
    def now(self) -> datetime:
        """When the first picture was drawn, in local time."""
        return dt_util.now()

    def keep(self, key: RequestKey, reading: Any) -> None:
        """Remember what a source returned, unless it cannot be copied."""
        copy = copy_of(reading)
        if copy is not None:
            self._readings[key] = copy

    def get(self, key: RequestKey) -> Any | None:
        """Return what a source returned for an earlier picture, if that is known."""
        reading = self._readings.get(key)
        return None if reading is None else copy_of(reading)


def copy_of(reading: Any) -> Any | None:
    """Return a copy of a reading, or None if it cannot be copied."""
    try:
        return deepcopy(reading)
    # A package can return anything, also what cannot be copied.
    except BaseException:  # noqa: BLE001
        return None
