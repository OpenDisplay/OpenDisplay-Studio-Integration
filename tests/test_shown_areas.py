"""A tap counts only for the picture that a display shows, and at the right place."""

from __future__ import annotations

import asyncio
from datetime import timedelta
from io import BytesIO
from typing import TYPE_CHECKING, Any

import pytest
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.core import Context
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import device_registry as dr
from homeassistant.util import dt as dt_util
from opendisplay.device import _rotate_source_image
from opendisplay.models.enums import Rotation
from PIL import Image

from custom_components.opendisplay_studio.const import DOMAIN
from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.delivery import async_render_for_displays
from custom_components.opendisplay_studio.devices import panel_setup
from custom_components.opendisplay_studio.resending import async_resend
from custom_components.opendisplay_studio.shown_areas import sent_areas
from custom_components.opendisplay_studio.widgets import DEFAULT_REGISTRY

from . import test_delivery_status as delivering
from .test_display_margins import hide
from .test_send_dashboard import LANDSCAPE, add_display, design, entry_of, send
from .test_touch_areas import black, touchable

if TYPE_CHECKING:
    from collections.abc import Awaitable, Callable

    from homeassistant.core import HomeAssistant

    from custom_components.opendisplay_studio import OpenDisplayStudioData

    from .test_delivery_status import Panel, SleepingDisplays

pytestmark = pytest.mark.usefixtures("unpaced")

now = delivering.now
started = delivering.started
hall = delivering.hall
displays = delivering.displays
panel = delivering.panel

TURNS = [0, 90, 180, 270]
BOX = (520, 60, 190, 70)
INSIDE = (600, 100)
A_MOMENT = timedelta(seconds=1)
BLACK, WHITE = 0, 255
FINGER = 45


def with_area(name: str, width: int = BOX[2], **display: Any) -> dict[str, Any]:
    """Return a dashboard that is black only where its touch area is."""
    area = touchable(black("area", *BOX[:2], width, BOX[3]), name)
    return {**design(**display), "items": [area]}


def shades(picture: Image.Image, x: int, y: int, reach: int) -> tuple[float, float]:
    """Return the darkest and the lightest shade up to some pixels around one."""
    width, height = picture.size
    left, top = max(0, x - reach), max(0, y - reach)
    right, bottom = min(width, x + reach + 1), min(height, y + reach + 1)
    darkest, lightest = picture.crop((left, top, right, bottom)).getextrema()
    return darkest, lightest  # type: ignore[return-value]


class TestFromTheGlassToTheDashboard:
    # Margins come before both turns, so one turn of the panel is enough with them.
    @pytest.mark.parametrize(
        ("rotation", "panel_rotation", "has_margins"),
        [
            *((rotation, panel, False) for rotation in TURNS for panel in TURNS),
            *((rotation, 90, True) for rotation in TURNS),
        ],
    )
    async def test_a_point_is_in_the_area_where_the_panel_is_black(
        self,
        hass: HomeAssistant,
        studio: OpenDisplayStudioData,
        rotation: int,
        panel_rotation: int,
        has_margins: bool,  # noqa: FBT001
    ) -> None:
        """The picture is turned by Studio, and then by the library of OpenDisplay."""
        is_upright = (rotation + panel_rotation) % 180
        size = LANDSCAPE[::-1] if is_upright else LANDSCAPE
        device_id = add_display(hass, "Hall", size, turned_by=panel_rotation)
        if has_margins:
            filled = LANDSCAPE[::-1] if rotation % 180 else LANDSCAPE
            hidden = {"top": 30, "right": 11, "bottom": 5, "left": 64}
            await hide(studio, device_id, filled, **hidden)
        dashboard = validate_dashboard(
            with_area("Lamp", rotation=rotation), DEFAULT_REGISTRY
        )
        drawn = await async_render_for_displays(hass, dashboard, device_ids=[device_id])
        rendered = drawn[device_id]
        sent = Image.open(BytesIO(rendered.picture.png)).convert("L")
        glass = _rotate_source_image(sent, Rotation(panel_rotation))
        assert glass.size == size
        areas = sent_areas(hass, device_id, dashboard, rendered)
        setup = panel_setup(hass, device_id)
        assert setup is not None

        checked = {BLACK: 0, WHITE: 0}
        for x in range(0, size[0], 7):
            for y in range(0, size[1], 7):
                found = areas.touched((x, y), setup) is not None
                # A smaller picture rounds the edges of the area.
                _, lightest = shades(glass, x, y, reach=int(has_margins))
                if lightest == BLACK:
                    assert found, (x, y)
                    checked[BLACK] += 1
                # A finger reaches a little beside a small area.
                if shades(glass, x, y, reach=FINGER)[0] == WHITE:
                    assert not found, (x, y)
                    checked[WHITE] += 1

        assert min(checked.values()) > 100

    @pytest.mark.usefixtures("studio")
    async def test_beside_the_glass_or_a_picture_of_another_size_is_nothing(
        self, hass: HomeAssistant
    ) -> None:
        device_id = add_display(hass, "Hall")
        value = with_area("Lamp")
        value["items"] = [touchable(black("area", 0, 0, *LANDSCAPE))]
        dashboard = validate_dashboard(value, DEFAULT_REGISTRY)
        drawn = await async_render_for_displays(hass, dashboard, device_ids=[device_id])
        areas = sent_areas(hass, device_id, dashboard, drawn[device_id])
        setup = panel_setup(hass, device_id)
        assert setup is not None

        assert areas.touched((799, 479), setup) is not None
        assert areas.touched((800, 479), setup) is None
        assert areas.touched((-1, 0), setup) is None
        assert areas.touched((0, 0), setup._replace(width=801)) is None


class Finger:
    """Touches the hall display, which shows dashboards with one area each."""

    def __init__(
        self, hass: HomeAssistant, displays: SleepingDisplays, hall: str
    ) -> None:
        self.hass = hass
        self.displays = displays
        self.hall = hall

    async def save(self, name: str, width: int = BOX[2]) -> str:
        dashboards = self.hass.data[DOMAIN].dashboards
        value = with_area(name, width, deviceId=self.hall)
        return str((await dashboards.async_create(value))["id"])

    async def show(self, name: str, width: int = BOX[2]) -> str:
        dashboard_id = await self.save(name, width)
        await send(self.hass, dashboard_id)
        self.displays.clock.tick(A_MOMENT)
        return dashboard_id

    def touch(self, began_before: timedelta = timedelta()) -> str | None:
        """Return the name of what is touched now."""
        studio = self.hass.data[DOMAIN]
        began_at = dt_util.utcnow() - began_before
        area = studio.shown_areas.touched(self.hall, INSIDE, began_at)
        return area and area.name


@pytest.fixture
def finger(hass: HomeAssistant, displays: SleepingDisplays, hall: str) -> Finger:
    return Finger(hass, displays, hall)


async def call_of_others(hass: HomeAssistant, **target: str) -> None:
    """Announce a call as Home Assistant does, before anything of it happens."""
    call = {"domain": "opendisplay", "service": "drawcustom", "service_data": target}
    hass.bus.async_fire(EVENT_CALL_SERVICE, call)
    # Only this: an upload may be on its way.
    await asyncio.sleep(0)


async def fails(finger: Finger) -> None:
    finger.displays.error = HomeAssistantError("No connection")
    with pytest.raises(HomeAssistantError):
        await send(finger.hass, await finger.save("New", 100))


async def is_not_confirmed(finger: Finger) -> None:
    finger.displays.answer = {"status": "accepted"}
    await finger.show("New", 100)


async def is_from_somebody_else(finger: Finger) -> None:
    await delivering.outside(finger.hass, finger.hall)


async def is_another_one_for_the_image_entity(finger: Finger) -> None:
    finger.displays._tell_picture(finger.hall)


async def is_turned_by_the_display_now(finger: Finger) -> None:
    config = entry_of(finger.hass, finger.hall).runtime_data.device_config
    config.displays[0].rotation_enum = 180


async def has_no_display_any_more(finger: Finger) -> None:
    dr.async_get(finger.hass).async_remove_device(finger.hall)


class TestWhichAreasCount:
    async def test_those_of_the_picture_that_is_there(
        self, hass: HomeAssistant, finger: Finger
    ) -> None:
        assert finger.touch() is None
        dashboard_id = await finger.show("Lamp")
        assert finger.touch() == "Lamp"

        dashboards = hass.data[DOMAIN].dashboards
        await dashboards.async_delete(dashboard_id)
        assert finger.touch() == "Lamp"

        await finger.show("Door", 100)
        assert finger.touch() == "Door"

    async def test_none_during_an_upload_and_for_a_touch_that_began_before_its_end(
        self, hass: HomeAssistant, finger: Finger
    ) -> None:
        await finger.show("Lamp")
        door = await finger.save("Door", 100)
        finger.displays.gate = asyncio.Event()
        await finger.displays.started.get()
        sender = hass.async_create_task(send(hass, door))
        await finger.displays.started.get()
        assert finger.touch() is None

        finger.displays.clock.tick(A_MOMENT)
        finger.displays.gate.set()
        await sender

        assert finger.touch(began_before=A_MOMENT) is None
        assert finger.touch() == "Door"

    @pytest.mark.parametrize(
        "the_picture",
        [
            fails,
            is_not_confirmed,
            is_from_somebody_else,
            is_another_one_for_the_image_entity,
            is_turned_by_the_display_now,
            has_no_display_any_more,
        ],
    )
    async def test_none_if_it_is_not_certain_what_is_there(
        self, finger: Finger, the_picture: Callable[[Finger], Awaitable[None]]
    ) -> None:
        await finger.show("Lamp")

        await the_picture(finger)

        finger.displays.clock.tick(A_MOMENT)
        assert finger.touch() is None

    async def test_an_orientation_card_has_none(
        self, finger: Finger, panel: Panel
    ) -> None:
        await finger.show("Lamp")

        answer = await panel.call("send_orientation_card", device_id=finger.hall)

        assert answer["success"], answer
        finger.displays.clock.tick(A_MOMENT)
        assert finger.touch() is None

    @pytest.mark.parametrize("arrives", [True, False])
    async def test_the_old_ones_until_a_waiting_picture_arrives(
        self,
        finger: Finger,
        arrives: bool,  # noqa: FBT001
    ) -> None:
        await finger.show("Lamp")
        finger.displays.asleep.add(finger.hall)
        await finger.show("Door", 100)
        assert finger.touch() == "Lamp"

        if arrives:
            finger.displays.wake(finger.hall)
        else:
            finger.displays.drop(finger.hall)
        await finger.hass.async_block_till_done()

        finger.displays.clock.tick(A_MOMENT)
        assert finger.touch() == ("Door" if arrives else "Lamp")

    async def test_a_picture_that_waits_makes_an_unknown_one_not_known(
        self, finger: Finger
    ) -> None:
        await finger.show("Lamp")
        await is_another_one_for_the_image_entity(finger)
        finger.displays.asleep.add(finger.hall)

        await finger.show("Door", 100)

        assert finger.touch() is None

    async def test_none_for_a_display_that_was_removed_and_is_back(
        self, hass: HomeAssistant, finger: Finger
    ) -> None:
        await finger.show("Lamp")
        registry = dr.async_get(hass)
        device = registry.async_get(finger.hall)
        assert device is not None
        registry.async_remove_device(finger.hall)
        await hass.async_block_till_done()

        # Home Assistant gives it the ID of before.
        back = registry.async_get_or_create(
            config_entry_id=device.config_entry_id,
            identifiers=device.identifiers,
            connections=device.connections,
        )

        assert back.id == finger.hall
        assert finger.touch() is None

    async def test_none_if_somebody_else_sends_during_an_upload(
        self, hass: HomeAssistant, finger: Finger
    ) -> None:
        """Nobody knows then which of the two pictures came last."""
        lamp = await finger.save("Lamp")
        finger.displays.gate = asyncio.Event()
        sender = hass.async_create_task(send(hass, lamp))
        await finger.displays.started.get()
        await call_of_others(hass, device_id=finger.hall)
        finger.displays.gate.set()
        await sender

        finger.displays.clock.tick(A_MOMENT)
        assert finger.touch() is None

    @pytest.mark.parametrize("has_image_entity", [True, False])
    async def test_a_call_for_a_room_counts_unless_the_image_entity_can_tell(
        self,
        hass: HomeAssistant,
        finger: Finger,
        has_image_entity: bool,  # noqa: FBT001
    ) -> None:
        if not has_image_entity:
            finger.displays.remove_entity(finger.hall, "image")
        await finger.show("Lamp")

        room = ar.async_get(hass).async_create("Kitchen")
        # Nothing of this display is in that room, but Studio does not look for that.
        await call_of_others(hass, area_id=room.id)

        assert finger.touch() == ("Lamp" if has_image_entity else None)

    async def test_a_new_name_counts_although_the_picture_is_the_same(
        self, finger: Finger
    ) -> None:
        await finger.show("Lamp")
        await finger.show("Ceiling")

        assert len(finger.displays.uploads) == 1
        assert finger.touch() == "Ceiling"

    async def test_a_picture_of_the_last_sends_brings_its_own(
        self, hass: HomeAssistant, finger: Finger
    ) -> None:
        await finger.show("Lamp")
        await finger.show("Door", 100)
        [_, first] = hass.data[DOMAIN].send_log.sends(finger.hall)

        await async_resend(
            hass, finger.hall, first.id, first.kept.digest, context=Context()
        )

        finger.displays.clock.tick(A_MOMENT)
        assert finger.touch() == "Lamp"
