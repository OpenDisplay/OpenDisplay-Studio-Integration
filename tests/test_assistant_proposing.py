"""An assistant can propose a dashboard, which only waits until the user looks at it."""

from __future__ import annotations

import asyncio
import json
import re
from copy import deepcopy
from typing import TYPE_CHECKING, Any
from unittest.mock import AsyncMock

import probatio
import pytest

from custom_components.opendisplay_studio import (
    assistant_check,
    assistant_proposing,
    delivery,
)
from custom_components.opendisplay_studio.assistant_format import EXAMPLE
from custom_components.opendisplay_studio.assistant_proposing import ProposeDashboard
from custom_components.opendisplay_studio.assistant_yaml import write_yaml
from custom_components.opendisplay_studio.const import DOMAIN
from custom_components.opendisplay_studio.devices import list_display_devices

from . import test_assistant_hiding, test_assistants
from .test_assistant_hiding import ALARM, SHARED, share, store, text
from .test_devices import ColorScheme, add_device

if TYPE_CHECKING:
    from types import ModuleType

    from homeassistant.core import HomeAssistant

    from custom_components.opendisplay_studio.assistant_proposals import Proposal

    from .test_assistants import Assistant

    type Item = dict[str, Any]

assistant = test_assistants.assistant
reader = test_assistant_hiding.reader

SIZE = {"width": 400, "height": 300, "palette": "bwr"}


def waiting(assistant: Assistant) -> list[Proposal]:
    proposals: list[Proposal] = assistant.hass.data[DOMAIN].proposals.waiting()
    return proposals


async def propose(assistant: Assistant, yaml: str, **inputs: Any) -> dict[str, Any]:
    size = {} if "display_id" in inputs else SIZE
    usual = {"name": "Kitchen", "mode": "advanced", "yaml": yaml, **size}
    return await assistant.use(ProposeDashboard(), **{**usual, **inputs})


def image(url: str = "https://nas.example/a.png", **more: Any) -> Item:
    primitive = {"type": "dlimg", "url": url, "x": 0, "y": 0, "xsize": 9, "ysize": 9}
    return {"id": "image", "kind": "primitive", "primitive": primitive, **more}


def widget(kind: str, sources: Item) -> Item:
    frame = {"x": 0, "y": 0, "width": 300, "height": 200}
    settings = {"type": kind, "sources": sources, "options": {}}
    return {"id": "card", "kind": "widget", "frame": frame, "widget": settings}


async def test_a_proposal_only_waits_and_a_correction_takes_its_place(
    hass: HomeAssistant, reader: Assistant, hass_storage: dict[str, Any]
) -> None:
    hass.states.async_set("sensor.humidity", "40")
    share(hass, "sensor.humidity", is_shared=True)
    before = dict(hass_storage)

    answer = await propose(reader, EXAMPLE, note="With the humidity")
    [first] = waiting(reader)
    corrected = await propose(reader, "items: []", proposal_id=answer["proposal_id"])

    [second] = waiting(reader)
    assert answer.pop("status").startswith("Waits for the user in Studio. Nothing was")
    # The size of the container is written, and that of the text only the check knows.
    assert answer["positions"]["box"] == {"x": 20, "y": 200, "width": 360, "height": 80}
    assert answer["positions"]["humidity"]["width"] > 0
    assert answer["not_checked"] == {"humidity": ["value"]}
    assert (answer["proposal_id"], answer["warnings"]) == (first.proposal_id, [])
    assert corrected["proposal_id"] == second.proposal_id == first.proposal_id
    assert (first.draft.client, first.draft.note) == ("test", "With the humidity")
    content = first.draft.content
    assert (content["status"], content["display"]["deviceId"]) == ("draft", None)
    assert [item["id"] for item in content["items"]] == ["card", "box"]
    assert second.draft.content["items"] == []
    assert hass.data[DOMAIN].dashboards.list() == []
    assert hass_storage == before


@pytest.mark.parametrize(
    ("rotation", "size"), [(0, (800, 480)), (90, (480, 800))], ids=["as is", "turned"]
)
async def test_a_dashboard_for_a_display_has_its_size_and_colors(
    hass: HomeAssistant, reader: Assistant, rotation: int, size: tuple[int, int]
) -> None:
    add_device(hass, "Hall", (800, 480, ColorScheme.BWR))
    display_id = list_display_devices(hass)[0]["id"]
    yaml = f"display: {{rotation: {rotation}}}\nitems: []"

    await propose(reader, yaml, display_id=display_id)

    [proposal] = waiting(reader)
    display = proposal.draft.content["display"]
    assert (display["width"], display["height"]) == size
    assert (display["palette"], display["deviceId"]) == ("bwr", display_id)


@pytest.mark.parametrize(
    ("yaml", "inputs", "message"),
    [
        ("- 1", {}, "The YAML has to be a dashboard"),
        ("a: 1\na: 2", {}, "Line 2: This name is there twice."),
        ("display: 1\nitems: []", {}, "display must be an object"),
        ("name: Hall\nitems: []", {}, "name is not the same everywhere"),
        ("display: {width: 9}\nitems: []", {}, "width is not the same everywhere"),
        ("items: []", {"display_id": "unknown"}, "No loaded display"),
        ("items: []", {"width": 9}, "display.width"),
        ("status: ready\nitems: []", {}, "dashboard.status is not a setting"),
        (
            "display: {deviceId: a}\nitems: []",
            {},
            "display.deviceId is not a setting",
        ),
        ("items: []", {"mode": "basic"}, "layout"),
        ("items: []", {"note": "(hidden)"}, "(hidden) stands for something"),
        (r'items: ["(hid\u0064en)"]', {}, "(hidden) stands for something"),
        ("items: []", {"width": 400.9}, "This tool cannot use these inputs."),
        pytest.param(
            f"items: []\n? {'z' * 33_000}\n: 1", {}, "dashboard.zzz", id="too long"
        ),
        ("items: []", {"proposal_id": "gone"}, "No such proposal waits"),
        (write_yaml({"items": [text(sise=1)]}), {}, "t.sise is not a setting"),
        (write_yaml({"items": [widget("acme", {})]}), {}, "There is no Inklet of"),
    ],
)
async def test_what_is_wrong_is_told_and_nothing_is_kept(
    reader: Assistant, yaml: str, inputs: dict[str, Any], message: str
) -> None:
    answer = await propose(reader, yaml, **inputs)

    assert answer["message"].startswith(message)
    assert len(answer["message"]) <= 2000
    assert waiting(reader) == []


@pytest.mark.parametrize("entity_id", [ALARM, "sensor.does_not_exist"])
@pytest.mark.parametrize("place", ["source", "template", "binding"])
async def test_an_entity_that_is_not_shared_is_refused_as_one_that_does_not_exist(
    reader: Assistant, place: str, entity_id: str
) -> None:
    items = {
        "source": lambda one: widget("sensor-card", {"entities": [{"id": one}]}),
        "template": lambda one: text(
            expressions={"value": f"{{{{ states('{one}') }}}}"}
        ),
        "binding": lambda one: text(
            bindings={
                "value": {
                    "kind": "entity",
                    "entity": one,
                    "decimals": "auto",
                    "unit": "auto",
                }
            }
        ),
    }

    allowed = await propose(reader, write_yaml({"items": [items[place](SHARED)]}))
    refused = await propose(reader, write_yaml({"items": [items[place](entity_id)]}))

    assert allowed["warnings"] == []
    assert refused["message"] == (
        "These entities do not exist or are not shared with assistants: "
        f"{entity_id}. Use find_entities"
    )


@pytest.mark.parametrize(
    "expressions", [{}, {"url": "https://a.example/{{ now() }}"}], ids=["text", "both"]
)
async def test_a_web_address_is_a_warning_that_does_not_repeat_it(
    reader: Assistant, expressions: dict[str, str]
) -> None:
    box = {"x": 0, "y": 0, "width": 300, "height": 200}
    children = [image(expressions=expressions)]
    container = {"id": "box", "kind": "container", **box, "children": children}
    answer = await propose(reader, write_yaml({"items": [container]}))

    assert [(one["code"], one["elements"]) for one in answer["warnings"]] == [
        ("web_address", ["image"])
    ]
    assert "example" not in str(answer)


@pytest.mark.parametrize(
    ("module", "step"),
    [
        (assistant_proposing, "async_checked_file"),
        (assistant_check, "async_render_dashboard"),
    ],
    ids=["validation", "drawing"],
)
@pytest.mark.parametrize(
    ("is_on_again", "code"),
    [(False, "turned_off"), (True, "proposals_forgotten")],
    ids=["off", "off and on"],
)
async def test_turning_off_forgets_all_also_what_is_being_checked(  # noqa: PLR0913
    reader: Assistant,
    monkeypatch: pytest.MonkeyPatch,
    module: ModuleType,
    step: str,
    code: str,
    *,
    is_on_again: bool,
) -> None:
    await propose(reader, "items: []")
    assert len(waiting(reader)) == 1
    work = getattr(module, step)

    async def work_while_turned_off(*arguments: Any, **options: Any) -> Any:
        await reader.turn(on=False)
        assert waiting(reader) == []
        await reader.turn(on=is_on_again)
        return await work(*arguments, **options)

    monkeypatch.setattr(module, step, work_while_turned_off)

    answer = await propose(reader, "items: []")

    assert answer["error"] == code
    assert waiting(reader) == []


async def test_only_one_proposal_is_drawn_at_a_time_and_waiting_has_a_limit(
    reader: Assistant, monkeypatch: pytest.MonkeyPatch
) -> None:
    drawn: list[str] = []

    async def never_end(_hass: HomeAssistant, content: Item, **_options: Any) -> None:
        drawn.append(content["name"])
        await asyncio.Event().wait()

    monkeypatch.setattr(assistant_check, "async_render_dashboard", never_end)
    monkeypatch.setattr(assistant_check, "CHECK_SECONDS", 0.05)
    lock = reader.hass.data[DOMAIN].proposal_check

    async with asyncio.timeout(5):
        async with lock:
            waited = await propose(reader, "items: []", name="Waits")
        stopped = await propose(reader, "items: []", name="Too slow")

    assert drawn == ["Too slow"]
    assert not lock.locked()
    for answer in (waited, stopped):
        assert [one["code"] for one in answer["warnings"]] == ["check_unfinished"]
        assert not answer.keys() & {"positions", "not_checked"}
    assert len(waiting(reader)) == 2


async def test_what_cannot_be_drawn_is_kept_with_a_warning(
    reader: Assistant, monkeypatch: pytest.MonkeyPatch
) -> None:
    compiling = AsyncMock(side_effect=ValueError("21.4711"))
    monkeypatch.setattr(delivery, "async_compile_dashboard", compiling)

    answer = await propose(reader, "items: []")

    [warning] = answer["warnings"]
    assert warning["message"] == "The dashboard cannot be drawn (ValueError)"
    assert len(waiting(reader)) == 1


async def test_the_check_cannot_change_what_is_kept(
    reader: Assistant, monkeypatch: pytest.MonkeyPatch
) -> None:
    draw = delivery.async_render_dashboard

    async def draw_and_change(
        hass: HomeAssistant, content: Item, **options: Any
    ) -> Any:
        content["items"][0]["primitive"]["value"] = "Changed"
        return await draw(hass, content, **options)

    monkeypatch.setattr(assistant_check, "async_render_dashboard", draw_and_change)

    await propose(reader, write_yaml({"items": [text("Mine")]}))

    [proposal] = waiting(reader)
    assert proposal.draft.content["items"][0]["primitive"]["value"] == "Mine"


@pytest.mark.parametrize(
    ("count", "codes"),
    [
        (60, {"web_address", "below_minimum_size", "elements_dropped"}),
        (90, {"web_address"}),
    ],
    ids=["without positions", "without warnings of the check"],
)
async def test_a_proposal_with_a_long_answer_is_kept_and_told_shorter(
    reader: Assistant, count: int, codes: set[str]
) -> None:
    small = widget("sensor-card", {"entities": [{"id": SHARED}]})
    small["frame"] = {"x": 0, "y": 0, "width": 20, "height": 20}
    many = [{**small, "id": f"{number}-{'a' * 60}"} for number in range(count)]

    answer = await propose(reader, json.dumps({"items": [image(), *many]}))

    told = {one["code"] for one in answer["warnings"]}
    assert told == {*codes, "check_shortened"}
    assert not answer.keys() & {"positions", "not_checked"}
    assert len(json.dumps(answer, separators=(",", ":"))) <= 32 * 1024
    assert len(waiting(reader)) == 1


async def test_the_check_tells_what_does_not_fit_but_no_value_of_the_home(
    hass: HomeAssistant, reader: Assistant
) -> None:
    template = {"x": f"{{{{ states('{SHARED}') }}}}"}
    small = {**widget("sensor-card", {"entities": [{"id": SHARED}]}), "name": "s3cret"}
    # As long as a token.
    small["id"] = "ab12" * 8
    small["frame"] = {"x": 0, "y": 50, "width": 20, "height": 20}
    moved = text(expressions=template)
    # A warning quotes the font, and this one looks like a token.
    moved["primitive"]["font"] = "s3cret" * 6 + ".ttf"
    yaml = write_yaml({"items": [moved, small, image()]})

    answers = []
    for state in ("21.4711", "a much longer state 4711"):
        hass.states.async_set(SHARED, state, {"friendly_name": "s3cret"})
        answers.append(await propose(reader, yaml))

    first, second = answers
    assert first.pop("proposal_id") != second.pop("proposal_id")
    assert first == second
    assert first["positions"]["t"]["x"] == 10
    assert first["not_checked"] == {"t": ["x"], "image": ["picture"]}
    sizes = [one for one in first["warnings"] if "excess" in one]
    assert sizes
    assert all(one["elements"] == [small["id"]] for one in sizes)
    assert small["id"] in first["positions"]
    assert not [one for one in ("4711", "s3cret") if one in str(first)]


async def test_a_size_can_be_a_decimal_number_without_a_part_of_a_pixel(
    reader: Assistant,
) -> None:
    answer = await propose(reader, "items: [] # (hidden)", width=400.0)

    assert answer["warnings"] == []


async def test_a_chat_can_propose_a_new_dashboard_and_changes(
    hass: HomeAssistant, reader: Assistant, hass_storage: dict[str, Any]
) -> None:
    add_device(hass, "Hall", (400, 300, ColorScheme.BWR))
    for entity_id in ("sensor.kitchen", "sensor.humidity"):
        hass.states.async_set(entity_id, "40")
        share(hass, entity_id, is_shared=True)
    dashboard_id = await store(reader, text(id="a"), name="Hall")
    before = deepcopy(hass_storage)
    chat = await reader.chat()
    # The prompt names no tool that the chat does not have.
    named = set(re.findall(r"\b\w+_\w+\b", chat.api_prompt))
    assert named <= {tool.name for tool in chat.tools}

    [display] = (await reader.ask("list_displays"))["displays"]
    told = await reader.ask("describe_elements", types=["format"])
    new = {"name": "Kitchen", "mode": "advanced", "yaml": told["format"]["example"]}
    proposed = await reader.ask("propose_dashboard", **new, display_id=display["id"])
    assert "error" not in proposed, proposed
    read = await reader.ask("read_dashboard", dashboard_id=dashboard_id)
    changed = await reader.ask(
        "propose_changes",
        dashboard_id=dashboard_id,
        version=read["version"],
        changes="- {set: a, locked: true}",
    )
    assert "error" not in changed, changed

    drafts = [proposal.draft for proposal in waiting(reader)]
    assert [draft.dashboard_id for draft in drafts] == [None, dashboard_id]
    assert drafts[1].content["items"][0]["locked"]
    assert hass_storage == before


def test_an_assistant_knows_that_the_tool_does_not_only_read() -> None:
    tool = ProposeDashboard()
    inputs = probatio.to_openapi(tool.parameters)["properties"]

    assert not tool.annotations.read_only
    assert {one["type"] for one in inputs.values()} == {"string", "integer"}
    assert all(
        one["description"].startswith(("Required.", "Optional."))
        for one in inputs.values()
    )
