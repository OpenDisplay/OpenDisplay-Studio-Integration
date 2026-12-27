"""An assistant can propose a dashboard, which only waits until the user looks at it."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

import probatio
import pytest

from custom_components.opendisplay_studio import assistant_proposing
from custom_components.opendisplay_studio.assistant_format import EXAMPLE
from custom_components.opendisplay_studio.assistant_proposing import ProposeDashboard
from custom_components.opendisplay_studio.assistant_yaml import write_yaml
from custom_components.opendisplay_studio.const import DOMAIN
from custom_components.opendisplay_studio.devices import list_display_devices

from . import test_assistant_hiding, test_assistants
from .test_assistant_hiding import ALARM, SHARED, share, text
from .test_devices import ColorScheme, add_device

if TYPE_CHECKING:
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
    assert answer == {"proposal_id": first.proposal_id, "warnings": []}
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
    ("item", "codes"),
    [
        (text(expressions={"value": "{{ states('sen' ~ 'sor.a') }}"}), ["entities"]),
        (
            {
                "id": "plot",
                "kind": "primitive",
                "primitive": {
                    "type": "plot",
                    "data": [{"entity": SHARED}],
                    "x_start": 0,
                    "y_start": 0,
                    "x_end": 99,
                    "y_end": 99,
                },
                "expressions": {"data": "{{ [dict(entity='sen' ~ 'sor.secret')] }}"},
            },
            ["entities"],
        ),
        (widget("device-card", {"device": [{"id": "a"}]}), ["entities"]),
        (image(), ["web_address"]),
        (
            image(expressions={"url": "https://a.example/{{ now() }}"}),
            ["entities", "web_address", "address"],
        ),
    ],
    ids=[
        "template",
        "template for entities",
        "device",
        "address",
        "address from a template",
    ],
)
async def test_what_the_user_should_look_at_is_a_warning(
    reader: Assistant, item: Item, codes: list[str]
) -> None:
    box = {"x": 0, "y": 0, "width": 300, "height": 200, "children": [item]}
    container = {"id": "box", "kind": "container", **box}
    answer = await propose(reader, write_yaml({"items": [container]}))

    whole = {"entities": "entities_unclear", "address": "address_from_template"}
    assert [(one["code"], one["elements"]) for one in answer["warnings"]] == [
        (whole.get(code, code), [item["id"]]) for code in codes
    ]
    assert "nas.example" not in str(answer)


@pytest.mark.parametrize(
    ("is_on_again", "code"),
    [(False, "turned_off"), (True, "proposals_forgotten")],
    ids=["off", "off and on"],
)
async def test_turning_off_forgets_all_also_what_is_being_checked(
    reader: Assistant, monkeypatch: pytest.MonkeyPatch, code: str, *, is_on_again: bool
) -> None:
    await propose(reader, "items: []")
    assert len(waiting(reader)) == 1
    check = assistant_proposing.async_checked_file

    async def check_while_turned_off(*arguments: Any) -> Any:
        await reader.turn(on=False)
        assert waiting(reader) == []
        await reader.turn(on=is_on_again)
        return await check(*arguments)

    monkeypatch.setattr(
        assistant_proposing, "async_checked_file", check_while_turned_off
    )

    answer = await propose(reader, "items: []")

    assert answer["error"] == code
    assert waiting(reader) == []


async def test_an_answer_does_not_tell_which_domains_the_home_has(
    hass: HomeAssistant, reader: Assistant
) -> None:
    item = text(expressions={"value": "{{ 'acme.a' }}{{ states('valve.' ~ 'a') }}"})
    yaml = write_yaml({"items": [item]})

    before = await propose(reader, yaml)
    hass.states.async_set("acme.b", "on")
    after = await propose(reader, yaml)

    assert before.pop("proposal_id") != after.pop("proposal_id")
    assert before == after


async def test_a_size_can_be_a_decimal_number_without_a_part_of_a_pixel(
    reader: Assistant,
) -> None:
    answer = await propose(reader, "items: [] # (hidden)", width=400.0)

    assert answer["warnings"] == []


def test_an_assistant_knows_that_the_tool_does_not_only_read() -> None:
    tool = ProposeDashboard()
    inputs = probatio.to_openapi(tool.parameters)["properties"]

    assert not tool.annotations.read_only
    assert {one["type"] for one in inputs.values()} == {"string", "integer"}
    assert all(
        one["description"].startswith(("Required.", "Optional."))
        for one in inputs.values()
    )
