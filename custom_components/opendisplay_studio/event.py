"""An event for each tap on a touch area and each swipe on a display."""

from __future__ import annotations

from typing import TYPE_CHECKING, Final, override

from homeassistant.components.event import EventEntity
from homeassistant.const import STATE_UNAVAILABLE
from homeassistant.core import callback
from homeassistant.util import dt as dt_util

from .devices import panel_setup, pixels_per_mm
from .display_entities import DisplayEntity, async_add_to_displays
from .followed_entities import async_follow_entities, find_entity
from .rule_triggers import press_in
from .send_checks import fits, last_display_size
from .touch_areas import USUAL_PIXELS_PER_MM
from .touch_gesture import SWIPES, Finger, swipe_between
from .touch_point import turned_back

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant, State
    from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

    from . import OpenDisplayStudioConfigEntry
    from .quarter_turn import Point
    from .touch_gesture import Stroke

PARALLEL_UPDATES: Final = 0
# What OpenDisplay from HACS has for the first touch controller of a display. The one in
# Home Assistant tells nothing of touch.
TOUCH_ENTITY: Final = ("event", "touch_0")


async def async_setup_entry(
    hass: HomeAssistant,
    entry: OpenDisplayStudioConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Add one to each display that tells of touch."""

    def has_touch(device_id: str) -> bool:
        return find_entity(hass, device_id, *TOUCH_ENTITY) is not None

    async_add_to_displays(hass, entry, TouchEvent, async_add_entities, has_touch)


class TouchEvent(DisplayEntity[list[str]], EventEntity):
    """
    Tells once of each tap and each swipe, when the finger goes up.

    The name of the touch area is the type of the event: a trigger of Home Assistant can
    choose a type, but no attribute.
    """

    def __init__(self, hass: HomeAssistant, device_id: str) -> None:
        """Know which areas there are."""
        super().__init__(hass, device_id, "touch")
        self._finger = Finger()
        # What the entity of OpenDisplay said last.
        self._told: State | None = None

    @override
    def _read(self) -> list[str]:
        """Return the swipes, and the areas that the display can show or shows now."""
        size = last_display_size(self.hass, self._device_id)
        names = {
            name
            for dashboard in self._studio.dashboards.summaries()
            if fits(
                self._device_id, size, dashboard.own_display, dashboard.picture_size
            )
            for name in dashboard.touch_names
        }
        if shown := self._studio.shown_areas.of(self._device_id):
            names.update(area.name for area in shown.areas)
        return [*SWIPES, *sorted(names)]

    @property
    @override
    def event_types(self) -> list[str]:
        """The swipes and the names of the areas."""
        return self._shown

    @override
    async def async_added_to_hass(self) -> None:
        """Follow the finger too."""
        await super().async_added_to_hass()
        self._look_at_finger()
        self.async_on_remove(
            async_follow_entities(self.hass, *TOUCH_ENTITY, self._look_at_finger)
        )

    @callback
    def _look_at_finger(self) -> None:
        """Take in what OpenDisplay tells, but not that its entity comes back."""
        entity_id = find_entity(self.hass, self._device_id, *TOUCH_ENTITY)
        before, now = self._told, self.hass.states.get(entity_id) if entity_id else None
        self._told = now
        if now is None or now.state == STATE_UNAVAILABLE:
            # Nobody knows what the finger does meanwhile.
            self._finger = Finger()
            return
        fired = {"entity_id": entity_id, "from_state": before, "to_state": now}
        if press_in({"trigger": fired}) != "pressed":
            return
        kind, x, y = (now.attributes.get(key) for key in ("event_type", "x", "y"))
        if not isinstance(kind, str) or type(x) is not int or type(y) is not int:
            return
        sent_pictures = self._studio.sent_pictures
        # What began before or during an upload counts for nothing.
        if sent_pictures.is_sending(self._device_id):
            return
        stroke = self._finger.note(kind, (x, y), dt_util.utcnow())
        latest = sent_pictures.latest(self._device_id)
        changes = (
            latest.started_at if latest else None,
            # Also of a picture that waited.
            sent_pictures.delivered_at(self._device_id),
        )
        if stroke and all(at is None or at < stroke.began_at for at in changes):
            self._tell(stroke)

    def _tell(self, stroke: Stroke) -> None:
        """Trigger the event for a finger that went up, if it is a tap or a swipe."""
        fineness = pixels_per_mm(self.hass, self._device_id) or USUAL_PIXELS_PER_MM
        is_tap = stroke.is_tap(fineness)
        kind = self._tapped(stroke) if is_tap else self._swiped(stroke, fineness)
        if kind is None:
            return
        # Nothing tells when the picture is certain again. Its dashboard may be gone.
        self._shown = self._read()
        shown = self._studio.shown_areas.dashboard(self._device_id) or (None, None)
        about: dict[str, str | int | None] = {
            "dashboard_id": shown[0],
            "dashboard": shown[1],
        }
        if is_tap:
            about |= {"area": kind, "x": stroke.end[0], "y": stroke.end[1]}
        self._trigger_event(kind, about)
        self.async_write_ha_state()

    def _tapped(self, stroke: Stroke) -> str | None:
        """Return the name of the area in which the finger came down and went up."""
        first, last = (
            self._studio.shown_areas.touched(self._device_id, point, stroke.began_at)
            for point in (stroke.start, stroke.end)
        )
        return first.name if first is not None and first == last else None

    def _swiped(self, stroke: Stroke, fineness: float) -> str | None:
        """Return the swipe as somebody sees it who looks at the dashboard."""
        panel = panel_setup(self.hass, self._device_id)
        if panel is None:
            return None
        shown = self._studio.shown_areas.of(self._device_id)
        turns = (panel.rotation, shown.rotation if shown else 0)

        def seen(point: Point) -> Point:
            size = (panel.width, panel.height)
            for turn in turns:
                point, size = turned_back(point, size, turn)
            return point

        return swipe_between(seen(stroke.start), seen(stroke.end), fineness)
