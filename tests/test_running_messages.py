"""A short message is shown for a while, and never longer, also after a restart."""

from __future__ import annotations

import asyncio
import gc
import json
from datetime import timedelta
from typing import TYPE_CHECKING, Any, Literal, NamedTuple

import pytest
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.core import Context
from homeassistant.helpers import device_registry as dr
from PIL import ImageChops
from pytest_homeassistant_custom_component.common import async_capture_events

from custom_components.opendisplay_studio import rendering, sending
from custom_components.opendisplay_studio.delivery_times import DELIVERIES_KEY
from custom_components.opendisplay_studio.message_picture import async_draw_message
from custom_components.opendisplay_studio.message_refresher import MessageRefresher
from custom_components.opendisplay_studio.resending import async_resend
from custom_components.opendisplay_studio.running_rules import (
    RUNNING_KEY,
    TooManyMessagesError,
)
from custom_components.opendisplay_studio.schedule_changes import async_change_schedule
from custom_components.opendisplay_studio.schedule_copies import (
    CopyRequest,
    async_copy_schedule,
    review_copy,
)
from custom_components.opendisplay_studio.what_runs import Message, is_message_id
from custom_components.opendisplay_studio.widget_reload import async_reload_widgets

from . import test_coming_today as coming
from . import test_running_rules as rules
from .test_battery_mark import measure
from .test_display_margins import hide
from .test_orientation_card import picture
from .test_paced_sends import at
from .test_running_rules import HOUR, QUIET, be_off
from .test_schedule_copies import morning
from .test_send_dashboard import SMALL, HacsUploadError, Uploads, add_display

if TYPE_CHECKING:
    from .test_coming_today import Listener
    from .test_delivery_status import SleepingDisplays
    from .test_running_rules import Wall
    from .test_send_log import Log
    from .test_update_problems import Problems

call = rules.call
home = rules.home
kept = rules.kept
wall = rules.wall
log = rules.log
both = rules.both
uploads = rules.uploads
problems = rules.problems
sleeping = rules.sleeping
studio_entry = rules.studio_entry
listener = coming.listener

WORDS = "The key is under the blue pot"


class Messages:
    """The messages on the hall display."""

    def __init__(self, wall: Wall) -> None:
        self.wall = wall
        self.hall = wall.hall
        self.rules = wall.studio.running_rules

    def begin(
        self, minutes: int, text: str = WORDS, context: Context | None = None
    ) -> None:
        end = self.wall.studio.running_rules.show_message(
            self.hall, text, timedelta(minutes=minutes), context
        )
        assert end == at(self.wall.minute + minutes)

    async def show(
        self, minutes: int, text: str = WORDS, context: Context | None = None
    ) -> None:
        self.begin(minutes, text, context)
        await self.wall.home.settle()

    async def picture(self, text: str = WORDS) -> bytes:
        """Return how a message looks on the hall display."""
        return (await async_draw_message(self.wall.hass, self.hall, text)).png

    @property
    def is_target(self) -> bool:
        target = self.wall.studio.running_rules.target(self.hall)
        return target is not None and is_message_id(target.dashboard_id)

    @property
    def sent(self) -> list[tuple[int, str]]:
        """The dashboards that went out since the display began to show N."""
        return [(int(minute), name) for minute, name in self.wall.times[1:]]


@pytest.fixture
def messages(wall: Wall) -> Messages:
    return Messages(wall)


async def begin(wall: Wall, *, automatic: bool = False, **changes: Any) -> None:
    """Let the display show N at ten, and send only what has to be sent."""
    await wall.show_normal(automatic=True, **changes)
    await async_change_schedule(wall.hass, wall.hall, {"automatic": automatic})
    wall.dashboards["X"] = await wall.kept.save("X")
    assert wall.times == [(0.1, "N")]


class TestItRuns:
    @pytest.mark.parametrize(
        ("both", "automatic"),
        [(Uploads, True), (rules.HacsUploads, False)],
        indirect=["both"],
    )
    async def test_the_usual_dashboard_comes_back(  # noqa: PLR0913, PLR0917 - the fixtures
        self,
        wall: Wall,
        messages: Messages,
        both: Uploads,
        log: Log,
        hass_storage: dict[str, Any],
        caplog: pytest.LogCaptureFixture,
        *,
        automatic: bool,
    ) -> None:
        """In quiet hours, inside the shortest interval, and nothing keeps the text."""
        await begin(wall, automatic=automatic, quietHours=QUIET)
        await wall.until(1)

        def newest_stored() -> str:
            entry = hass_storage[DELIVERIES_KEY]["data"]["displays"][wall.hall]
            return str(entry["sends"][-1]["cause"])

        context = Context()
        await messages.show(10, context=context)
        running = wall.studio.running_rules
        assert both.calls[-1].context is context

        told = {"kind": "message", "endsAt": at(11).isoformat()}
        assert running.describe(wall.hall) == told
        assert both.pictures[wall.hall] == await messages.picture()
        parts = (running._running, running._changes, running._targets, running._data())
        await wall.until(1.1)
        # Without rules too, and although the file was written a minute ago.
        assert newest_stored() == "message"
        assert WORDS not in f"{parts}{json.dumps(hass_storage)}{caplog.text}"

        await wall.until(HOUR)
        assert messages.sent == [(11, "N")]
        assert newest_stored() == "rule_ended"
        assert [cause for cause, _ in await log.causes()][:2] == [
            "rule_ended",
            "message",
        ]
        assert running.describe(wall.hall) is None

    async def test_rules_begin_during_it(
        self, wall: Wall, messages: Messages, uploads: Uploads, log: Log
    ) -> None:
        await begin(wall)
        await wall.add("L", 5)
        await wall.add("G")
        await wall.until(1)
        await messages.show(30)
        await wall.until(5)
        await wall.start("L")
        assert uploads.pictures[wall.hall] == await wall.picture("L")
        await wall.until(10)
        # What is left of the message comes back.
        assert uploads.pictures[wall.hall] == await messages.picture()
        assert (await log.causes())[0] == ("rule_ended", "L")

        await wall.until(12)
        await wall.start("G")
        assert wall.target == "G"
        # It is not urgent, so the message stays visible until the interval is over.
        await wall.until(24)
        assert uploads.pictures[wall.hall] == await messages.picture()
        await wall.until(HOUR)
        assert messages.sent == [(5, "L"), (25, "G")]

    @pytest.mark.parametrize("automatic", [True, False])
    async def test_a_person_sends_during_it(
        self, wall: Wall, messages: Messages, uploads: Uploads, *, automatic: bool
    ) -> None:
        await begin(wall, automatic=automatic)
        await wall.until(1)
        await messages.show(10)
        await wall.until(5)
        await wall.send("X")
        await wall.until(12)
        assert uploads.pictures[wall.hall] == await wall.picture("X")
        wall.kept.measure(1)
        await wall.until(HOUR)

        assert [name for _, name in messages.sent] == ["X", "N"][: 1 + automatic]

    async def test_what_a_person_sent_during_it_was_stopped(
        self, wall: Wall, messages: Messages
    ) -> None:
        uploads = rules.HacsUploads(wall.hass)
        await begin(wall)
        await wall.until(1)
        await messages.show(10)
        await wall.until(5)
        uploads.status = "superseded"
        await wall.send("X")
        uploads.status = "delivered"
        await wall.until(HOUR)

        assert messages.sent[1:] == [(11, "N")]

    @pytest.mark.parametrize("is_replaced", [True, False])
    async def test_its_return_waits_for_the_display(
        self,
        wall: Wall,
        messages: Messages,
        sleeping: SleepingDisplays,
        *,
        is_replaced: bool,
    ) -> None:
        """If another sender replaces it, an edit does not bring it again."""
        await begin(wall)
        await wall.until(1)
        await messages.show(10)
        await wall.until(5)
        sleeping.asleep.add(wall.hall)
        await wall.until(12)
        assert messages.sent == [(11, "N")]
        if is_replaced:
            sleeping.queue(wall.hall, "a cat")
        else:
            sleeping.drop(wall.hall)
        await wall.draft("X")
        await wall.until(HOUR)

        assert [name for _, name in messages.sent] == ["N"] * (1 if is_replaced else 2)
        left = rules.what_ran(wall.studio.running_rules._data())
        assert bool(left) != is_replaced

    async def test_there_is_no_usual_dashboard_at_its_end(
        self, wall: Wall, messages: Messages, uploads: Uploads
    ) -> None:
        await begin(wall)
        await wall.until(1)
        await messages.show(10)
        await wall.until(5)
        nothing = {"dashboardId": None, "automatic": False}
        await async_change_schedule(wall.hass, wall.hall, nothing)
        await wall.until(20)
        assert uploads.pictures[wall.hall] == await messages.picture()
        chosen = {**nothing, "dashboardId": wall.dashboards["X"]["id"]}
        await async_change_schedule(wall.hass, wall.hall, chosen)
        await wall.until(HOUR)

        assert messages.sent == [(20, "X")]

    async def test_one_record_is_left_of_those_that_failed(
        self,
        wall: Wall,
        messages: Messages,
        uploads: Uploads,
    ) -> None:
        await begin(wall)
        uploads.errors[wall.hall] = HacsUploadError("BLE timeout")
        for minute in (1, 4, 7):
            await wall.until(minute)
            await messages.show(2)
        await wall.until(10)

        running = wall.studio.running_rules
        records = rules.what_ran(running._data())[wall.hall]
        assert len(records) == 1
        assert (records[0]["startedAt"], records[0]["endsAt"]) == (
            at(7).isoformat(),
            at(9).isoformat(),
        )
        # Not in memory either.
        [one] = running._left.values()
        assert one.message is not None
        assert one.message.text is None

    async def test_the_display_is_removed_after_its_end(
        self,
        wall: Wall,
        messages: Messages,
        uploads: Uploads,
        hass_storage: dict[str, Any],
    ) -> None:
        """The file forgets it without any other news."""
        await begin(wall)
        await wall.until(1)
        uploads.errors[wall.hall] = HacsUploadError("BLE timeout")
        await messages.show(2)
        await wall.until(6)
        assert rules.what_ran(hass_storage[RUNNING_KEY]["data"]) != {}
        dr.async_get(wall.hass).async_remove_device(wall.hall)
        await wall.until(8)

        assert rules.what_ran(hass_storage[RUNNING_KEY]["data"]) == {}

    @pytest.mark.parametrize(
        ("how", "is_lost"),
        [
            ("panel", False),
            ("choice", False),
            ("move", False),
            ("copy", False),
            ("copy", True),
        ],
    )
    async def test_the_user_ends_it(  # noqa: PLR0913 - the fixtures
        self,
        wall: Wall,
        messages: Messages,
        uploads: Uploads,
        problems: Problems,
        how: str,
        *,
        is_lost: bool,
    ) -> None:
        await begin(wall)
        shown = {"panel": "N"}.get(how, "X")
        if how == "move":
            entries = [
                {"dashboardId": wall.dashboards[name]["id"], "minutes": None}
                for name in "NX"
            ]
            changes = {"dashboardId": None, "list": entries}
            await async_change_schedule(wall.hass, wall.hall, changes)
            await wall.add("Next", shows=None, move="next")
        await wall.until(1)
        await messages.show(HOUR)
        if is_lost:
            await be_off(wall, problems, 2, 3)
        await wall.until(5)
        assert messages.is_target

        if how == "panel":
            wall.studio.running_rules.end_all(wall.hall)
        elif how == "choice":
            await wall.choose("X")
        elif how == "move":
            await wall.start("Next")
        else:
            kitchen = add_display(wall.hass, "Kitchen")
            await wall.kept.show(wall.dashboards["X"], kitchen, automatic=False)
            request = CopyRequest(kitchen, wall.hall)
            token = review_copy(wall.hass, request).token
            await async_copy_schedule(wall.hass, request, token)
        await wall.until(6)

        assert wall.studio.running_rules.still_running(wall.hall) == ()
        assert uploads.pictures[wall.hall] == await wall.picture(shown)
        await wall.until(2 * HOUR)
        assert [name for _, name in messages.sent] == [shown]

    async def test_a_pause_begins_during_it(
        self, wall: Wall, messages: Messages, uploads: Uploads
    ) -> None:
        await begin(wall)
        await wall.until(1)
        await messages.show(10)
        await wall.until(5)
        await wall.pause(30)
        await wall.until(34)
        assert uploads.pictures[wall.hall] == await messages.picture()
        await wall.until(HOUR)

        assert messages.sent == [(35, "N")]

    @pytest.mark.usefixtures("uploads")
    async def test_too_many_within_an_hour(
        self, wall: Wall, messages: Messages
    ) -> None:
        await begin(wall)
        await wall.add("L", 5, id="messages")
        for minute in range(1, 13):
            await wall.until(minute)
            # The calls count, and not what is drawn.
            messages.begin(1)
        # The limit of a rule is another one, whatever its ID is.
        assert await wall.start("L")
        wall.studio.auto_refresh.stop()
        wall.studio.auto_refresh.start()
        running = wall.studio.running_rules
        before = running.still_running(wall.hall)

        with pytest.raises(TooManyMessagesError) as refused:
            messages.begin(1)

        assert refused.value.until == at(61)
        assert running.still_running(wall.hall) == before
        await wall.until(61)
        messages.begin(1)

    async def test_studio_is_only_loaded_again(
        self, wall: Wall, messages: Messages, uploads: Uploads
    ) -> None:
        """The text is still known, so one that has not arrived is not lost."""
        await begin(wall)
        await wall.until(1)
        await messages.show(10)
        uploads.errors[wall.hall] = HacsUploadError("BLE timeout")
        await messages.show(5, "Another one")
        await wall.until(1.5)

        def load_again() -> None:
            wall.studio.auto_refresh.stop()
            wall.studio.auto_refresh.start()

        assert uploads.pictures[wall.hall] == await messages.picture()
        uploads.errors.clear()
        load_again()
        await wall.home.settle()
        assert uploads.pictures[wall.hall] == await messages.picture("Another one")
        await wall.until(6)
        assert uploads.pictures[wall.hall] == await messages.picture()
        count = len(uploads.calls)
        load_again()
        await wall.until(10)
        assert len(uploads.calls) == count
        await wall.until(HOUR)

        assert messages.sent == [(11, "N")]


class TestItsSend:
    @pytest.mark.parametrize("works_at", [1.5, 11.5])
    async def test_it_is_tried_again_while_it_runs(
        self, wall: Wall, messages: Messages, uploads: Uploads, works_at: float
    ) -> None:
        """After one minute, then five. Never after its end, but then the return is."""
        await begin(wall)
        calls = async_capture_events(wall.hass, EVENT_CALL_SERVICE)
        await wall.until(1)
        uploads.errors[wall.hall] = HacsUploadError("BLE timeout")
        await messages.show(10)
        await wall.until(works_at)
        uploads.errors.clear()
        arrived: list[bytes] = []
        for minute in (10.5, HOUR):
            await wall.until(max(minute, wall.minute))
            arrived.append(uploads.pictures[wall.hall])

        in_time = works_at == 1.5
        during = await messages.picture() if in_time else await wall.picture("N")
        assert arrived == [during, await wall.picture("N")]
        assert messages.sent == ([(11, "N")] if in_time else [(11, "N"), (12, "N")])
        times = [
            one.time_fired for one in calls if one.data["service"] == "upload_image"
        ]
        # The return needs a second attempt too, if the first one is in vain.
        tried_at = (1, 2, 11) if in_time else (1, 2, 7, 11, 12)
        assert times == [at(minute) for minute in tried_at]

    @pytest.mark.parametrize("wakes_at", [5, 12])
    async def test_the_display_sleeps(
        self,
        wall: Wall,
        messages: Messages,
        sleeping: SleepingDisplays,
        wakes_at: int,
    ) -> None:
        """If it wakes too late, the usual dashboard has taken the place of it."""
        await begin(wall)
        await wall.until(1)
        sleeping.asleep.add(wall.hall)
        await messages.show(10)
        await wall.until(wakes_at)
        sleeping.wake(wall.hall)
        shown = "N" if wakes_at == 12 else None
        expected = await (wall.picture(shown) if shown else messages.picture())
        assert sleeping.shown[wall.hall] == expected
        await wall.until(HOUR)

        assert sleeping.shown[wall.hall] == await wall.picture("N")
        assert messages.sent == [(11, "N")]
        assert len(sleeping.uploads) == 3

    async def test_a_pause_begins_while_it_waits(
        self, wall: Wall, messages: Messages, sleeping: SleepingDisplays
    ) -> None:
        await begin(wall)
        await wall.until(1)
        sleeping.asleep.add(wall.hall)
        await messages.show(10)
        await wall.pause(30)
        await wall.until(20)
        sleeping.wake(wall.hall)
        assert sleeping.shown[wall.hall] == await messages.picture()
        await wall.until(HOUR)

        # The shortest interval counts from when it arrived.
        assert messages.sent == [(35, "N")]
        assert sleeping.shown[wall.hall] == await wall.picture("N")

    async def test_the_picture_of_a_person_waits_for_the_display(
        self, wall: Wall, messages: Messages, sleeping: SleepingDisplays
    ) -> None:
        await begin(wall)
        await wall.until(1)
        sleeping.asleep.add(wall.hall)
        await wall.send("X")
        await messages.show(10)
        await wall.until(5)
        assert len(sleeping.uploads) == 2
        sleeping.wake(wall.hall)
        assert sleeping.shown[wall.hall] == await wall.picture("X")
        await wall.until(6)

        assert sleeping.shown[wall.hall] == await messages.picture()

    async def test_each_display_gets_its_own(
        self, wall: Wall, messages: Messages, uploads: Uploads
    ) -> None:
        kitchen = add_display(wall.hass, "Kitchen", SMALL)
        await hide(wall.studio, kitchen, SMALL, top=60)
        await begin(wall)
        await wall.kept.show(wall.dashboards["X"], kitchen, automatic=False)
        full = await messages.picture()
        measure(wall.hass, "Hall", 5)
        await wall.until(1)

        await messages.show(10)
        wall.studio.running_rules.show_message(kitchen, WORDS, timedelta(minutes=10))
        await wall.home.settle()

        hall, small = (picture(uploads.pictures[one]) for one in (wall.hall, kitchen))
        # The plate in the corner is white too, but for its edge of 4 pixels.
        mark = ImageChops.difference(picture(full), hall).getbbox()
        assert mark == (764, 4, 796, 20)
        assert small.size == SMALL
        expected = await async_draw_message(wall.hass, kitchen, WORDS)
        assert uploads.pictures[kitchen] == expected.png
        ink = ImageChops.invert(small.convert("L")).getbbox()
        assert ink is not None
        assert ink[1] >= 60
        # Black on white, so without the red of the mark.
        assert len(small.getcolors() or []) == 2

    async def test_nothing_draws_it_anew(
        self, wall: Wall, messages: Messages, uploads: Uploads, log: Log
    ) -> None:
        """Also not on a display that is kept up to date."""
        await begin(wall, automatic=True, minimumMinutes=1, longestMinutes=5)
        await wall.until(1)
        await messages.show(20)
        count, causes = len(uploads.calls), await log.causes()
        assert uploads.pictures[wall.hall] == await messages.picture()

        await wall.draft("X")
        await async_reload_widgets(wall.hass)
        await wall.until(3)
        measure(wall.hass, "Hall", 5)
        settings = wall.studio.display_settings
        await settings.async_set_battery_mark(wall.hall, "Hall", is_shown=False)
        await hide(wall.studio, wall.hall)
        wall.kept.measure(1)
        await wall.until(20)

        assert len(uploads.calls) == count
        # Not even in vain.
        assert await log.causes() == causes
        await wall.until(22)
        assert uploads.pictures[wall.hall] == await wall.picture("N")

    async def test_the_margins_change_during_its_upload(
        self, wall: Wall, messages: Messages, sleeping: SleepingDisplays
    ) -> None:
        await begin(wall)
        await wall.until(1)
        sleeping.gate = asyncio.Event()
        messages.begin(10)
        await wall.home.wait_for(lambda: len(sleeping.uploads) == 2)
        await hide(wall.studio, wall.hall)
        await wall.home.settle_beside_uploads()
        sleeping.gate.set()
        await wall.until(10)

        assert len(sleeping.uploads) == 2

    async def test_the_margins_change_while_it_waits_for_the_next_attempt(
        self, wall: Wall, messages: Messages, uploads: Uploads
    ) -> None:
        await begin(wall)
        await wall.until(1)
        uploads.errors[wall.hall] = HacsUploadError("BLE timeout")
        await messages.show(10)
        uploads.errors.clear()
        before = await messages.picture()
        await hide(wall.studio, wall.hall)
        await wall.until(1.5)
        assert len(uploads.calls) == 2
        await wall.until(2.5)

        # It has the margins of then.
        after = await messages.picture()
        assert uploads.pictures[wall.hall] == after != before

    async def test_it_ends_under_another_one(
        self, wall: Wall, messages: Messages, uploads: Uploads
    ) -> None:
        """Then its text is nowhere in memory any more."""
        await begin(wall)
        await wall.until(1)
        await messages.show(3, "Only this test has it")
        await messages.show(HOUR, "Another one")
        await wall.until(5)

        assert uploads.pictures[wall.hall] == await messages.picture("Another one")
        gc.collect()
        objects = gc.get_objects()
        texts = {one.text for one in objects if type(one) is Message}
        texts |= {one._text for one in objects if type(one) is MessageRefresher}
        assert "Another one" in texts
        assert "Only this test has it" not in texts

    async def test_a_picture_that_cannot_be_drawn(  # noqa: PLR0913, PLR0917 - the fixtures
        self,
        wall: Wall,
        messages: Messages,
        uploads: Uploads,
        log: Log,
        monkeypatch: pytest.MonkeyPatch,
        caplog: pytest.LogCaptureFixture,
    ) -> None:
        """It is tried again too, and nothing tells the text."""
        caplog.set_level("DEBUG")
        await begin(wall)
        await wall.until(1)

        def fail(*_: object, **__: object) -> None:
            raise ValueError(WORDS)

        with monkeypatch.context() as patched:
            patched.setattr(rendering, "generate_image", fail)
            await messages.show(10)
        [send, *_] = await log.sends()
        assert (send["result"], send["reason"]) == ("failed", "render_failed")
        assert "The picture of the message could not be drawn" in caplog.text
        assert WORDS not in f"{caplog.text}{send}"
        await wall.until(2.5)

        assert uploads.pictures[wall.hall] == await messages.picture()


class Restart(NamedTuple):
    """What happened to a message of ten minutes from 10:01 on, and what follows."""

    steps: tuple[str, ...]
    # There until its end, over, replaced by what stays, or by a rule for 20 minutes.
    then: Literal["there", "return", "nothing", "rule"]
    # Home Assistant is off from the third minute until then.
    end: int = 5


PROVEN = ("message",)
RESTARTS = {
    "it arrived": Restart(PROVEN, "there"),
    "the integration never confirms": Restart(("core", *PROVEN), "there"),
    "it arrived with the second try": Restart(("fails", "works"), "there"),
    "it failed": Restart(("fails",), "return"),
    "its upload was only stopped": Restart(("stopped",), "return"),
    "an older picture arrived while it was stopped": Restart(
        ("stopped", "older meanwhile"), "return"
    ),
    "what a person sent was stopped": Restart((*PROVEN, "person stopped"), "return"),
    "something failed after it": Restart((*PROVEN, "person fails"), "return"),
    "an older picture arrived after it": Restart((*PROVEN, "older"), "return"),
    "a person sent it again": Restart((*PROVEN, "resent"), "nothing"),
    "a person sent something": Restart((*PROVEN, "person"), "nothing"),
    "a rule lay over it": Restart((*PROVEN, "rule"), "rule"),
    "its time is over": Restart(PROVEN, "return", end=20),
    "its time is over, and it never went out": Restart(
        ("cannot go",), "return", end=20
    ),
    "its time is over, and a person sent something": Restart(
        (*PROVEN, "person"), "nothing", end=20
    ),
    "only the log has it": Restart((*PROVEN, "not running"), "return"),
    "only the running file has it": Restart((*PROVEN, "not logged"), "return"),
}


class TestARestart:
    async def do(
        self,
        step: str,
        messages: Messages,
        uploads: Uploads,
        problems: Problems,
        *,
        minutes: int = 10,
    ) -> None:
        wall, log = messages.wall, messages.wall.studio.send_log
        if step in ("fails", "person fails"):
            uploads.errors[wall.hall] = HacsUploadError("BLE timeout")
        status = uploads.status
        if step in ("stopped", "person stopped"):
            uploads.status = "superseded"
        if step == "cannot go":
            problems.set_loaded(False)
        if step in ("message", "fails", "stopped", "cannot go"):
            await messages.show(minutes)
        elif step == "works":
            # It is tried again a minute after the first time.
            uploads.errors.clear()
        elif step.startswith("person"):
            await wall.send("X")
        elif step == "rule":
            await wall.start("K")
        elif step == "resent":
            [newest, *_] = log.sends(wall.hall)
            assert newest.kept is not None
            chosen = (newest.id, newest.kept.digest)
            await async_resend(wall.hass, wall.hall, *chosen, Context())
            again = log.sends(wall.hall)[0]
            assert again.cause.kind == "resent"
            assert again.dashboard_id == newest.dashboard_id
            assert is_message_id(again.dashboard_id)
        elif step == "older":
            # It had waited for the display.
            log.sends(wall.hall)[1].ended_at = at(2.5)
        elif step == "older meanwhile":
            newest, older = log.sends(wall.hall)
            older.ended_at = wall.studio.delivery_times._times[wall.hall] = at(1.2)
            newest.ended_at = at(1.3)
        elif step == "not running":
            # The power fails before anything else happens.
            wall.studio.auto_refresh.stop()
            wall.studio.running_rules._running.clear()
            wall.studio.running_rules._left.clear()
        elif step == "not logged":
            log.restore(wall.hall, log.sends(wall.hall)[:0:-1])
        uploads.status = status

    @pytest.mark.parametrize("name", RESTARTS)
    async def test_it_stays_only_if_it_is_there_for_sure(
        self, wall: Wall, messages: Messages, problems: Problems, name: str
    ) -> None:
        story = RESTARTS[name]
        uploads = (
            Uploads(wall.hass)
            if "core" in story.steps
            else rules.HacsUploads(wall.hass)
        )
        await begin(wall)
        await wall.add("K", 20)
        await wall.until(1)
        for number, step in enumerate(story.steps):
            await wall.until(1 + number / 2)
            await self.do(step, messages, uploads, problems)
        await wall.until(2.9)
        before = list(messages.sent)
        uploads.errors.clear()
        if "cannot go" in story.steps:
            await wall.until(3)
            wall.studio.auto_refresh.stop()
            # Only N, and nobody hears any more that the display is there again.
            assert len(uploads.calls) == 1
            problems.set_loaded(True)
        await be_off(wall, problems, 3, story.end)
        await wall.until(story.end + 0.5)

        told = wall.studio.running_rules.describe(wall.hall)
        kinds = {"there": "message", "rule": "rule"}
        assert (told and told["kind"]) == kinds.get(story.then)
        await wall.until(2 * HOUR)
        news = {
            "there": [(11, "N")],
            "return": [(story.end, "N")],
            "nothing": [],
            # The message does not come back, because nobody can draw it.
            "rule": [(5, "K"), (21, "N")],
        }
        assert messages.sent[len(before) :] == news[story.then]

    @pytest.mark.parametrize(
        "steps",
        [
            ("message", "not logged"),
            ("fails", "over"),
            ("fails", "chosen"),
            ("message", "chosen"),
        ],
    )
    async def test_the_return_outlives_another_restart(
        self,
        wall: Wall,
        messages: Messages,
        uploads: Uploads,
        problems: Problems,
        steps: tuple[str, ...],
    ) -> None:
        """Only the file of what runs knows of the message, and a pause holds."""
        await begin(wall)
        await wall.until(1)
        minutes = 1 if "over" in steps else 10
        for step in steps:
            await self.do(step, messages, uploads, problems, minutes=minutes)
        await wall.pause(HOUR)
        uploads.errors.clear()
        # It is over before Home Assistant is off, or somebody ends it.
        await wall.until(2.5)
        if "chosen" in steps:
            await wall.choose("X")
            wall.studio.auto_refresh.stop()
            wall.studio.auto_refresh.start()
            assert wall.studio.running_rules.describe(wall.hall) is None
        await be_off(wall, problems, 3, 5)
        assert wall.studio.running_rules.describe(wall.hall) is None
        await be_off(wall, problems, 6, 7)
        assert messages.sent == []
        await wall.resume()
        # The end of a pause passes nothing, so the shortest interval holds.
        await wall.until(20)

        shown = "X" if "chosen" in steps else "N"
        assert [name for _, name in messages.sent] == [shown]
        # Nothing is left of it.
        assert rules.what_ran(wall.studio.running_rules._data()) == {}

    @pytest.mark.usefixtures("uploads")
    async def test_a_rule_still_waits_over_it(
        self, wall: Wall, messages: Messages, problems: Problems, log: Log
    ) -> None:
        """It is in no hurry, and the message is not over."""
        await begin(wall)
        await wall.add("G")
        await wall.until(1)
        await messages.show(30)
        await wall.until(2)
        await wall.start("G")
        await be_off(wall, problems, 3, 5)
        await wall.until(HOUR)

        assert messages.sent == [(16, "G")]
        assert (await log.causes())[0] == ("rule", "G")

    @pytest.mark.parametrize(
        ("then", "expected"),
        [
            # What a person sent stays.
            ("person", [(6, "X")]),
            # Nobody knows what is there. The return fails at first too.
            ("person fails", [(6, "X"), (6, "N"), (7, "N")]),
            # What is under the message comes after the rule.
            ("rule", [(6, "L"), (8, "N")]),
            # The message is still there.
            ("rule that cannot send", [(11, "N")]),
            ("another restart", [(11, "N")]),
        ],
    )
    async def test_the_next_picture_ends_it_for_good(  # noqa: PLR0913, PLR0917 - the fixtures
        self,
        wall: Wall,
        messages: Messages,
        uploads: Uploads,
        problems: Problems,
        then: str,
        expected: list[tuple[int, str]],
    ) -> None:
        await begin(wall)
        await wall.add("L", 2)
        await wall.until(1)
        await messages.show(10)
        await be_off(wall, problems, 3, 5)
        await wall.until(6)
        problems.set_loaded(then != "rule that cannot send")
        if then.startswith("person"):
            await self.do(then, messages, uploads, problems)
            uploads.errors.clear()
        elif then == "another restart":
            await be_off(wall, problems, 6, 7)
        else:
            await wall.start("L")
        assert messages.is_target == (then == "another restart")
        await wall.until(9)
        problems.set_loaded(True)
        await wall.until(HOUR)

        assert messages.sent == expected

    @pytest.mark.usefixtures("uploads")
    @pytest.mark.parametrize("minutes", [30, 7])
    async def test_a_fixed_time_passed_meanwhile(
        self, wall: Wall, messages: Messages, problems: Problems, minutes: int
    ) -> None:
        """
        The message is still there, or its time is over too.

        Then the return may begin right before, because nobody waits here for the start.
        """
        await begin(wall)
        await wall.add("T", 20, triggers=morning(6))
        await wall.until(1)
        await messages.show(minutes)
        await be_off(wall, problems, 3, 10)
        await wall.until(HOUR)

        assert messages.sent[-2:] == [(10, "T"), (26, "N")]
        assert len(messages.sent) == (2 if minutes == 30 else 3)

    @pytest.mark.usefixtures("uploads")
    @pytest.mark.parametrize("automatic", [True, False])
    async def test_the_day_goes_as_it_was_told(
        self,
        wall: Wall,
        messages: Messages,
        problems: Problems,
        listener: Listener,
        *,
        automatic: bool,
    ) -> None:
        await begin(wall, automatic=automatic)
        await wall.add("Laundry", 5, triggers=morning(20))
        await wall.until(1)
        await messages.show(40)
        await be_off(wall, problems, 3, 5)
        assert messages.is_target
        listener.note()
        await wall.until(HOUR)

        assert listener.lines == [(20, "Laundry", "Laundry"), (25, "N", "rule_ended")]
        assert messages.sent == [(20, "Laundry"), (25, "N")]


@pytest.mark.usefixtures("uploads")
async def test_a_first_picture_without_an_id_is_stored_soon(
    wall: Wall, hass_storage: dict[str, Any]
) -> None:
    """Nothing changes for a display with rules that never had a message."""
    await wall.show_normal(automatic=False)
    await wall.add("L", 5)
    unsaved = {key: one for key, one in wall.dashboards["L"].items() if key != "id"}
    person = sending.SendRequest("person", force=False, context=None)
    await sending.async_send_dashboard(wall.hass, unsaved, [wall.hall], person)
    await wall.until(wall.minute + 0.1)

    assert DELIVERIES_KEY in hass_storage
    entry = hass_storage[DELIVERIES_KEY]["data"]["displays"][wall.hall]
    assert [send["cause"] for send in entry["sends"]] == ["person"]
