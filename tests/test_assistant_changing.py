"""An assistant can propose changes to a saved dashboard, which only wait."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

import pytest

from custom_components.opendisplay_studio import assistant_proposing
from custom_components.opendisplay_studio.assistant_proposing import ProposeChanges
from custom_components.opendisplay_studio.assistant_yaml import write_yaml
from custom_components.opendisplay_studio.const import DOMAIN
from custom_components.opendisplay_studio.widget_reload import (
    async_reload_widgets,
    installed_widgets_path,
)

from . import test_assistant_hiding, test_assistants
from .test_assistant_hiding import ACME, ALARM, SHARED, store
from .test_assistant_hiding import text as any_text
from .test_assistant_proposing import image, propose, waiting, widget
from .test_basic_layout import basic, in_region
from .test_items import container
from .test_widgets import widget_item
from .uploaded_packages import package_files, write_package

if TYPE_CHECKING:
    from pathlib import Path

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
    first, second = before["items"]
    changed = {**first, "primitive": {**first["primitive"], "x": 40}}
    assert draft.content == {**before, "items": [second, changed]}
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
        ({"set": "a", "size": 1}, "a.size is not a setting"),
        ({"set": "a", "primitive": {"x": "?"}}, "a."),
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
    card = {key: value for key, value in in_region("c").items() if key != "frame"}
    swap = [{"set": "w-a", "into": "b"}, {"set": "w-b", "into": "a"}]

    swapped = await change(reader, dashboard_id, *swap)
    grid = await change(reader, dashboard_id, {"dashboard": {"layout": {"gap": 0}}})
    refused = [
        await change(reader, dashboard_id, operation)
        for operation in (
            {"add": text("t")},
            {"set": "w-a", "into": "b"},
            {"add": card, "into": "x"},
        )
    ]

    assert set(swapped["positions"]) == set(grid["positions"]) == {"w-a", "w-b"}
    assert refused[0]["message"].startswith("t.kind must be widget")
    assert refused[1]["message"] == (
        "w-b.region: b has a widget already, and holds only one"
    )
    assert refused[2]["message"] == (
        "w-c.region: it needs a region of the layout, not x"
    )
    assert len(waiting(reader)) == 2


@pytest.mark.parametrize("key", ["type", "version"])
async def test_the_type_and_the_version_of_an_inklet_stay(
    reader: Assistant, key: str
) -> None:
    card = widget("sensor-card", {"entities": [{"id": SHARED}]})
    dashboard_id = await store(reader, card)

    for operation in (
        {"set": "card", "widget": {key: "1.0.1"}},
        {"set": "card", "clear": [f"widget.{key}"]},
    ):
        refused = await change(reader, dashboard_id, operation)

        assert "Remove it and add a new one" in refused["message"]


async def test_nobody_learns_which_settings_a_missing_inklet_has(
    reader: Assistant,
) -> None:
    gone = widget_item("gone", options={"alarmPin": "4711"})
    dashboard_id = await store(reader, gone)

    there, absent = [
        await change(reader, dashboard_id, {"set": "w", "clear": [f"widget.{name}"]})
        for name in ("options.alarmPin", "sources.nothing")
    ]

    assert there == absent
    assert there["message"].startswith("Operation 1: the settings of an Inklet that")


@pytest.mark.parametrize(
    ("url", "code"),
    [
        ("https://nas.example/a.png", "web_address"),
        (
            "https://nas.example/?{{ states('sensor.kitchen') }}",
            "address_from_template",
        ),
    ],
)
async def test_an_address_in_a_text_does_not_allow_an_image_to_load_it(
    reader: Assistant, url: str, code: str
) -> None:
    title = widget_item("section-title", options={"text": url})
    dashboard_id = await store(reader, title)
    is_template = code == "address_from_template"
    new = image("/local/a.png", expressions={"url": url}) if is_template else image(url)

    answer = await change(reader, dashboard_id, {"add": new})

    told = {one["code"]: one["elements"] for one in answer["warnings"]}
    assert told[code] == ["image"]


@pytest.mark.parametrize("is_new", [True, False])
async def test_a_text_for_a_data_source_is_a_warning(
    reader: Assistant, tmp_path: Path, *, is_new: bool
) -> None:
    reader.hass.config.config_dir = str(tmp_path)
    folder = installed_widgets_path(reader.hass) / "acme_solar"
    write_package(folder, package_files(manifest=ACME))
    await async_reload_widgets(reader.hass)
    items = [
        widget_item("acme-solar", options={"account": ALARM}, item_id="option"),
        widget_item("acme-solar", sources={"device": [{"id": ALARM}]}, item_id="pick"),
        widget_item("acme-solar", options={"note": ALARM}, item_id="shown"),
    ]

    if is_new:
        answer = await propose(reader, write_yaml({"items": items}))
    else:
        dashboard_id = await store(reader)
        added = [{"add": item} for item in items]
        answer = await change(reader, dashboard_id, *added)

    told = {one["code"]: one["elements"] for one in answer["warnings"]}
    assert told["entities_unclear"] == ["option", "pick"]


@pytest.mark.parametrize("what", ["save", "delete"])
async def test_a_dashboard_that_changes_during_the_check_is_refused(
    reader: Assistant, monkeypatch: pytest.MonkeyPatch, what: str
) -> None:
    dashboard_id = await store(reader, text("a"))
    dashboards = reader.hass.data[DOMAIN].dashboards
    check = assistant_proposing.async_told_of_check

    async def checked_meanwhile(*inputs: Any) -> Item:
        told: Item = await check(*inputs)
        if what == "save":
            new = {**saved(reader, dashboard_id), "name": "New"}
            await dashboards.async_update(dashboard_id, new)
        else:
            await dashboards.async_delete(dashboard_id)
        return told

    monkeypatch.setattr(assistant_proposing, "async_told_of_check", checked_meanwhile)
    answer = await change(reader, dashboard_id, {"set": "a", "locked": True})

    code = "dashboard_changed" if what == "save" else "dashboard_unknown"
    assert answer["error"] == code
    assert waiting(reader) == []


async def test_no_size_tells_how_long_a_hidden_text_is(reader: Assistant) -> None:
    # In a row, the place of an element tells how wide the one before it is.
    rules = {"layoutRules": {"display": "flex"}}
    row = container("row", [text("a"), text("b", name=ADDRESS)], **rules)
    hidden = widget_item("section-title", options={"text": ADDRESS}, item_id="hidden")
    hidden["frame"] = {"x": 0, "y": 0, "width": 20, "height": 20}
    dashboard_id = await store(reader, row, hidden, text("plain"))

    names = ("row", "hidden", "plain")
    answer = await change(
        reader, dashboard_id, *({"set": name, "locked": True} for name in names)
    )

    assert set(answer["positions"]) == {"plain"}
    about = [one for one in answer["warnings"] if one["elements"] == ["hidden"]]
    assert about
    assert not [value for one in about for value in one.values() if type(value) is int]
