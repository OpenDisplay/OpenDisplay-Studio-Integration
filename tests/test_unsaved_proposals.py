"""What an assistant proposes reaches a display only after the user saved it."""

from __future__ import annotations

from copy import deepcopy
from typing import TYPE_CHECKING, Any

from custom_components.opendisplay_studio.const import DOMAIN, STORAGE_KEY
from custom_components.opendisplay_studio.versions import storage_key

from . import test_assistant_hiding, test_assistants, test_auto_refresh
from . import test_paced_sends as paced
from .test_assistant_changing import change
from .test_auto_refresh import Kept
from .test_send_dashboard import Uploads, media_picture

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .test_assistants import Assistant
    from .test_paced_sends import Call

assistant = test_assistants.assistant
reader = test_assistant_hiding.reader
home = paced.home
call = paced.call
kept = test_auto_refresh.kept


async def test_displays_and_the_media_source_change_only_with_a_save(
    hass: HomeAssistant,
    reader: Assistant,
    kept: Kept,
    call: Call,
    hass_storage: dict[str, Any],
) -> None:
    uploads = Uploads(hass)
    dashboard = await kept.save("Now")
    dashboard_id = dashboard["id"]
    await kept.show(dashboard)
    stores = (STORAGE_KEY, storage_key(dashboard_id), f"{DOMAIN}.schedules")
    known = len(uploads.calls)

    async def shown() -> tuple[bytes, bytes, Any]:
        """Return what a refresh sends, the Media Source, and what is stored."""
        nonlocal known
        # Nothing was sent since the last look.
        assert len(uploads.calls) == known
        uploads.pictures.clear()
        # The same picture would not be sent again, so another one comes first.
        for value in (21, 20):
            kept.measure(value)
            await kept.until(kept.minute + 2)
        stored = deepcopy([hass_storage.get(key) for key in stores])
        known = len(uploads.calls)
        media = await media_picture(hass, dashboard_id)
        return uploads.pictures[kept.home.hall], media, stored

    async def review(opened: dict[str, Any]) -> dict[str, Any]:
        recolor = {"dashboard": {"background": "red"}}
        proposal = await change(reader, dashboard_id, recolor)
        proposal_id = proposal["proposal_id"]
        fields = {"proposal_id": proposal_id, "dashboard": opened}
        answer = await call("review_proposal", **fields)
        proposed: dict[str, Any] = answer["result"]["dashboard"]
        assert (await call("compose_preview", dashboard=proposed))["success"]
        return {"proposal_id": proposal_id, "revision": 1, "proposed": proposed}

    before = await shown()
    assert before[0] == before[1]

    waiting = await review(dashboard)
    assert await shown() == before

    proposed = waiting.pop("proposed")
    # The panel does the same after Apply, which changes only what is open there.
    assert (await call("discard_proposal", **waiting))["success"]
    assert await shown() == before

    marked = {**proposed, "assistantChanges": True}
    assert (await call("compose_preview", dashboard=marked))["success"]
    assert await shown() == before

    answer = await call("update_dashboard", dashboard_id=dashboard_id, dashboard=marked)
    assert answer["success"], answer
    sent, media, stored = await shown()
    assert sent == media != before[1]
    assert stored != before[2]
