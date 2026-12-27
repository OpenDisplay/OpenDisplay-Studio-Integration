"""The user reviews what an assistant proposes, on top of the newest work."""

from __future__ import annotations

from copy import deepcopy
from typing import TYPE_CHECKING, Any

import pytest

from custom_components.opendisplay_studio.const import DOMAIN
from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.proposal_review import design_changes
from custom_components.opendisplay_studio.widgets import DEFAULT_REGISTRY

from . import test_assistant_hiding, test_assistants
from .test_assistant_changing import change, saved, text
from .test_assistant_hiding import share, store
from .test_assistant_proposing import EXAMPLE, image, propose, waiting
from .test_basic_layout import basic, in_region
from .test_embedded_pictures import address_of, picture_item
from .test_items import container
from .test_items import dashboard as dashboard_of
from .test_send_dashboard import break_dashboard
from .test_widgets import widget_item

if TYPE_CHECKING:
    from collections.abc import Callable, Coroutine

    from pytest_homeassistant_custom_component.test_util.aiohttp import (
        AiohttpClientMocker,
    )

    from .test_assistants import Assistant

    type Item = dict[str, Any]
    type Call = Callable[..., Coroutine[Any, Any, dict[str, Any]]]
    type Clients = Callable[..., Coroutine[Any, Any, Any]]

assistant = test_assistants.assistant
sharing = test_assistant_hiding.reader


@pytest.fixture
async def reader(sharing: Assistant) -> Assistant:
    """An assistant that may use the entities of the example too."""
    sharing.hass.states.async_set("sensor.humidity", "40")
    share(sharing.hass, "sensor.humidity", is_shared=True)
    return sharing


async def review(call: Call, proposal: Item, **inputs: Any) -> Item:
    answer = await call(
        "review_proposal", proposal_id=proposal["proposal_id"], **inputs
    )
    assert answer["success"], answer
    result: Item = answer["result"]
    return result


def element(dashboard: Item, item_id: str) -> Item:
    return next(item for item in dashboard["items"] if item["id"] == item_id)


async def test_a_panel_hears_of_each_proposal(
    reader: Assistant, call: Call, hass_ws_client: Clients
) -> None:
    client = await hass_ws_client()

    async def listed() -> list[Item]:
        proposals: list[Item] = (await client.receive_json(timeout=10))["event"][
            "proposals"
        ]
        return proposals

    dashboard_id = await store(reader, text("a"), name="Kitchen")
    await client.send_json_auto_id({"type": "opendisplay_studio/subscribe_proposals"})
    assert (await client.receive_json())["success"]
    assert await listed() == []

    rename = {"dashboard": {"name": "Evening"}}
    first = await change(reader, dashboard_id, rename)
    [entry] = await listed()
    created_at = waiting(reader)[0].created_at.isoformat()
    assert entry == {
        "id": first["proposal_id"],
        "revision": 1,
        "createdAt": created_at,
        "client": "test",
        "dashboardId": dashboard_id,
        # The user knows it by this one.
        "name": "Kitchen",
    }

    await change(reader, dashboard_id, rename, proposal_id=first["proposal_id"])
    assert [one["revision"] for one in await listed()] == [2]
    # The user saw only the first one.
    discard = {"proposal_id": first["proposal_id"]}
    assert (await call("discard_proposal", **discard, revision=1))["success"]
    assert len(waiting(reader)) == 1
    assert (await call("discard_proposal", **discard, revision=2))["success"]
    assert await listed() == []
    gone = await call("review_proposal", **discard)
    assert gone["error"]["code"] == "proposal_unknown"

    await propose(reader, EXAMPLE)
    assert [one["dashboardId"] for one in await listed()] == [None]
    await reader.turn(on=False)
    assert await listed() == []
    await reader.turn(on=True)
    await propose(reader, EXAMPLE)
    assert len(await listed()) == 1


@pytest.mark.parametrize(
    "command",
    [
        {"type": "subscribe_proposals"},
        {"type": "review_proposal", "proposal_id": "x"},
        {"type": "discard_proposal", "proposal_id": "x", "revision": 1},
    ],
    ids=lambda command: command["type"],
)
async def test_only_an_administrator_reviews(
    reader: Assistant,
    hass_ws_client: Clients,
    hass_read_only_access_token: str,
    command: Item,
) -> None:
    client = await hass_ws_client(access_token=hass_read_only_access_token)

    await client.send_json_auto_id(
        {**command, "type": f"opendisplay_studio/{command['type']}"}
    )

    assert (await client.receive_json())["error"]["code"] == "unauthorized"


async def test_the_newest_work_of_the_user_stays_and_nothing_is_saved(
    reader: Assistant, call: Call, hass_storage: dict[str, Any]
) -> None:
    dashboard_id = await store(reader, text("a"), text("b"))
    proposal = await change(
        reader,
        dashboard_id,
        {"set": "a", "primitive": {"x": 40, "y": 41}},
        {"set": "b", "primitive": {"x": 42}},
        {"add": text("c", name="New")},
        note="Moved",
    )
    unsaved = deepcopy(saved(reader, dashboard_id))
    unsaved["name"] = "Mine"
    unsaved["items"] = [unsaved["items"][0]]
    # The assistant changes one of them too, and never saw this value.
    unsaved["items"][0]["primitive"] |= {"x": 7, "size": 33}
    before = deepcopy((saved(reader, dashboard_id), hass_storage))

    of_saved = await review(call, proposal)
    of_unsaved = await review(call, proposal, dashboard=unsaved)

    assert (saved(reader, dashboard_id), hass_storage) == before
    assert (of_saved["revision"], of_saved["note"]) == (1, "Moved")
    assert (of_saved["canApply"], of_saved["failed"]) == (True, [])
    assert of_saved["before"] == saved(reader, dashboard_id)
    assert of_saved["dashboard"] == waiting(reader)[0].draft.content
    assert of_unsaved["canApply"]
    # Also if the work in the editor is on top of an older version.
    unsaved["updatedAt"] = "2020-01-01T00:00:00+00:00"
    of_older = await review(call, proposal, dashboard=unsaved)
    saved_at = saved(reader, dashboard_id)["updatedAt"]
    assert of_older["before"]["updatedAt"] != saved_at
    assert {of_older["savedAt"], of_saved["savedAt"]} == {saved_at}
    assert of_unsaved["failed"] == [
        {"operation": "set", "name": element(of_saved["dashboard"], "b")["name"]}
    ]
    after = of_unsaved["dashboard"]
    assert after["name"] == "Mine"
    assert [item["id"] for item in after["items"]] == ["a", "c"]
    fields = after["items"][0]["primitive"]
    assert [fields[key] for key in ("x", "y", "size")] == [40, 41, 33]
    [first, *_] = [one for one in of_unsaved["changes"] if one.get("id") == "a"]
    assert (first["field"], first["before"], first["after"]) == (
        ["primitive", "x"],
        7,
        40,
    )


async def test_what_needs_a_failed_operation_fails_too(
    reader: Assistant, call: Call
) -> None:
    dashboard_id = await store(reader, container("box", []), text("a"))
    proposal = await change(
        reader,
        dashboard_id,
        {"add": container("inner", [], name="Inner"), "into": "box"},
        {"add": text("c", name="New"), "into": "inner"},
        {"set": "a", "locked": True},
    )
    unsaved = deepcopy(saved(reader, dashboard_id))
    unsaved["items"] = [element(unsaved, "a")]

    for _ in range(2):
        assert (await review(call, proposal))["failed"] == []
    reviewed = await review(call, proposal, dashboard=unsaved)

    assert reviewed["failed"] == [
        {"operation": "add", "name": "Inner"},
        {"operation": "add", "name": "New"},
    ]
    [left] = reviewed["dashboard"]["items"]
    assert (left["id"], left["locked"]) == ("a", True)


async def test_an_element_of_the_user_is_never_taken_for_one_that_was_not_added(
    reader: Assistant, call: Call
) -> None:
    dashboard_id = await store(reader, text("a"), container("box", []))
    proposal = await change(
        reader,
        dashboard_id,
        {"add": container("new", [text("child")])},
        {"set": "child", "primitive": {"x": 99}},
        {"set": "a", "after": "new"},
        {"set": "a", "into": "new"},
        {"set": "a", "into": None, "after": "new"},
        {"remove": "child"},
        {"remove": "new"},
        # Free again, so this one and what follows are possible.
        {"add": text("other"), "into": "box"},
        {"set": "other", "locked": True},
    )
    unsaved = deepcopy(saved(reader, dashboard_id))
    mine = [container("new", []), text("child")]
    unsaved["items"] += mine

    reviewed = await review(call, proposal, dashboard=unsaved)

    kinds = [one["operation"] for one in reviewed["failed"]]
    assert kinds == ["add", *["set"] * 4, "remove", "remove"]
    before, after = (reviewed[key]["items"] for key in ("before", "dashboard"))
    assert [item["id"] for item in after] == ["a", "box", "new", "child"]
    assert [after[0], *after[2:]] == [before[0], *before[2:]]
    assert after[1]["children"][0]["locked"]


async def test_an_id_can_be_added_again_after_an_addition_that_failed(
    reader: Assistant, call: Call
) -> None:
    dashboard_id = await store(reader, container("box", []))
    proposal = await change(
        reader,
        dashboard_id,
        {"add": text("new"), "into": "box"},
        {"remove": "new"},
        {"add": text("new")},
        {"set": "new", "locked": True},
    )
    unsaved = {**saved(reader, dashboard_id), "items": []}

    reviewed = await review(call, proposal, dashboard=unsaved)

    assert [one["operation"] for one in reviewed["failed"]] == ["add", "remove"]
    [added] = reviewed["dashboard"]["items"]
    assert added["locked"]


async def test_what_failed_has_the_name_that_the_user_knows(
    reader: Assistant, call: Call
) -> None:
    dashboard_id = await store(reader, text("a", name="Clock"))
    proposal = await change(reader, dashboard_id, {"set": "a", "name": "Evening"})
    unsaved = {**saved(reader, dashboard_id), "items": []}

    reviewed = await review(call, proposal, dashboard=unsaved)

    assert reviewed["failed"] == [{"operation": "set", "name": "Clock"}]


@pytest.mark.parametrize("is_deleted", [True, False], ids=["deleted", "broken"])
async def test_without_the_dashboard_only_a_separate_draft_is_left(
    reader: Assistant,
    call: Call,
    monkeypatch: pytest.MonkeyPatch,
    is_deleted: bool,  # noqa: FBT001
) -> None:
    dashboard_id = await store(reader, text("a"))
    base = saved(reader, dashboard_id)
    proposal = await change(reader, dashboard_id, {"dashboard": {"name": "Evening"}})
    if is_deleted:
        await reader.hass.data[DOMAIN].dashboards.async_delete(dashboard_id)
    else:
        with monkeypatch.context() as patched:
            break_dashboard(reader.hass.data[DOMAIN], patched)

    # Its work can still be open in the panel.
    for inputs in ({}, {"dashboard": {**base, "name": "Mine"}}):
        reviewed = await review(call, proposal, **inputs)

        assert (reviewed["canApply"], reviewed["savedAt"]) == (False, None)
        assert (reviewed["before"], reviewed["dashboard"]["name"]) == (base, "Evening")


async def test_a_result_that_does_not_fit_the_newer_work_cannot_be_applied(
    reader: Assistant, call: Call
) -> None:
    dashboard_id = await store(reader, **basic([in_region("a")]))
    base = saved(reader, dashboard_id)
    proposal = await change(reader, dashboard_id, {"set": "w-a", "into": "b"})
    newer = {**base, "items": [*base["items"], in_region("b")]}

    reviewed = await review(call, proposal, dashboard=newer)

    assert not reviewed["canApply"]
    assert reviewed["before"] == base
    assert reviewed["dashboard"]["items"][0]["region"] == "b"


async def test_a_new_dashboard_has_nothing_before(
    reader: Assistant, call: Call
) -> None:
    reviewed = await review(call, await propose(reader, EXAMPLE))

    assert reviewed["canApply"]
    assert (reviewed["before"], reviewed["changes"]) == (None, [])
    assert reviewed["dashboard"] == waiting(reader)[0].draft.content


async def test_the_picture_for_the_review_loads_no_web_address(
    aioclient_mock: AiohttpClientMocker, call: Call
) -> None:
    aioclient_mock.get("https://nas.example/a.png", status=404)
    unsaved = dashboard_of([image()])

    drawn = await call("preview_sending", dashboard=unsaved, without_web=True)
    calls = aioclient_mock.call_count
    await call("preview_sending", dashboard=unsaved)

    assert drawn["success"]
    assert (calls, aioclient_mock.call_count) == (0, 1)


def lines(old: list[Item], new: list[Item], **changes: Any) -> list[Item]:
    before = validate_dashboard(dashboard_of(old), DEFAULT_REGISTRY)
    after = {**dashboard_of(new), **changes}
    return design_changes(before, validate_dashboard(after, DEFAULT_REGISTRY))


def test_elements_that_are_added_removed_and_moved_have_a_line() -> None:
    a, b, c, d = (text(item_id, name=item_id.upper()) for item_id in "abcd")
    box = container("box", [d], name="Box")

    changes = lines(
        [a, b, c, box], [b, c, a, {**box, "children": []}, {**d, "name": "New"}]
    )

    moved = {"code": "moved", "before": None, "after": None}
    assert changes == [
        {"code": "reordered", "id": "a", "name": "A"},
        {**moved, "id": "d", "name": "D", "before": "Box"},
        {
            "code": "changed",
            "id": "d",
            "name": "D",
            "field": ["name"],
            "before": "D",
            "after": "New",
        },
    ]
    assert lines([a], [b]) == [
        {"code": "added", "id": "b", "name": "B"},
        {"code": "removed", "id": "a", "name": "A"},
    ]


def test_containers_are_told_apart_by_more_than_their_name() -> None:
    a, b = text("a", name="A"), text("b", name="B")
    first, second = (container(item_id, [], name="Box") for item_id in ("1", "2"))

    [moved] = lines(
        [{**first, "children": [a]}, second], [first, {**second, "children": [a]}]
    )
    renamed = lines(
        [{**first, "children": [a, b]}],
        [{**first, "name": "Other", "children": [b, a]}],
    )

    places = {"before": "Box", "after": "Box"}
    assert moved == {"code": "moved", "id": "a", "name": "A", **places}
    assert [one["code"] for one in renamed] == ["changed", "reordered"]


def every_setting(value: Item, path: tuple[str, ...] = ()) -> list[tuple[str, ...]]:
    found = []
    for key, inner in value.items():
        if isinstance(inner, dict) and inner:
            found += every_setting(inner, (*path, key))
        elif (*path, key) != ("id",):
            found.append((*path, key))
    return found


@pytest.mark.parametrize(
    "item",
    [
        text("a", expressions={"x": "{{ 1 }}"}, visible=False),
        {**widget_item("sensor-card", item_id="a"), "locked": True},
        container("a", [], layout={"mode": "row"}),
    ],
    ids=["primitive", "widget", "container"],
)
def test_every_setting_has_a_line_of_its_own(item: Item) -> None:
    before = validate_dashboard(dashboard_of([item]), DEFAULT_REGISTRY)
    [stored] = before["items"]
    settings = [one for one in every_setting(stored) if one != ("children",)]
    assert len(settings) > 5

    for *groups, key in settings:
        after = deepcopy(before)
        inner = after["items"][0]
        for group in groups:
            inner = inner[group]
        old = inner[key]
        inner[key] = ["another"]

        [line] = design_changes(before, after)

        assert line["field"] == [*groups, key]
        assert (line["before"], line["after"]) == (old, ["another"])


def test_a_setting_that_is_new_or_gone_has_only_one_value() -> None:
    template = {"value": "{{ 1 }}", "x": "{{ 2 }}"}
    plain, computed = text("a"), text("a", expressions=template)

    new, gone = lines([plain], [computed]), lines([computed], [plain])

    fields = [["expressions", "value"], ["expressions", "x"]]
    assert [one["field"] for one in new] == [one["field"] for one in gone] == fields
    assert [one["after"] for one in new] == list(template.values())
    assert [one["before"] for one in gone] == list(template.values())
    assert not any("before" in one for one in new)
    assert not any("after" in one for one in gone)


def test_an_empty_group_of_settings_has_a_line_too() -> None:
    def of(options: Item) -> Item:
        item = widget_item("not-installed", item_id="a")
        item["widget"]["options"] = options
        return item

    [new], [gone] = (
        lines([of(old)], [of(options)])
        for old, options in (({}, {"extra": {}}), ({"extra": {}}, {}))
    )

    assert new["field"] == gone["field"] == ["widget", "options", "extra"]
    assert (new["after"], gone["before"]) == ({}, {})


def test_settings_of_the_dashboard_have_no_element() -> None:
    [line] = lines([], [], timeFormat="24")

    assert line == {"code": "changed", "field": ["timeFormat"], "after": "24"}


def test_a_basic_dashboard_tells_of_the_region_and_not_of_the_frame() -> None:
    before, after = (
        validate_dashboard(
            {**dashboard_of([]), **basic([]), "items": [{**in_region("a"), **region}]},
            DEFAULT_REGISTRY,
        )
        for region in ({}, {"region": "b"})
    )

    [line] = design_changes(before, after)

    assert (line["field"], line["before"], line["after"]) == (["region"], "a", "b")


def test_a_basic_dashboard_has_no_order() -> None:
    regions = [in_region("a", name="A"), in_region("b", name="B")]
    before, after = (
        validate_dashboard({**dashboard_of([]), **basic(items)}, DEFAULT_REGISTRY)
        for items in (regions, regions[::-1])
    )

    assert design_changes(before, after) == []


def test_the_content_of_a_picture_is_in_no_line() -> None:
    old, new = (picture_item("a", address_of(size)) for size in (4000, 4004))

    changes = lines([old], [new])

    assert changes
    assert max(len(str(one)) for one in changes) < 500
