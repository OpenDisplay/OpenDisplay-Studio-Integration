"""
The tools with which an AI assistant proposes something to the user.

A proposal only waits in memory. It is validated as the editor does it, and it can name
only entities that the user shares with assistants. An error quotes nothing but what the
assistant wrote itself.
"""

from __future__ import annotations

from abc import abstractmethod
from functools import partial
from typing import TYPE_CHECKING, Any, Final, NamedTuple, override

import voluptuous as vol
from homeassistant.helpers import llm

from .assistant_access import Refusal, async_refusal
from .assistant_check import async_told_of_check, shortened
from .assistant_hiding import HIDDEN, is_shared, without_secret
from .assistant_proposals import KEPT_FOR, Draft, Proposals
from .assistant_tools import (
    PICTURE_KEYS,
    TOO_LARGE,
    RefusedError,
    StudioTool,
    within_limit,
)
from .assistant_yaml import YamlReadError, read_yaml
from .const import DOMAIN, SCHEMA_VERSION
from .dashboard_files import FILE_FORMAT, FILE_VERSION, DashboardFileError
from .dashboard_import import prepare_new
from .dashboards import MODES, PALETTES, validate_dashboard
from .devices import QUARTER_TURNS, list_display_devices
from .entity_places import EntityPlaces
from .items import every_item
from .template_entities import TemplateReader
from .validation import DashboardValidationError, fail
from .web_addresses import web_addresses
from .websocket_files import async_checked_file

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .dashboards import Dashboard
    from .display_change import Installation

    type Element = dict[str, Any]

LONGEST_NOTE: Final = 500
# How many entities a refusal names.
MOST_NAMED: Final = 10
STATUS: Final = (
    "Waits for the user in Studio. Nothing was saved. It is gone after "
    f"{KEPT_FOR.days} days or a restart of Home Assistant."
)
# As long as the id of a proposal.
NO_ID: Final = "0" * 36
FORGOTTEN: Final = Refusal(
    "proposals_forgotten",
    "Studio was turned off meanwhile and forgot all proposals. Propose it again.",
)
# By their codes, what the user or the assistant should look at.
WARNINGS: Final = {
    "entities_unclear": "Studio cannot tell which entities or devices these elements "
    "use. Use only what the user shares.",
    "web_address": "The user has to allow the web address of these elements.",
    "address_from_template": "A template makes the address that these elements load. "
    "This could send values from the home to that server. The user has to allow it.",
}


def _whole(value: Any) -> Any:
    """Refuse a part of a pixel, which `int` would leave out."""
    if isinstance(value, float) and not value.is_integer():
        raise vol.Invalid("not a whole number")
    return value


WHOLE_PIXELS: Final = vol.All(_whole, vol.Coerce(int))


class Checked(NamedTuple):
    """A validated dashboard that an assistant wrote, and what to look at in it."""

    content: Dashboard
    warnings: list[Element]


class ProposingTool(StudioTool):
    """A tool that keeps a proposal for the user, and changes nothing else."""

    annotations = llm.ToolAnnotations(
        read_only=False, destructive=False, idempotent=False, open_world=False
    )

    @override
    async def async_answer(
        self, hass: HomeAssistant, inputs: dict[str, Any], llm_context: llm.LLMContext
    ) -> dict[str, Any]:
        proposals: Proposals = hass.data[DOMAIN].proposals
        try:
            checked = await self.async_checked(hass, inputs)
            told = await async_told_of_check(hass, checked.content, checked.warnings)
            # The id counts for the limit before there is one.
            answer = {"proposal_id": NO_ID, "status": STATUS}
            answer = within_limit(shortened(answer, told, checked.warnings), TOO_LARGE)
            refusal = await async_refusal(hass, llm_context.context)
            if refusal is None and hass.data[DOMAIN].proposals is not proposals:
                refusal = FORGOTTEN
            if refusal is not None:
                raise RefusedError(refusal)
            draft = Draft(llm_context.platform, inputs["note"], checked.content)
            proposal = proposals.keep(draft, inputs.get("proposal_id"))
        except (DashboardFileError, DashboardValidationError, YamlReadError) as err:
            raise RefusedError(Refusal(err.code, without_secret(str(err)))) from None
        return {**answer, "proposal_id": proposal.proposal_id}

    @abstractmethod
    async def async_checked(
        self, hass: HomeAssistant, inputs: dict[str, Any]
    ) -> Checked:
        """Return the whole dashboard as it would be, or raise what is wrong."""


class ProposeDashboard(ProposingTool):
    """Proposes a new dashboard."""

    name = "propose_dashboard"
    title = "Propose a dashboard"
    description = (
        "Propose a new dashboard to the user, who reviews it in Studio. This saves and "
        "sends nothing. Give display_id, or width, height and palette. An error says "
        "what is wrong, and then there is no proposal. To correct one that waits, give "
        "its proposal_id with the whole dashboard. positions tells where each "
        "element is, in pixels. Studio uses no value of the home for it, but the "
        "stored values and examples. not_checked lists fields with a template or a "
        "binding, and pictures."
    )
    parameters = vol.Schema(
        {
            vol.Required("name", description="Required. Name of the dashboard."): str,
            vol.Required(
                "mode", description="Required. basic is a grid, advanced a free layout."
            ): vol.In(sorted(MODES)),
            vol.Required(
                "yaml",
                description="Required. The dashboard as YAML, as describe_elements "
                "tells it for the type format.",
            ): str,
            vol.Optional(
                "display_id", description="Optional. An id from list_displays."
            ): str,
            vol.Optional(
                "width", description="Optional. Without display_id, in pixels."
            ): WHOLE_PIXELS,
            vol.Optional(
                "height", description="Optional. Without display_id, in pixels."
            ): WHOLE_PIXELS,
            vol.Optional(
                "palette", description="Optional. Without display_id, the colors."
            ): vol.In(sorted(PALETTES)),
            vol.Optional(
                "note",
                default="",
                description="Optional. What the user should know, up to "
                f"{LONGEST_NOTE} characters.",
            ): vol.All(str, vol.Length(max=LONGEST_NOTE)),
            vol.Optional(
                "proposal_id", description="Optional. The proposal that this replaces."
            ): str,
        }
    )

    @override
    async def async_checked(
        self, hass: HomeAssistant, inputs: dict[str, Any]
    ) -> Checked:
        # It can take a fifth of a second.
        written = await hass.async_add_executor_job(read_yaml, inputs["yaml"])
        if not isinstance(written, dict):
            fail("The YAML has to be a dashboard")
        # Not in the text, where a comment can have it and an escape can stand for it.
        if HIDDEN in str({**inputs, "yaml": written}):
            fail(f"{HIDDEN} stands for something that you cannot see. Leave it out")
        display = written.get("display", {})
        if not isinstance(display, dict):
            fail("display must be an object")
        size = _size(hass, inputs, display.get("rotation"))
        design = {
            **_agreed(written, {"name": inputs["name"], "mode": inputs["mode"]}),
            "display": {"profileId": "custom", **_agreed(display, size)},
        }
        file = {"format": FILE_FORMAT, "version": FILE_VERSION, "dashboard": design}
        check = partial(_checked, hass, file, inputs.get("display_id"))
        return await async_checked_file(hass, file, check)


def _size(hass: HomeAssistant, inputs: Element, rotation: object) -> Element:
    """Return the size and palette of a dashboard that is turned by `rotation`."""
    if "display_id" not in inputs:
        # The validator names one that is missing.
        return {key: inputs[key] for key in PICTURE_KEYS if key in inputs}
    displays = {device["id"]: device for device in list_display_devices(hass)}
    if inputs["display_id"] not in displays:
        fail("No loaded display has this display_id. Give width, height and palette")
    size = {key: displays[inputs["display_id"]][key] for key in PICTURE_KEYS}
    if rotation in QUARTER_TURNS:
        size.update(width=size["height"], height=size["width"])
    _agreed(inputs, size)
    return size


def _agreed(written: Element, stated: Element) -> Element:
    """Return settings with what the tool was told, unless they say something else."""
    for key, value in stated.items():
        if written.get(key, value) != value:
            fail(f"{key} is not the same everywhere. Here it has to be {value}")
    return {**written, **stated}


def _checked(
    hass: HomeAssistant,
    file: Element,
    display_id: str | None,
    installation: Installation,
) -> Checked:
    """Check a new dashboard as the editor does, and what it uses of the home."""
    prepared = prepare_new(file, installation, open_mode=file["dashboard"]["mode"])
    if missing := prepared["report"]["missingWidgets"]:
        fail(f"There is no Inklet of the type {missing[0]}. Use list_elements")
    design = prepared["design"]
    content = validate_dashboard(
        {
            **design,
            "schemaVersion": SCHEMA_VERSION,
            "display": {**design["display"], "deviceId": display_id},
        },
        installation.widgets,
        installation.primitives,
    )
    entity_ids, unclear = _used(hass, content["items"], installation)
    unshared = [one for one in entity_ids if not is_shared(hass, one)]
    if unshared:
        # The same for both, so nothing tells what the home has.
        fail(
            "These entities do not exist or are not shared with assistants: "
            f"{', '.join(unshared[:MOST_NAMED])}. Use find_entities"
        )
    return Checked(content, _warnings(content["items"], unclear))


def _used(
    hass: HomeAssistant, items: list[Element], installation: Installation
) -> tuple[list[str], list[str]]:
    """Return the entities that elements name, and the ids of unclear elements."""
    places = EntityPlaces(installation.widgets, installation.primitives)
    # Not all domains of the home, because the answer would tell which it has.
    known = installation.entities.entity_ids
    reader = TemplateReader(
        {one.split(".")[0] for one in known if is_shared(hass, one)}
    )
    entity_ids: list[str] = []
    unclear = [
        item["id"]
        for item in every_item(items)
        if places.uses_other_things(item) or places.has_entities_from_template(item)
    ]

    def note_entity(entity_id: str, _config: Element, _item: Element) -> str:
        entity_ids.append(entity_id)
        return entity_id

    def note_template(template: str, item: Element) -> str:
        read = reader.read(template)
        entity_ids.extend(read.found)
        if read.unclear:
            unclear.append(item["id"])
        return template

    places.visit(items, note_entity, note_template)
    return list(dict.fromkeys(entity_ids)), unclear


def _warnings(items: list[Element], unclear: list[str]) -> list[Element]:
    """Return what somebody should look at, with the ids of the elements."""
    found: dict[str, dict[str, None]] = {code: {} for code in WARNINGS}
    found["entities_unclear"].update(dict.fromkeys(unclear))
    for item in every_item(items):
        for address in web_addresses([{**item, "children": []}]):
            code = "address_from_template" if address["template"] else "web_address"
            found[code][item["id"]] = None
    return [
        {"code": code, "elements": list(ids), "message": WARNINGS[code]}
        for code, ids in found.items()
        if ids
    ]
