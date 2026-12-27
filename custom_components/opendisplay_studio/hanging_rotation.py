"""How a display hangs, for a picture that is of no dashboard."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Final

from .const import DOMAIN
from .devices import sent_picture_size

if TYPE_CHECKING:
    from collections.abc import Iterator

    from homeassistant.core import HomeAssistant

    from . import OpenDisplayStudioData

# The results of a send after which the display shows its dashboard, as far as known.
SHOWN: Final = frozenset({"delivered", "unconfirmed"})


def hanging_rotation(hass: HomeAssistant, device_id: str) -> int:
    """
    Return how far a picture is turned clockwise to be upright on a display.

    Only dashboards know that. The one that the display should show counts first, then
    the last one that a send showed there, then those that were made for it, if they
    agree.
    """
    studio: OpenDisplayStudioData = hass.data[DOMAIN]
    for dashboard_id in _shown_dashboards(studio, device_id):
        dashboard = studio.dashboards.get(dashboard_id)
        if dashboard is not None:
            return int(dashboard["display"]["rotation"])
    rotations = {
        int(dashboard["display"]["rotation"])
        for dashboard in studio.dashboards.list()
        if dashboard["display"]["deviceId"] == device_id
    }
    return rotations.pop() if len(rotations) == 1 else 0


def upright_display(hass: HomeAssistant, device: dict[str, Any]) -> dict[str, int]:
    """Return the display of a dashboard that fills this one and is upright on it."""
    rotation = hanging_rotation(hass, device["id"])
    sent = {"width": device["width"], "height": device["height"], "rotation": rotation}
    # A quarter turn swaps the sides, whether it is there or back.
    width, height = sent_picture_size({"display": sent})
    return {"width": width, "height": height, "rotation": rotation}


def _shown_dashboards(studio: OpenDisplayStudioData, device_id: str) -> Iterator[str]:
    """Go through what a display should show and what it showed, the newest first."""
    normal_id = studio.schedules.normal_dashboard_id(device_id)
    if normal_id is not None:
        yield normal_id
    for send in studio.send_log.sends(device_id):
        if send.result in SHOWN:
            yield send.dashboard_id
