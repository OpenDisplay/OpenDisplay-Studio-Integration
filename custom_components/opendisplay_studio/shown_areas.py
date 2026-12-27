"""
The touch areas of the picture that each display shows, as far as that is certain.

A tap must never start what is no longer there. So whenever Studio cannot know what is
on the glass, a display has no areas until the next picture that surely arrived.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, NamedTuple, cast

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


class _Shown(NamedTuple):
    """What can be touched on a display now."""

    sent: SentAreas
    # As it was when the picture was sent.
    panel: PanelSetup
    # What the image entities said then. Empty if they could not tell.
    image_states: tuple[str, ...]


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
        self._shown: dict[str, _Shown] = {}
        # Of the newest upload to each display, when it began.
        self._panels: dict[str, PanelSetup | None] = {}
        # When the picture on a display may have changed last.
        self._changed_at: dict[str, datetime] = {}

    @property
    def _sent_pictures(self) -> SentPictures:
        return cast("SentPictures", self._hass.data[DOMAIN].sent_pictures)

    def of(self, device_id: str) -> SentAreas | None:
        """Return the areas on a display, None while nobody knows what it shows."""
        shown = self._shown.get(device_id)
        if shown is None or self._sent_pictures.is_sending(device_id):
            return None
        if panel_setup(self._hass, device_id) != shown.panel:
            return None
        return None if self._has_moved(device_id, shown) else shown.sent

    def touched(
        self, device_id: str, point: Point, began_at: datetime
    ) -> TouchArea | None:
        """
        Return the area at a point that the display told, if there is one.

        `began_at` is when the finger came down. If that was before the last picture,
        the person saw another one.
        """
        areas = self.of(device_id)
        changed_at = self._changed_at.get(device_id)
        if areas is None or (changed_at is not None and began_at < changed_at):
            return None
        return areas.touched(point, self._shown[device_id].panel)

    @callback
    def note_change(self, delivery: Delivery, _has_ended_waiting: bool) -> None:  # noqa: FBT001
        """Take in what became of a picture."""
        device_id = delivery.device_id
        shown = self._shown.get(device_id)
        if delivery.status == "sending":
            self._panels[device_id] = panel_setup(self._hass, device_id)
            if shown is not None and self._has_moved(device_id, shown):
                self.forget(device_id)
            return
        self._changed_at[device_id] = dt_util.utcnow()
        if delivery.status == "queued" and shown is not None:
            # The old picture is still there, but the image entity tells of this one.
            states = image_states(self._hass, device_id, even_if_pending=True)
            self._shown[device_id] = shown._replace(image_states=states)
        elif delivery.status not in ("queued", "dropped"):
            self._take(delivery)

    @callback
    def note_same_picture(self, device_id: str, drawing: Drawing) -> None:
        """Take the areas of a picture that a display has or gets already."""
        delivery = self._sent_pictures.latest(device_id)
        if delivery is None or delivery.digest != drawing.digest:
            return
        delivery.areas = drawing.areas
        if delivery.status == "delivered":
            self._take(delivery)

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
                for device_id, shown in self._shown.items()
                if not shown.image_states
            ]
        for device_id in device_ids:
            self.forget(device_id)

    def forget(self, device_id: str) -> None:
        """Rely no longer on what a display shows."""
        self._shown.pop(device_id, None)

    def _take(self, delivery: Delivery) -> None:
        """Keep the areas of a picture that surely is on its display, or none."""
        device_id = delivery.device_id
        panel = self._panels.get(device_id)
        self._shown.pop(device_id, None)
        if (
            delivery.status == "delivered"
            and delivery.areas is not None
            and panel is not None
            and self._sent_pictures.is_newest(delivery)
        ):
            states = image_states(self._hass, device_id, even_if_pending=True)
            self._shown[device_id] = _Shown(delivery.areas, panel, states)

    def _has_moved(self, device_id: str, shown: _Shown) -> bool:
        """Return whether the image entity of a display tells of another picture."""
        states = image_states(self._hass, device_id)
        return bool(states and shown.image_states) and states != shown.image_states
