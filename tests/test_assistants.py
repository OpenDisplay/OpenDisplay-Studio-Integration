"""AI assistants of Home Assistant read lists of Studio, if the user turned that on."""

from __future__ import annotations

import json
import subprocess
import sys
from typing import TYPE_CHECKING, Any

import pytest
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_USER
from homeassistant.core import Context
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import llm
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.opendisplay_studio.const import DOMAIN

from .test_devices import ColorScheme, add_device
from .test_send_dashboard import design

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from custom_components.opendisplay_studio import OpenDisplayStudioData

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

    async def sign_in(self, group: str = GROUP_ID_ADMIN, **changes: Any) -> None:
        user = await self.hass.auth.async_create_user("Somebody", group_ids=[group])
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
    assistant: Assistant,
) -> None:
    assert TOOLS_MODULE not in sys.modules
    offered = [assistant.is_offered]
    for on in (True, False, True):
        await assistant.turn(on=on)
        offered.append(assistant.is_offered)

    assert offered == [False, True, False, True]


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
        # A voice device names nobody.
        (None, {}, False),
    ],
    ids=["administrator", "other user", "inactive administrator", "nobody"],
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
    assert len(tools) == 2
    assistant.user_id = None
    if group is not None:
        await assistant.sign_in(group, **changes)

    chat = await assistant.chat()
    answers = [await assistant.use(tool) for tool in tools]

    if is_allowed:
        assert {tool.name for tool in chat.tools} == {tool.name for tool in tools}
        assert not any("error" in answer for answer in answers)
        return
    assert (chat.tools, chat.api_prompt) == ([], ONLY_ADMINISTRATORS)
    refusal = {"error": "not_allowed", "message": ONLY_ADMINISTRATORS}
    assert answers == [refusal, refusal]


async def test_a_chat_that_still_has_a_tool_gets_nothing_after_the_switch(
    assistant: Assistant,
) -> None:
    await assistant.turn(on=True)
    await assistant.sign_in()
    tools = (await assistant.chat()).tools

    await assistant.turn(on=False)

    codes = [(await assistant.use(tool))["error"] for tool in tools]
    assert codes == ["turned_off", "turned_off"]
    with pytest.raises(HomeAssistantError):
        await assistant.chat()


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
            "name": "<address>",
            "available": True,
            "width": 296,
            "height": 128,
            "palette": "bw",
        },
        {
            "name": "Hall",
            "available": True,
            "width": 480,
            "height": 800,
            "palette": "bwr",
        },
        {"name": "Shed", "available": False},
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

    assert [entry["name"] for entry in first["dashboards"]] == names
    assert (first["more"], rest["more"]) == (True, False)
    [last] = rest["dashboards"]
    [stored] = [one for one in studio.dashboards.list() if one["id"] == last["id"]]
    assert last == {
        "id": stored["id"],
        "name": "See <address>",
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
