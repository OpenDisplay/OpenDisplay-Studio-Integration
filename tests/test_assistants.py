"""AI assistants of Home Assistant read lists of Studio, if the user turned that on."""

from __future__ import annotations

import asyncio
import json
import subprocess
import sys
from typing import TYPE_CHECKING, Any
from unittest.mock import AsyncMock, Mock

import probatio
import pytest
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_USER
from homeassistant.core import Context
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import llm
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.opendisplay_studio import assistant_access
from custom_components.opendisplay_studio.assistant_proposals import Draft
from custom_components.opendisplay_studio.assistant_tools import ReadingTool
from custom_components.opendisplay_studio.const import DOMAIN

from .test_devices import ColorScheme, add_device
from .test_send_dashboard import design

if TYPE_CHECKING:
    from collections.abc import Callable, Coroutine

    from homeassistant.core import HomeAssistant

    from custom_components.opendisplay_studio import OpenDisplayStudioData

    type Call = Callable[..., Coroutine[Any, Any, dict[str, Any]]]

TOOLS_MODULE = "custom_components.opendisplay_studio.assistant_api"
ONLY_ADMINISTRATORS = (
    "Only an administrator who is signed in can use OpenDisplay Studio."
)


class Assistant:
    """Uses the tools as a chat of Home Assistant does, but without any AI."""

    def __init__(self, hass: HomeAssistant, entry: MockConfigEntry) -> None:
        self.hass = hass
        self.entry = entry
        self.user_id: str | None = None

    async def sign_in(
        self, group: str = GROUP_ID_ADMIN, *, is_system: bool = False, **changes: Any
    ) -> None:
        auth = self.hass.auth
        create = auth.async_create_system_user if is_system else auth.async_create_user
        user = await create("Somebody", group_ids=[group])
        await self.hass.auth.async_update_user(user, **changes)
        self.user_id = user.id

    async def turn(self, *, on: bool) -> None:
        """Use the page of the integration as a user does."""
        flows = self.hass.config_entries.options
        form = await flows.async_init(self.entry.entry_id)
        assert form["type"] is FlowResultType.FORM
        result = await flows.async_configure(form["flow_id"], {"assistants": on})
        assert result["type"] is FlowResultType.CREATE_ENTRY
        await self.hass.async_block_till_done()

    @property
    def is_offered(self) -> bool:
        return DOMAIN in {api.id for api in llm.async_get_apis(self.hass)}

    def context(self) -> llm.LLMContext:
        context = Context(user_id=self.user_id)
        return llm.LLMContext("test", context, "en", "conversation", None)

    async def chat(self) -> llm.APIInstance:
        return await llm.async_get_api(self.hass, DOMAIN, self.context())

    async def use(self, tool: llm.Tool, **inputs: Any) -> dict[str, Any]:
        call = llm.ToolInput(tool.name, inputs)
        result = await tool.async_call(self.hass, call, self.context())
        assert isinstance(result, llm.ToolResult)
        assert result.error is ("error" in result.data)
        return dict(result.data)

    async def ask(self, name: str, **inputs: Any) -> dict[str, Any]:
        tools = {tool.name: tool for tool in (await self.chat()).tools}
        return await self.use(tools[name], **inputs)


@pytest.fixture
async def assistant(
    hass: HomeAssistant,
    action: None,
    monkeypatch: pytest.MonkeyPatch,
) -> Assistant:
    # An earlier test may have loaded it.
    monkeypatch.delitem(sys.modules, TOOLS_MODULE, raising=False)
    entry = MockConfigEntry(domain=DOMAIN, version=2)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return Assistant(hass, entry)


async def test_the_switch_works_without_a_reload_and_is_off_at_first(
    assistant: Assistant, call: Call
) -> None:
    async def seen() -> tuple[bool, bool]:
        """Return what the assistants get, and what the settings of Studio say."""
        answer = await call("assistant_access")
        return assistant.is_offered, answer["result"]["isOn"]

    assert TOOLS_MODULE not in sys.modules
    unloads: list[bool] = []
    assistant.entry.async_on_unload(lambda: unloads.append(True))
    states = [await seen()]
    for on in (True, False, True):
        await assistant.turn(on=on)
        states.append(await seen())

    assert states == [(on, on) for on in (False, True, False, True)]
    assert unloads == []


async def test_turning_off_forgets_what_was_proposed(assistant: Assistant) -> None:
    await assistant.turn(on=True)
    proposals = assistant.hass.data[DOMAIN].proposals
    proposals.keep(Draft("anthropic", "", {}))

    await assistant.turn(on=False)

    assert proposals.waiting() == []


async def test_turned_off_while_the_tools_load_nothing_is_offered(
    hass: HomeAssistant, assistant: Assistant, monkeypatch: pytest.MonkeyPatch
) -> None:
    has_begun, may_go_on = asyncio.Event(), asyncio.Event()
    load = assistant_access.async_import_module

    async def load_slowly(hass: HomeAssistant, name: str) -> Any:
        has_begun.set()
        await may_go_on.wait()
        return await load(hass, name)

    monkeypatch.setattr(assistant_access, "async_import_module", load_slowly)
    entry = assistant.entry

    hass.config_entries.async_update_entry(entry, options={"assistants": True})
    await has_begun.wait()
    hass.config_entries.async_update_entry(entry, options={"assistants": False})
    may_go_on.set()
    await hass.async_block_till_done()

    assert not assistant.is_offered


async def test_an_unload_ends_it_and_the_next_start_brings_it_back(
    hass: HomeAssistant, assistant: Assistant
) -> None:
    await assistant.turn(on=True)
    entry_id = assistant.entry.entry_id

    assert await hass.config_entries.async_unload(entry_id)
    assert not assistant.is_offered
    assert await hass.config_entries.async_setup(entry_id)
    assert assistant.is_offered

    await hass.config_entries.async_remove(entry_id)
    assert not assistant.is_offered


async def test_after_a_failed_unload_only_a_new_entry_offers_it_again(
    hass: HomeAssistant, assistant: Assistant, monkeypatch: pytest.MonkeyPatch
) -> None:
    await assistant.turn(on=True)
    entries, entry = hass.config_entries, assistant.entry

    with monkeypatch.context() as patch:
        patch.setattr(entries, "async_unload_platforms", AsyncMock(return_value=False))
        assert not await entries.async_unload(entry.entry_id)
    offered = [assistant.is_offered]
    # Home Assistant still tells of changes then.
    entries.async_update_entry(entry, options={"assistants": True, "other": 1})
    await hass.async_block_till_done()
    offered.append(assistant.is_offered)
    await entries.async_remove(entry.entry_id)
    offered.append(assistant.is_offered)
    new = MockConfigEntry(domain=DOMAIN, version=2, options={"assistants": True})
    new.add_to_hass(hass)
    assert await entries.async_setup(new.entry_id)
    offered.append(assistant.is_offered)

    assert offered == [False, False, False, True]


def test_studio_alone_does_not_load_the_tools_for_assistants() -> None:
    """Another process, because the tests load them themselves."""
    code = (
        "import sys, custom_components.opendisplay_studio.config_flow\n"
        "print([name for name in sys.modules if name in ("
        f"'homeassistant.helpers.llm', '{TOOLS_MODULE}')])"
    )

    result = subprocess.run(  # noqa: S603 - only the code above
        [sys.executable, "-c", code], capture_output=True, text=True, check=True
    )

    assert result.stdout.strip() == "[]"


@pytest.mark.parametrize(
    ("group", "changes", "is_allowed"),
    [
        (GROUP_ID_ADMIN, {}, True),
        (GROUP_ID_USER, {}, False),
        (GROUP_ID_ADMIN, {"is_active": False}, False),
        # The Supervisor and the cloud of Home Assistant have such a user.
        (GROUP_ID_ADMIN, {"is_system": True}, False),
        # A voice device names nobody.
        (None, {}, False),
    ],
    ids=["administrator", "other user", "inactive administrator", "system", "nobody"],
)
async def test_only_an_active_administrator_gets_and_uses_the_tools(
    assistant: Assistant,
    group: str | None,
    changes: dict[str, Any],
    *,
    is_allowed: bool,
) -> None:
    await assistant.turn(on=True)
    await assistant.sign_in()
    tools = (await assistant.chat()).tools
    assert len(tools) == 6
    assistant.user_id = None
    if group is not None:
        await assistant.sign_in(group, **changes)

    chat = await assistant.chat()
    answers = [await assistant.use(tool) for tool in tools]

    if is_allowed:
        assert {tool.name for tool in chat.tools} == {tool.name for tool in tools}
        # Two need an input. The others have answered.
        refused = [answer.get("error") for answer in answers]
        assert refused.count(None) == 4
        assert refused.count("invalid_input") == 2
        return
    assert (chat.tools, chat.api_prompt) == ([], ONLY_ADMINISTRATORS)
    refusal = {"error": "not_allowed", "message": ONLY_ADMINISTRATORS}
    assert answers == [refusal] * 6


async def test_a_chat_that_still_has_a_tool_gets_nothing_after_the_switch(
    assistant: Assistant,
) -> None:
    await assistant.turn(on=True)
    await assistant.sign_in()
    tools = (await assistant.chat()).tools

    await assistant.turn(on=False)

    codes = [(await assistant.use(tool))["error"] for tool in tools]
    assert codes == ["turned_off"] * 6
    with pytest.raises(HomeAssistantError):
        await assistant.chat()


@pytest.mark.parametrize("inputs", [{"types": ["text"]}, {"types": ["unknown"]}])
@pytest.mark.parametrize("change", ["switch", "user"])
async def test_who_loses_access_during_a_call_gets_no_answer(
    assistant: Assistant,
    monkeypatch: pytest.MonkeyPatch,
    change: str,
    inputs: dict[str, Any],
) -> None:
    await assistant.turn(on=True)
    # The first user is the owner, whom nobody can deactivate.
    await assistant.sign_in()
    await assistant.sign_in()
    [tool] = [
        tool
        for tool in (await assistant.chat()).tools
        if tool.name == "describe_elements"
    ]
    assert isinstance(tool, ReadingTool)
    read = tool.async_read

    async def read_during_the_change(*arguments: Any) -> dict[str, Any]:
        if change == "switch":
            await assistant.turn(on=False)
        else:
            user = await assistant.hass.auth.async_get_user(assistant.user_id or "")
            assert user is not None
            await assistant.hass.auth.async_update_user(user, is_active=False)
        return await read(*arguments)

    monkeypatch.setattr(tool, "async_read", read_during_the_change)

    answer = await assistant.use(tool, **inputs)

    expected = "turned_off" if change == "switch" else "not_allowed"
    assert (answer.keys(), answer["error"]) == ({"error", "message"}, expected)


async def test_displays_are_listed_without_addresses(
    hass: HomeAssistant, assistant: Assistant
) -> None:
    await assistant.turn(on=True)
    await assistant.sign_in()
    add_device(hass, "Hall", (800, 480, ColorScheme.BWR), rotation_enum=90)
    add_device(hass, "Shed", None)
    # What OpenDisplay calls a display that does not say its name.
    add_device(hass, "aa:bb:cc:dd:ee:ff", (296, 128, ColorScheme.MONO))

    displays = (await assistant.ask("list_displays"))["displays"]

    assert all(display.pop("id") for display in displays)
    assert displays == [
        {
            "name": "(hidden)",
            "loaded": True,
            "width": 296,
            "height": 128,
            "palette": "bw",
        },
        {
            "name": "Hall",
            "loaded": True,
            "width": 480,
            "height": 800,
            "palette": "bwr",
        },
        {"name": "Shed", "loaded": False},
    ]


async def test_dashboards_are_listed_in_parts_without_their_content(
    studio: OpenDisplayStudioData, assistant: Assistant
) -> None:
    await assistant.turn(on=True)
    await assistant.sign_in()
    names = [f"Dashboard {number:02}" for number in range(50)]
    for name in (*names, "See https://user:secret@nas.example/a.png"):
        await studio.dashboards.async_create({**design(), "name": name})

    first = await assistant.ask("list_dashboards")
    rest = await assistant.ask("list_dashboards", offset=50)

    [hidden, *others] = [*first["dashboards"], *rest["dashboards"]]
    assert [entry["name"] for entry in others] == names
    assert len(first["dashboards"]) == 50
    assert (first["more"], rest["more"]) == (True, False)
    [stored] = [one for one in studio.dashboards.list() if one["id"] == hidden["id"]]
    assert hidden == {
        "id": stored["id"],
        "name": "(hidden)",
        "mode": "advanced",
        "status": stored["status"],
        "width": stored["display"]["width"],
        "height": stored["display"]["height"],
        "palette": stored["display"]["palette"],
    }
    assert "secret" not in json.dumps([first, rest])


async def test_a_wrong_input_is_an_answer_and_no_failure_of_the_chat(
    assistant: Assistant,
) -> None:
    await assistant.turn(on=True)
    await assistant.sign_in()

    answer = await assistant.ask("list_dashboards", offset=-1)

    assert answer["error"] == "invalid_input"
    # Who may not use a tool does not learn either whether the input was right.
    tools = (await assistant.chat()).tools
    assistant.user_id = None
    answers = [await assistant.use(tool, offset=-1) for tool in tools]
    assert [answer["error"] for answer in answers] == ["not_allowed"] * 6


async def test_other_programs_get_the_inputs_of_each_tool(assistant: Assistant) -> None:
    """The MCP Server of Home Assistant describes them like this."""
    await assistant.turn(on=True)
    await assistant.sign_in()

    inputs = {
        tool.name: probatio.to_openapi(tool.parameters)["properties"]
        for tool in (await assistant.chat()).tools
    }

    assert inputs["list_displays"] == {}
    assert inputs["read_dashboard"]["dashboard_id"]["type"] == "string"
    types = inputs["describe_elements"]["types"]
    assert (types["items"], types["maxItems"]) == ({"type": "string"}, 8)
    finding = inputs["find_entities"]
    assert finding.keys() == {"text", "domain", "for_source", "limit"}
    assert (finding["text"]["type"], finding["limit"]["maximum"]) == ("string", 50)
    offset = inputs["list_dashboards"]["offset"]
    assert (offset["type"], offset["minimum"], offset["default"]) == ("integer", 0, 0)


async def test_a_failure_is_an_answer_and_the_log_does_not_quote_it(
    assistant: Assistant,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    await assistant.turn(on=True)
    await assistant.sign_in()
    error = ValueError("no answer of https://nas.example/a.png?authSig=secret")
    store = assistant.hass.data[DOMAIN].dashboards
    monkeypatch.setattr(store, "list", Mock(side_effect=error))

    answer = await assistant.ask("list_dashboards")

    assert answer["error"] == "failed"
    assert "list_dashboards for assistants failed: ValueError in" in caplog.text
    assert "no answer" not in caplog.text
