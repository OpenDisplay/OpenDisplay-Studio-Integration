"""
The touch areas of the picture that each display shows, as far as that is certain.

A tap must never start what is no longer there. So whenever Studio cannot know what is
on the glass, a display has no areas until the next picture that surely arrived.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from math import inf
from time import monotonic
from typing import TYPE_CHECKING, Any, Final, cast

from homeassistant.core import callback
from homeassistant.util import dt as dt_util

from .const import DOMAIN, LOGGER
from .devices import image_states, list_display_ids, panel_setup, pixels_per_mm
from .odl import Box
from .sent_pictures import OTHER_SENDER_SECONDS
from .stored_areas import areas_as_dict, restored_areas
from .touch_areas import fingertip
from .touch_point import SentAreas
from .validation import DashboardValidationError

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

# The one of OpenDisplay whose state is the time of the last picture.
IMAGE_ENTITY: Final = ("image", "display_content")


@dataclass(slots=True)
class _Picture:
    """The newest picture for a display, and what can be touched on it."""

    areas: SentAreas | None
    # As it was when the picture was sent.
    panel: PanelSetup | None
    # The ID and the name of the dashboard with these areas. None after a restart.
    dashboard: tuple[str, str] | None = None
    # Whether it surely is there.
    has_arrived: bool = False
    # What the image entities said then. Empty if they could not tell.
    image_states: tuple[str, ...] = ()
    # When it, or what can be touched on it, last became another one.
    changed_at: datetime = field(default_factory=dt_util.utcnow)
    # Whether Studio sent it before Home Assistant was restarted.
    is_restored: bool = False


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

    A restart of Home Assistant changes no display, so `DeliveryTimes` stores them.
    """

    def __init__(self, hass: HomeAssistant) -> None:
        """Know no areas."""
        self._hass = hass
        self._pictures: dict[str, _Picture] = {}
        # Where something else has sent, so that no older areas are restored there, and
        # when it called for that. Nothing tells how long such a call goes on.
        self._called_by_others_at: dict[str, float] = {}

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
        # An entity that could tell must still say the same.
        states = picture.image_states
        is_same = not states or states == image_states(self._hass, device_id)
        return picture.areas if is_same else None

    def dashboard(self, device_id: str) -> tuple[str, str] | None:
        """Return the ID and the name of the dashboard whose areas count, if any."""
        if self.of(device_id) is None:
            return None
        if known := self._pictures[device_id].dashboard:
            return known
        send = self._hass.data[DOMAIN].send_log.last_shown(device_id)
        return (send.dashboard_id, send.dashboard_name) if send else None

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
            # First of all, so that an error does not leave it there.
            self.forget(device_id)
            panel = panel_setup(self._hass, device_id)
            dashboard = (delivery.dashboard_id, delivery.dashboard_name)
            self._pictures[device_id] = _Picture(delivery.areas, panel, dashboard)
            return
        picture = self._pictures.get(device_id)
        if picture is None:
            return
        picture.has_arrived = False
        picture.changed_at = dt_util.utcnow()
        picture.image_states = image_states(self._hass, device_id, even_if_pending=True)
        # An older one that ends late may have replaced the newest.
        is_newest = self._sent_pictures.latest(device_id) is delivery
        # So may one of another sender who began before, if no image entity can tell.
        called_at = self._called_by_others_at.get(device_id, -inf)
        may_be_followed = (
            not picture.image_states and monotonic() - called_at < OTHER_SENDER_SECONDS
        )
        is_there = is_newest and delivery.status == "delivered"
        picture.has_arrived = is_there and not may_be_followed

    @callback
    def note_same_picture(self, device_id: str, drawing: Drawing) -> None:
        """Take the areas of a picture that a display has or gets already."""
        picture = self._pictures.get(device_id)
        latest = self._sent_pictures.latest(device_id)
        if picture is None or latest is None or latest.digest != drawing.digest:
            return
        is_outdated = self._sent_pictures.newer_than(drawing.request, device_id)
        if is_outdated:
            return
        picture.dashboard = (drawing.dashboard_id, drawing.dashboard_name)
        if picture.areas != drawing.areas:
            picture.areas = drawing.areas
            picture.changed_at = dt_util.utcnow()

    @callback
    def note_other_sender(self, device_ids: list[str] | None) -> None:
        """Forget what is on displays to which something else sends, None for any."""
        if device_ids is None:
            device_ids = [*self._pictures, *list_display_ids(self._hass)]
        self._called_by_others_at.update(dict.fromkeys(device_ids, monotonic()))
        for device_id in device_ids:
            self.forget(device_id)

    @callback
    def note_image_entities(self) -> None:
        """
        Forget what is from before a restart where an image entity tells of a picture.

        It knows of none after a restart, so that one is from something else, also while
        it waits. A reload of OpenDisplay makes the entity forget it again.
        """
        for device_id in list_display_ids(self._hass):
            if image_states(self._hass, device_id, even_if_pending=True):
                self._called_by_others_at.setdefault(device_id, -inf)
                picture = self._pictures.get(device_id)
                if picture is not None and picture.is_restored:
                    self.forget(device_id)

    def stored(self, device_id: str) -> dict[str, Any] | None:
        """Return what is written for a display, None without areas that count now."""
        areas = self.of(device_id)
        panel = panel_setup(self._hass, device_id)
        return areas_as_dict(areas, panel) if areas and panel and areas.areas else None

    def restore(self, stored: dict[str, Any]) -> None:
        """Take in what was written for each display, and leave out what is damaged."""
        damaged = 0
        for device_id, value in stored.items():
            if device_id in self._called_by_others_at:
                continue
            try:
                areas, panel = restored_areas(value)
            except DashboardValidationError:
                damaged += 1
                continue
            restored = _Picture(areas, panel, has_arrived=True, is_restored=True)
            self._pictures.setdefault(device_id, restored)
        if damaged:
            LOGGER.warning(
                "The touch areas on %d displays could not be read. Taps on them do "
                "nothing until their next picture",
                damaged,
            )

    def forget(self, device_id: str) -> None:
        """Rely no longer on what a display shows."""
        self._pictures.pop(device_id, None)
