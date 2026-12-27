"""A tap counts only for the picture that a display shows, and at the right place."""

from __future__ import annotations

import asyncio
from copy import deepcopy
from datetime import timedelta
from functools import partial
from io import BytesIO
from typing import TYPE_CHECKING, Any

import pytest
from homeassistant.const import (
    EVENT_CALL_SERVICE,
    EVENT_HOMEASSISTANT_FINAL_WRITE,
    EVENT_HOMEASSISTANT_STOP,
)
from homeassistant.core import Context, CoreState
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import floor_registry as fr
from homeassistant.helpers import label_registry as lr
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
from opendisplay.device import _rotate_source_image
from opendisplay.models.enums import Rotation
from PIL import Image, ImageChops
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.opendisplay_studio import sending, shown_areas
from custom_components.opendisplay_studio.const import DOMAIN
from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.delivery import async_render_for_displays
from custom_components.opendisplay_studio.delivery_news import async_watch_deliveries
from custom_components.opendisplay_studio.delivery_times import (
    DELIVERIES_KEY,
    DeliveryTimes,
)
from custom_components.opendisplay_studio.devices import panel_setup
from custom_components.opendisplay_studio.items import MAX_TOUCH_AREAS
from custom_components.opendisplay_studio.pending_sends import (
    PendingSends,
    async_pace_sends,
)
from custom_components.opendisplay_studio.resending import async_resend
from custom_components.opendisplay_studio.sent_pictures import (
    SentPictures,
    async_watch_other_senders,
)
from custom_components.opendisplay_studio.shown_areas import sent_areas
from custom_components.opendisplay_studio.stored_areas import (
    STORED_AREAS,
    areas_as_dict,
    restored_areas,
)
from custom_components.opendisplay_studio.validation import DashboardValidationError
from custom_components.opendisplay_studio.widgets import DEFAULT_REGISTRY

from . import test_delivery_status as delivering
from .test_display_margins import hide
from .test_items import container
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
# 9 mm at 230 pixels per inch, for a display that does not say how fine it is.
FINGER = 81


def with_area(name: str, width: int = BOX[2], **display: Any) -> dict[str, Any]:
    """Return a dashboard that is black only where its touch area is."""
    area = touchable(black("area", *BOX[:2], width, BOX[3]), name)
    return {**design(**display), "items": [area]}


def run(places: list[int]) -> range:
    """Return places without a gap from the first to the last one."""
    found = range(places[0], places[-1] + 1)
    assert places == list(found)
    return found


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

        left, top, right, bottom = ImageChops.invert(glass).getbbox()  # type: ignore[misc]
        middle_x, middle_y = (left + right) // 2, (top + bottom) // 2
        across = [
            x for x in range(size[0]) if areas.touched((x, middle_y), setup) is not None
        ]
        down = [
            y for y in range(size[1]) if areas.touched((middle_x, y), setup) is not None
        ]
        seen = [(range(left, right), run(across)), (range(top, bottom), run(down))]
        (short, reach), (long, exact) = sorted(seen, key=lambda pair: len(pair[0]))
        assert exact == long
        # The short side is made as long as a finger, evenly.
        assert abs(len(reach) - FINGER) <= 1
        before, after = short.start - reach.start, reach.stop - short.stop
        assert abs(before - after) <= 1

    @pytest.mark.parametrize("hidden", [{"left": 40, "right": 40}, {"left": 37}])
    async def test_between_two_areas_side_by_side_it_is_the_one_that_is_drawn(
        self, hass: HomeAssistant, studio: OpenDisplayStudioData, hidden: dict[str, int]
    ) -> None:
        device_id = add_display(hass, "Hall")
        await hide(studio, device_id, **hidden)
        value = design()
        value["items"] = [
            touchable(container("white", [], x=2, y=0, width=99, height=200)),
            touchable(black("black", 101, 0, 99, 200)),
        ]
        dashboard = validate_dashboard(value, DEFAULT_REGISTRY)
        drawn = await async_render_for_displays(hass, dashboard, device_ids=[device_id])
        glass = Image.open(BytesIO(drawn[device_id].picture.png)).convert("L")
        areas = sent_areas(hass, device_id, dashboard, drawn[device_id])
        setup = panel_setup(hass, device_id)
        assert setup is not None
        [left, _, right, _] = ImageChops.invert(glass).getbbox()  # type: ignore[misc]

        found = {
            x: area and area.item_id
            for x in range(left - 50, right)
            for area in [areas.touched((x, 100), setup)]
        }

        assert found == {x: "black" if x >= left else "white" for x in found}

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


async def call_of_others(hass: HomeAssistant, **target: Any) -> None:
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


async def may_be_from_somebody_else(finger: Finger) -> None:
    """Nobody knows an attic, so the call may mean any display."""
    await call_of_others(finger.hass, area_id="attic")


async def is_for_another_display(finger: Finger) -> None:
    await call_of_others(finger.hass, device_id="kitchen")


async def is_forgotten_by_a_reload(finger: Finger) -> None:
    """The image entity told of it only before Studio could compare anything."""
    entity_id = finger.displays.entity(finger.hall, "image")
    finger.hass.states.async_set(entity_id, dt_util.utcnow().isoformat())
    await finger.hass.async_block_till_done()
    finger.hass.states.async_set(entity_id, "unknown")


async def is_from_studio(finger: Finger) -> None:
    await finger.show("New", 100)


async def is_another_one_for_the_image_entity(finger: Finger) -> None:
    finger.displays._tell_picture(finger.hall)


async def was_there_before_a_reload(finger: Finger) -> None:
    """The image entity knows of no picture after that, as in OpenDisplay 4.3."""
    await finger.displays.load(finger.hall)
    config = entry_of(finger.hass, finger.hall).runtime_data.device_config
    assert config.displays[0].rotation_enum == 0


async def is_another_one_since_the_image_entity_is_gone(finger: Finger) -> None:
    await is_another_one_for_the_image_entity(finger)
    entity_id = finger.displays.entity(finger.hall, "image")
    finger.hass.states.async_set(entity_id, "unavailable")


async def was_queued(finger: Finger) -> None:
    finger.displays.asleep.add(finger.hall)
    await finger.show("New", 100)


async def was_queued_and_dropped(finger: Finger) -> None:
    await was_queued(finger)
    finger.displays.drop(finger.hall)
    await finger.hass.async_block_till_done()


async def is_an_older_one_that_was_given_up(finger: Finger) -> None:
    """It got there after the newest one, and only the event tells of it."""
    await was_queued(finger)
    finger.displays.asleep.discard(finger.hall)
    older = finger.displays.waiting[finger.hall]
    finger.displays.drop(finger.hall)
    await finger.show("Lamp")
    assert finger.touch() == "Lamp"
    finger.displays.fire(delivering.DELIVERED, finger.hall, older)
    await finger.hass.async_block_till_done()


async def may_be_replaced_by_one_that_waits(finger: Finger) -> None:
    await was_queued(finger)
    finger.displays.asleep.discard(finger.hall)
    await finger.show("Lamp")
    assert finger.displays.waiting


async def was_replaced_by_one_that_waited(finger: Finger) -> None:
    await may_be_replaced_by_one_that_waits(finger)
    finger.displays.wake(finger.hall)
    await finger.hass.async_block_till_done()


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
            is_another_one_since_the_image_entity_is_gone,
            was_there_before_a_reload,
            was_queued,
            was_queued_and_dropped,
            is_an_older_one_that_was_given_up,
            may_be_replaced_by_one_that_waits,
            was_replaced_by_one_that_waited,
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

    async def test_those_of_a_picture_that_waited_and_arrived(
        self, finger: Finger
    ) -> None:
        await finger.show("Lamp")
        await was_queued(finger)

        finger.displays.wake(finger.hall)
        await finger.hass.async_block_till_done()

        finger.displays.clock.tick(A_MOMENT)
        assert finger.touch() == "New"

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

    @pytest.mark.parametrize(
        ("has_image_entity", "seconds", "name"),
        [(False, 299, None), (False, 301, "Lamp"), (True, 0, "Lamp")],
    )
    async def test_none_if_an_earlier_call_of_others_may_still_go_on(
        self,
        hass: HomeAssistant,
        finger: Finger,
        has_image_entity: bool,  # noqa: FBT001
        seconds: float,
        name: str | None,
    ) -> None:
        """OpenDisplay ends no `drawcustom`, and only the image entity tells of it."""
        if not has_image_entity:
            finger.displays.remove_entity(finger.hall, "image")
        await call_of_others(hass, device_id=finger.hall)
        finger.displays.clock.tick(timedelta(seconds=seconds))

        await finger.show("Lamp")

        assert finger.touch() == name

    @pytest.mark.parametrize("has_image_entity", [True, False])
    @pytest.mark.parametrize(
        ("target", "is_meant"),
        [
            ("area_id", True),
            ("floor_id", True),
            ("label_id", True),
            ("other_area_id", False),
            ("nobody_knows", True),
        ],
    )
    async def test_a_call_for_a_room_counts_for_the_displays_in_it(
        self,
        hass: HomeAssistant,
        finger: Finger,
        target: str,
        is_meant: bool,  # noqa: FBT001
        has_image_entity: bool,  # noqa: FBT001
    ) -> None:
        """The image entity says nothing if such an upload breaks off halfway."""
        if not has_image_entity:
            finger.displays.remove_entity(finger.hall, "image")
        floor = fr.async_get(hass).async_create("Downstairs")
        areas = ar.async_get(hass)
        room = areas.async_create("Kitchen", floor_id=floor.floor_id)
        other = areas.async_create("Office")
        label = lr.async_get(hass).async_create("Displays")
        dr.async_get(hass).async_update_device(
            finger.hall, area_id=room.id, labels={label.label_id}
        )
        await finger.show("Lamp")

        targets = {
            "area_id": {"area_id": room.id},
            "floor_id": {"floor_id": [floor.floor_id]},
            "label_id": {"label_id": label.label_id},
            "other_area_id": {"area_id": [other.id]},
            "nobody_knows": {"area_id": "attic"},
        }
        await call_of_others(hass, **targets[target])

        assert finger.touch() == (None if is_meant else "Lamp")

    async def test_a_call_for_another_room_during_an_upload_changes_nothing(
        self, hass: HomeAssistant, finger: Finger
    ) -> None:
        other = ar.async_get(hass).async_create("Office")
        lamp = await finger.save("Lamp")
        finger.displays.gate = asyncio.Event()
        sender = hass.async_create_task(send(hass, lamp))
        await finger.displays.started.get()

        await call_of_others(hass, area_id=other.id)
        finger.displays.gate.set()
        await sender

        finger.displays.clock.tick(A_MOMENT)
        assert finger.touch() == "Lamp"

    @pytest.mark.parametrize(
        ("reads", "fails_at"),
        [("panel_setup", "sending"), ("image_states", "delivered")],
    )
    async def test_a_failure_leaves_no_old_areas(
        self,
        finger: Finger,
        monkeypatch: pytest.MonkeyPatch,
        reads: str,
        fails_at: str,
    ) -> None:
        await finger.show("Lamp")
        note = shown_areas.ShownAreas.note_change

        def fail(*_arguments: Any, **_options: Any) -> Any:
            raise RuntimeError

        def note_with_a_failure(areas: Any, delivery: Any, *more: Any) -> None:
            with monkeypatch.context() as patch:
                if delivery.status == fails_at:
                    finger.displays.clock.tick(A_MOMENT)
                    patch.setattr(shown_areas, reads, fail)
                note(areas, delivery, *more)

        listeners = finger.hass.data[DOMAIN].sent_pictures._listeners
        areas = finger.hass.data[DOMAIN].shown_areas
        listeners._listeners.remove(areas.note_change)
        listeners.add(partial(note_with_a_failure, areas))
        await finger.show("Door", 100)

        assert finger.touch() != "Lamp"
        # The finger came down before the end of the upload.
        assert finger.touch(began_before=1.5 * A_MOMENT) is None

    async def test_a_new_name_counts_although_the_picture_is_the_same(
        self, finger: Finger
    ) -> None:
        await finger.show("Lamp")
        await finger.show("Ceiling")

        assert len(finger.displays.uploads) == 1
        assert finger.touch() == "Ceiling"
        # The finger came down on the lamp.
        assert finger.touch(began_before=2 * A_MOMENT) is None

    async def test_an_older_send_that_ends_late_brings_no_names_back(
        self, hass: HomeAssistant, finger: Finger, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        await finger.show("Lamp")
        older = await finger.save("Door")
        settled = sending._async_settled
        may_end, is_settled = asyncio.Event(), asyncio.Event()

        async def late(*arguments: Any) -> Any:
            outcome = await settled(*arguments)
            if arguments[2].dashboard_id == older:
                is_settled.set()
                await may_end.wait()
            return outcome

        monkeypatch.setattr(sending, "_async_settled", late)
        sender = hass.async_create_task(send(hass, older))
        await is_settled.wait()
        await finger.show("Ceiling")

        may_end.set()
        await sender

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


async def stop(hass: HomeAssistant) -> None:
    """Stop Home Assistant properly, up to its last writes."""
    hass.set_state(CoreState.stopping)
    hass.bus.async_fire(EVENT_HOMEASSISTANT_STOP)
    await asyncio.sleep(0)
    hass.set_state(CoreState.final_write)
    hass.bus.async_fire(EVENT_HOMEASSISTANT_FINAL_WRITE)
    await asyncio.sleep(0)


async def start(
    finger: Finger, before_studio: Callable[[Finger], Awaitable[None]] | None = None
) -> None:
    """
    Start again. OpenDisplay knows of no picture then, and of none that waits.

    It is loaded after Studio, or before it if something happens between them.
    """
    hass = finger.hass
    finger.displays.waiting.clear()
    if finger.displays.gate is not None:
        finger.displays.gate.set()
    await hass.async_block_till_done()
    hass.set_state(CoreState.running)
    if image := finger.displays.entity(finger.hall, "image"):
        # Home Assistant says so of all entities until they are loaded.
        hass.states.async_set(image, "unavailable")
    if before_studio is not None:
        await finger.displays.load(finger.hall)
        await before_studio(finger)
    studio = hass.data[DOMAIN]
    studio.delivery_times = DeliveryTimes(hass)
    studio.sent_pictures = SentPictures()
    studio.pending_sends = PendingSends(hass)
    async_watch_other_senders(hass)
    async_watch_deliveries(hass)
    await async_pace_sends(hass)
    if before_studio is None:
        await finger.displays.load(finger.hall)
    finger.displays.clock.tick(A_MOMENT)


def stored(storage: dict[str, Any], finger: Finger) -> dict[str, Any]:
    """Return the entry of the display in the file."""
    entry: dict[str, Any] = storage[DELIVERIES_KEY]["data"]["displays"][finger.hall]
    return entry


async def nothing_happens(_finger: Finger) -> None: ...


async def an_upload_runs(finger: Finger) -> None:
    door = await finger.save("Door", 100)
    finger.displays.gate = asyncio.Event()
    finger.hass.async_create_background_task(send(finger.hass, door), "Send")
    await finger.displays.started.get()
    await finger.displays.started.get()


async def a_reload_of_studio(finger: Finger) -> None:
    entry = MockConfigEntry(domain=DOMAIN, version=2)
    entry.add_to_hass(finger.hass)
    assert await finger.hass.config_entries.async_setup(entry.entry_id)
    assert await finger.hass.config_entries.async_reload(entry.entry_id)
    assert finger.touch() == "Lamp"


async def another_picture_was_queued(finger: Finger) -> None:
    """The call of somebody else came before Studio could hear it."""
    finger.displays.queue(finger.hall, "cat")


class TestAfterARestart:
    @pytest.mark.parametrize(
        ("before_the_stop", "after_the_start", "name"),
        [
            (nothing_happens, nothing_happens, "Lamp"),
            (a_reload_of_studio, nothing_happens, "Lamp"),
            (an_upload_runs, nothing_happens, None),
            (was_queued, nothing_happens, None),
            (nothing_happens, is_another_one_for_the_image_entity, None),
            (nothing_happens, another_picture_was_queued, None),
            (nothing_happens, is_from_somebody_else, None),
            (nothing_happens, is_turned_by_the_display_now, None),
        ],
    )
    async def test_the_areas_count_only_if_nothing_else_can_be_there(  # noqa: PLR0913, PLR0917
        self,
        hass: HomeAssistant,
        hass_storage: dict[str, Any],
        finger: Finger,
        before_the_stop: Callable[[Finger], Awaitable[None]],
        after_the_start: Callable[[Finger], Awaitable[None]],
        name: str | None,
    ) -> None:
        await finger.show("Lamp")
        await before_the_stop(finger)
        await stop(hass)
        expected = name or after_the_start is not nothing_happens
        assert (STORED_AREAS in stored(hass_storage, finger)) == bool(expected)

        await start(finger)
        await after_the_start(finger)

        assert finger.touch() == name
        # Only the last write of a proper stop has them, so a crash leaves none.
        assert STORED_AREAS not in stored(hass_storage, finger)
        hass.data[DOMAIN].delivery_times.plan_save()
        await delivering.move(finger.displays, dt_util.utcnow() + 60 * A_MOMENT)
        assert STORED_AREAS not in stored(hass_storage, finger)

    @pytest.mark.parametrize("is_told_first", [True, False])
    async def test_a_reload_of_opendisplay_does_not_bring_them_back(
        self,
        hass: HomeAssistant,
        finger: Finger,
        is_told_first: bool,  # noqa: FBT001
    ) -> None:
        """The image entity knows of no picture after that, also not of a newer one."""
        await finger.show("Lamp")
        await stop(hass)
        if is_told_first:
            await start(finger, is_another_one_for_the_image_entity)
        else:
            await start(finger, nothing_happens)
            assert finger.touch() == "Lamp"
            await is_another_one_for_the_image_entity(finger)
        assert finger.touch() is None

        await finger.displays.load(finger.hall)

        assert finger.touch() is None

    async def test_a_reload_while_they_are_read_does_not_bring_them_back(
        self, hass: HomeAssistant, finger: Finger, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        await finger.show("Lamp")
        await stop(hass)
        load = Store.async_load

        async def load_during_a_reload(store: Store[Any]) -> Any:
            data = await load(store)
            if store.key == DELIVERIES_KEY:
                monkeypatch.setattr(Store, "async_load", load)
                await finger.displays.load(finger.hall)
            return data

        monkeypatch.setattr(Store, "async_load", load_during_a_reload)
        await start(finger, is_another_one_for_the_image_entity)

        assert finger.touch() is None

    async def test_none_once_a_picture_of_somebody_else_arrives_that_waited(
        self, hass: HomeAssistant, finger: Finger
    ) -> None:
        """Studio has sent nothing since the start, and only the event tells of it."""
        finger.displays.remove_entity(finger.hall, "image")
        await finger.show("Lamp")
        await stop(hass)
        waiting = finger.displays.queue(finger.hall, "cat")
        await start(finger)
        finger.displays.remove_entity(finger.hall, "image")
        assert finger.touch() == "Lamp"

        finger.displays.fire(delivering.DELIVERED, finger.hall, waiting)
        await hass.async_block_till_done()

        assert finger.touch() is None

    @pytest.mark.parametrize(
        ("send_another", "name"),
        [
            (is_from_somebody_else, None),
            (may_be_from_somebody_else, None),
            (is_from_studio, "New"),
            (is_for_another_display, "Lamp"),
            (is_forgotten_by_a_reload, None),
        ],
    )
    async def test_a_picture_that_is_sent_while_they_are_read_counts_instead(
        self,
        hass: HomeAssistant,
        finger: Finger,
        monkeypatch: pytest.MonkeyPatch,
        send_another: Callable[[Finger], Awaitable[None]],
        name: str | None,
    ) -> None:
        if send_another is not is_forgotten_by_a_reload:
            finger.displays.remove_entity(finger.hall, "image")
        await finger.show("Lamp")
        await stop(hass)
        load = Store.async_load

        async def load_during_a_send(store: Store[Any]) -> Any:
            data = await load(store)
            if store.key == DELIVERIES_KEY:
                monkeypatch.setattr(Store, "async_load", load)
                await send_another(finger)
            return data

        monkeypatch.setattr(Store, "async_load", load_during_a_send)
        await start(finger)

        assert finger.touch() == name

    async def test_none_if_the_file_still_has_them(
        self, hass: HomeAssistant, finger: Finger, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """They could be old after a crash, so they must not count even once."""
        await finger.show("Lamp")
        await stop(hass)
        save = Store.async_save

        async def fail(store: Store[Any], data: Any) -> None:
            if store.key != DELIVERIES_KEY:
                await save(store, data)

        monkeypatch.setattr(Store, "async_save", fail)
        await start(finger)

        assert finger.touch() is None

    async def test_damaged_ones_are_left_out_and_all_else_is_kept(
        self,
        hass: HomeAssistant,
        hass_storage: dict[str, Any],
        finger: Finger,
        caplog: pytest.LogCaptureFixture,
    ) -> None:
        await finger.show("Lamp")
        await stop(hass)
        entry = stored(hass_storage, finger)
        areas = entry.pop(STORED_AREAS)
        entry["of a newer version"] = 1
        kept = deepcopy(entry)
        entry[STORED_AREAS] = {**areas, "size": None}
        caplog.clear()

        await start(finger)

        assert finger.touch() is None
        assert stored(hass_storage, finger) == kept
        [warning] = [line for line in caplog.messages if "touch areas" in line]
        assert "Lamp" not in warning


AREA = {"id": "area", "name": "Lamp", "box": [700, 440, 100, 40]}
STORED = {
    "panel": [*LANDSCAPE, 0],
    "size": [*LANDSCAPE],
    "rotation": 0,
    "window": [0, 0, *LANDSCAPE],
    "finger": 120,
    "areas": [AREA] * MAX_TOUCH_AREAS,
}


class TestStoredAreas:
    def test_what_is_written_is_read_again(self) -> None:
        """An area may go up to the edges, and a finger may be a quarter of a side."""
        assert areas_as_dict(*restored_areas(STORED)) == STORED

    @pytest.mark.parametrize(
        "damage",
        [
            {"panel": [800, 480, 45]},
            {"size": None},
            {"window": [0, 0, 0, 480]},
            {"finger": 121},
            {"areas": "Lamp"},
            {"areas": [AREA] * (MAX_TOUCH_AREAS + 1)},
            {"areas": [{**AREA, "box": [1, 2, 3]}]},
            {"areas": [{**AREA, "box": [800, 0, 1, 1]}]},
            {"areas": [{**AREA, "box": [701, 440, 100, 40]}]},
            {"areas": [{**AREA, "box": [700, 441, 100, 40]}]},
            {"areas": [{**AREA, "name": "Swipe_Left"}]},
            {"areas": [{**AREA, "name": "La\u202emp"}]},
        ],
    )
    def test_what_studio_never_writes_is_refused(self, damage: dict[str, Any]) -> None:
        with pytest.raises(DashboardValidationError):
            restored_areas({**STORED, **damage})

    def test_nothing_is_refused(self) -> None:
        with pytest.raises(DashboardValidationError):
            restored_areas(None)

    def test_the_length_of_a_list_is_checked_before_its_content(self) -> None:
        with pytest.raises(DashboardValidationError, match="needs 2 numbers"):
            restored_areas({**STORED, "size": ["wide"] * 3})
