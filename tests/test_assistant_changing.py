"""An assistant can propose changes to a saved dashboard, which only wait."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

import pytest

from custom_components.opendisplay_studio.assistant_proposing import ProposeChanges
from custom_components.opendisplay_studio.assistant_yaml import write_yaml
from custom_components.opendisplay_studio.const import DOMAIN

from . import test_assistant_hiding, test_assistants
from .test_assistant_hiding import ALARM, SHARED, store
from .test_assistant_hiding import text as any_text
from .test_assistant_proposing import image, waiting, widget
from .test_basic_layout import basic, in_region
from .test_items import container

if TYPE_CHECKING:
    from .test_assistants import Assistant

    type Item = dict[str, Any]

assistant = test_assistants.assistant
reader = test_assistant_hiding.reader

# Read as a token, so an assistant is never told of it.
HIDDEN_ID = "ab12" * 8
ADDRESS = "nas.example/s3cret"
NOT_SHARED = "These entities do not exist or are not shared"


def text(item_id: str, **more: Any) -> Item:
    return any_text(id=item_id, **more)


def saved(assistant: Assistant, dashboard_id: str) -> Item:
    dashboard: Item = assistant.hass.data[DOMAIN].dashboards.get(dashboard_id)
    return dashboard


async def change(
    assistant: Assistant, dashboard_id: str, /, *operations: Item, **inputs: Any
) -> Item:
    usual = {
        "dashboard_id": dashboard_id,
        "version": saved(assistant, dashboard_id)["updatedAt"],
        "changes": write_yaml(list(operations)),
    }
    return await assistant.use(ProposeChanges(), **{**usual, **inputs})


def state_of(entity_id: str) -> Item:
    return {"value": f"{{{{ states('{entity_id}') }}}}"}


async def test_changes_wait_with_their_base_and_the_dashboard_stays(
    reader: Assistant,
) -> None:
    dashboard_id = await store(reader, text("a"), text("b"), timeFormat="24")
    before = saved(reader, dashboard_id)
    move = {"set": "a", "primitive": {"x": 40}, "after": "b"}
    rename = {"dashboard": {"name": "Evening"}, "clear": ["timeFormat"]}

    answer = await change(reader, dashboard_id, move, rename)
    corrected = await change(
        reader, dashboard_id, move, proposal_id=answer["proposal_id"]
    )

    [proposal] = waiting(reader)
    draft = proposal.draft
    assert corrected["proposal_id"] == answer["proposal_id"] == proposal.proposal_id
    assert (proposal.revision, draft.dashboard_id) == (2, dashboard_id)
    assert draft.change is not None
    assert (draft.change.base, draft.change.operations) == (before, [move])
    assert [one["id"] for one in draft.content["items"]] == ["b", "a"]
    assert draft.content == {**before, "items": draft.content["items"]}
    assert saved(reader, dashboard_id) == before
    assert list(answer["positions"]) == ["a"]


async def test_a_setting_of_the_dashboard_can_be_cleared(reader: Assistant) -> None:
    dashboard_id = await store(reader, timeFormat="24")

    await change(reader, dashboard_id, {"dashboard": {}, "clear": ["timeFormat"]})

    [proposal] = waiting(reader)
    assert "timeFormat" not in proposal.draft.content


async def test_what_the_dashboard_has_already_needs_no_sharing_and_no_warning(
    reader: Assistant,
) -> None:
    unclear = {"value": "{{ states('sen' ~ 'sor.a') }}"}
    box = container("box", [text("alarm", expressions=state_of(ALARM))])
    missing = widget("acme", {"things": [{"id": "x"}]})
    base = [box, image(), text("unclear", expressions=unclear), missing]
    dashboard_id = await store(reader, *base)

    old = await change(
        reader,
        dashboard_id,
        {"set": "alarm", "into": None},
        {"set": "unclear", "expressions": {"x": unclear["value"]}},
        {"set": "image", "primitive": {"x": 5}},
        {"set": "card", "frame": {"x": 5}},
        {"add": text("copy", expressions=state_of(ALARM))},
    )
    new = await change(
        reader,
        dashboard_id,
        {"set": "image", "primitive": {"url": "https://other.example/a.png"}},
        {"set": "card", "widget": {"sources": {"things": [{"id": "y"}]}}},
    )

    codes = ("entities_unclear", "web_address")
    assert [one for one in old["warnings"] if one["code"] in codes] == []
    told = {one["code"]: one["elements"] for one in new["warnings"]}
    assert {code: told[code] for code in codes} == {
        "entities_unclear": ["card"],
        "web_address": ["image"],
    }


@pytest.mark.parametrize(
    ("operation", "message"),
    [
        ({"set": "x"}, "Operation 1: there is no element with the id x"),
        ({"set": "a", "size": 1}, "Operation 1 (a).size is not a setting"),
        ({"set": "a", "primitive": {"x": "?"}}, "Operation 1 (a)."),
        ({"set": "a", "name": ""}, "a.name"),
        ({"set": "a", "name": "(hidden)"}, "(hidden) stands for something"),
        ({"set": "a", "expressions": state_of("sensor.x")}, NOT_SHARED),
        ({"add": widget("other", {})}, "There is no Inklet of the type other"),
        ({"remove": "box"}, "Operation 1: this container is not empty"),
        ({"dashboard": {"name": " "}}, "name must contain"),
    ],
)
async def test_what_is_wrong_is_told_with_ids_and_nothing_is_kept(
    reader: Assistant, operation: Item, message: str
) -> None:
    box = container("box", [text("child")])
    dashboard_id = await store(reader, text("a", name=ADDRESS), box)

    answer = await change(reader, dashboard_id, operation)

    assert answer["message"].startswith(message)
    assert "s3cret" not in str(answer)
    assert waiting(reader) == []


async def test_only_the_version_that_is_saved_can_be_changed(reader: Assistant) -> None:
    dashboard_id = await store(reader, text("a"))
    operation = {"remove": "a"}

    old = await change(reader, dashboard_id, operation, version="2026-01-01")
    unknown = await change(reader, dashboard_id, operation, dashboard_id="gone")

    assert [old["error"], unknown["error"]] == [
        "dashboard_changed",
        "dashboard_unknown",
    ]
    assert "Read it again" in old["message"]
    assert waiting(reader) == []


async def test_the_check_tells_only_of_what_was_touched_and_never_a_hidden_id(
    reader: Assistant,
) -> None:
    def wide(item_id: str) -> Item:
        small = widget("sensor-card", {"entities": [{"id": SHARED}]})
        small["frame"] = {"x": 0, "y": 0, "width": 20, "height": 20}
        return {**small, "id": item_id}

    template = {"x": "{{ 1 }}"}
    children = [wide(HIDDEN_ID), wide("inner"), text("t", expressions=template)]
    box = container("box", children)
    outside = [wide("outside"), text("other", expressions=template)]
    dashboard_id = await store(reader, box, *outside)

    answer = await change(reader, dashboard_id, {"set": "box", "x": 5})

    assert set(answer["positions"]) == {"box", "inner", "t"}
    assert answer["not_checked"] == {"t": ["x"]}
    told = {item_id for one in answer["warnings"] for item_id in one["elements"]}
    assert told == {"inner", "an element that you cannot see"}
    assert HIDDEN_ID not in str(answer)


async def test_a_basic_dashboard_keeps_its_rules_and_a_new_grid_touches_all(
    reader: Assistant,
) -> None:
    items = [in_region("a"), in_region("b")]
    dashboard_id = await store(reader, **basic(items))
    swap = [{"set": "w-a", "into": "b"}, {"set": "w-b", "into": "a"}]

    swapped = await change(reader, dashboard_id, *swap)
    grid = await change(reader, dashboard_id, {"dashboard": {"layout": {"gap": 0}}})
    refused = [
        await change(reader, dashboard_id, operation)
        for operation in ({"add": text("t")}, {"set": "w-a", "into": "b"})
    ]

    assert set(swapped["positions"]) == set(grid["positions"]) == {"w-a", "w-b"}
    assert refused[0]["message"].startswith("Operation 1 (t).kind must be widget")
    assert "region" in refused[1]["message"]
    assert len(waiting(reader)) == 2
