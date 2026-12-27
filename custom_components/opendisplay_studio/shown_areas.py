"""
The touch areas of the picture that each display shows, as far as that is certain.

A tap must never start what is no longer there. So whenever Studio cannot know what is
on the glass, a display has no areas until the next picture that surely arrived.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, cast

from homeassistant.core import callback
from homeassistant.util import dt as dt_util

from .const import DOMAIN
from .devices import image_states, panel_setup, pixels_per_mm
from .odl import Box
from .touch_areas import fingertip
from .touch_point import SentAreas

if TYPE_CHECKING:
    from datetime import datetime

    from homeassistant.core import HomeAssistant

    from .delivery import RenderedDashboard
    from .delivery_record import Delivery
    from .devices import Drawing
    from .quarter_turn import Point
    from .sent_pictures import SentPictures
    from .touch_areas import TouchArea
    from .touch_point import PanelSetup


@dataclass(slots=True)
class _Picture:
    """The newest picture for a display, and what can be touched on it."""

    areas: SentAreas | None
    # As it was when the picture was sent.
    panel: PanelSetup | None
    # Whether it surely is there.
    has_arrived: bool = False
    # What the image entities said then. Empty if they could not tell.
    image_states: tuple[str, ...] = ()
    # When it, or what can be touched on it, last became another one.
    changed_at: datetime = field(default_factory=dt_util.utcnow)


def sent_areas(
    hass: HomeAssistant,
    device_id: str,
    dashboard: dict[str, Any],
    rendered: RenderedDashboard,
) -> SentAreas:
    """Return the touch areas of a picture that was drawn for a display."""
    display = dashboard["display"]
    size = (display["width"], display["height"])
    fit = rendered.traits.fit
    return SentAreas(
        rendered.touch_areas,
        size,
        display["rotation"],
        fit.window if fit else Box(0, 0, *size),
        fingertip(pixels_per_mm(hass, device_id), fit, size),
    )


class ShownAreas:
    """
    Follows what each display shows, and keeps the touch areas of that.

    They are in memory only: after a restart a display has none until its next picture.
    """

    def __init__(self, hass: HomeAssistant) -> None:
        """Know no areas."""
        self._hass = hass
        self._pictures: dict[str, _Picture] = {}

    @property
    def _sent_pictures(self) -> SentPictures:
        return cast("SentPictures", self._hass.data[DOMAIN].sent_pictures)

    def of(self, device_id: str) -> SentAreas | None:
        """Return the areas on a display, None while nobody knows what it shows."""
        picture = self._pictures.get(device_id)
        if (
            picture is None
            or not picture.has_arrived
            or self._sent_pictures.is_sending(device_id)
            or self._sent_pictures.waiting(device_id)
            or panel_setup(self._hass, device_id) != picture.panel
        ):
            return None
        # An entity that could tell must still say the same. After a reload of
        # OpenDisplay it knows of no picture.
        states = picture.image_states
        is_same = not states or states == image_states(self._hass, device_id)
        return picture.areas if is_same else None

    def touched(
        self, device_id: str, point: Point, began_at: datetime
    ) -> TouchArea | None:
        """
        Return the area at a point that the display told, if there is one.

        `began_at` is when the finger came down. If that was before the last change, the
        person saw something else.
        """
        areas = self.of(device_id)
        picture = self._pictures.get(device_id)
        if areas is None or picture is None or picture.panel is None:
            return None
        if began_at < picture.changed_at:
            return None
        return areas.touched(point, picture.panel)

    @callback
    def note_change(self, delivery: Delivery, _has_ended_waiting: bool) -> None:  # noqa: FBT001
        """
        Take in what became of a picture.

        The one before is given up when the next one begins. If that fails or has to
        wait, a part of it may be there, or all of it without an answer.
        """
        device_id = delivery.device_id
        if delivery.status == "sending":
            panel = panel_setup(self._hass, device_id)
            self._pictures[device_id] = _Picture(delivery.areas, panel)
            return
        picture = self._pictures.get(device_id)
        if picture is None:
            return
        # An older one that ends late may have replaced the newest.
        is_newest = self._sent_pictures.is_newest(delivery)
        picture.has_arrived = is_newest and delivery.status == "delivered"
        picture.image_states = image_states(self._hass, device_id, even_if_pending=True)
        picture.changed_at = dt_util.utcnow()

    @callback
    def note_same_picture(self, device_id: str, drawing: Drawing) -> None:
        """Take the areas of a picture that a display has or gets already."""
        picture = self._pictures.get(device_id)
        latest = self._sent_pictures.latest(device_id)
        if picture is None or latest is None or latest.digest != drawing.digest:
            return
        is_outdated = self._sent_pictures.newer_than(drawing.request, device_id)
        if picture.areas != drawing.areas and not is_outdated:
            picture.areas = drawing.areas
            picture.changed_at = dt_util.utcnow()

    @callback
    def note_other_sender(self, device_ids: list[str] | None) -> None:
        """
        Forget what is on displays to which something else sends.

        None may mean any. Then the image entity tells which one it was, if there is
        one.
        """
        if device_ids is None:
            device_ids = [
                device_id
                for device_id, picture in self._pictures.items()
                if not picture.image_states
            ]
        for device_id in device_ids:
            self.forget(device_id)

    def forget(self, device_id: str) -> None:
        """Rely no longer on what a display shows."""
        self._pictures.pop(device_id, None)
