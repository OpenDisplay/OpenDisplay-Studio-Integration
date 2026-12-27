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
from .assistant_changes import Changes, changed_design
from .assistant_check import async_told_of_check, shortened
from .assistant_hiding import HIDDEN, is_shared, without_secret
from .assistant_proposals import KEPT_FOR, Change, Draft, Proposals
from .assistant_tools import (
    PICTURE_KEYS,
    TOO_LARGE,
    RefusedError,
    StudioTool,
    saved_dashboard,
    within_limit,
)
from .assistant_yaml import YamlReadError, read_yaml
from .const import DOMAIN, SCHEMA_VERSION
from .dashboard_files import (
    DESIGN_KEYS,
    FILE_FORMAT,
    FILE_VERSION,
    DashboardFileError,
    export_file,
)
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
OUTDATED: Final = Refusal(
    "dashboard_changed",
    "The dashboard was saved since you read it, or this is not its version. Read it "
    "again.",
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


_OF_EACH_PROPOSAL: Final = {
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


class Checked(NamedTuple):
    """A validated dashboard that an assistant wrote, and what to look at in it."""

    content: Dashboard
    warnings: list[Element]
    # None for a new dashboard.
    change: Change | None = None


class _Uses(NamedTuple):
    """What elements use of the home and of the web."""

    entity_ids: list[str]
    # What to look at: the code of the warning, what it is about, and the element.
    notable: list[tuple[str, str, str]]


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
            content, warnings, change = checked
            affected = change.affected if change else None
            told = await async_told_of_check(hass, content, warnings, affected)
            # The id counts for the limit before there is one.
            answer = {"proposal_id": NO_ID, "status": STATUS}
            answer = within_limit(shortened(answer, told, warnings), TOO_LARGE)
            refusal = await async_refusal(hass, llm_context.context)
            if refusal is None and hass.data[DOMAIN].proposals is not proposals:
                refusal = FORGOTTEN
            if refusal is not None:
                raise RefusedError(refusal)
            if change is not None:
                # Nothing is awaited from here on, so it cannot change any more.
                _dashboard_of(hass, change.base["id"], change.base["updatedAt"])
            draft = Draft(llm_context.platform, inputs["note"], content, change)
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
            **_OF_EACH_PROPOSAL,
        }
    )

    @override
    async def async_checked(
        self, hass: HomeAssistant, inputs: dict[str, Any]
    ) -> Checked:
        written = await _async_written(hass, inputs, "yaml")
        if not isinstance(written, dict):
            fail("The YAML has to be a dashboard")
        display = written.get("display", {})
        if not isinstance(display, dict):
            fail("display must be an object")
        size = _size(hass, inputs, display.get("rotation"))
        design = {
            **_agreed(written, {"name": inputs["name"], "mode": inputs["mode"]}),
            "display": {"profileId": "custom", **_agreed(display, size)},
        }
        new = {
            "schemaVersion": SCHEMA_VERSION,
            "display": {"deviceId": inputs.get("display_id")},
            "items": [],
        }
        check = partial(_checked, hass, design, new)
        return await async_checked_file(hass, design, check)


class ProposeChanges(ProposingTool):
    """Proposes changes to a saved dashboard."""

    name = "propose_changes"
    title = "Propose changes to a dashboard"
    description = (
        "Propose changes to a saved dashboard to the user, who reviews them in Studio. "
        "This saves and sends nothing. changes is a YAML list of operations, which are "
        "applied in this order, all or none. "
        "{set: id, field: value} changes only these fields of an element, also inside "
        "an object such as primitive, but replaces a list as a whole. Beside it, "
        "clear: [expressions.value] removes fields. "
        "{add: element} adds one with an id that is free. "
        "{remove: id} removes one, a container only when it is empty. "
        "{dashboard: {name: value}} also takes background, language, timeFormat and "
        "layout. Beside set and add, into names a container, or null for the display, "
        "and after the element below it, or null for the back. Without after it goes "
        "to the front. x and y count from the container. In a basic dashboard, into is "
        "a region and there is no after. An error in an operation has its number, "
        "from 1. An error in the result has the id of the element or the field of the "
        "dashboard. Then there is no proposal. To correct one that waits, give its "
        "proposal_id with all operations. warnings, positions and not_checked are only "
        "about elements that were added, set or moved, and what is in them."
    )
    parameters = vol.Schema(
        {
            vol.Required(
                "dashboard_id", description="Required. An id from list_dashboards."
            ): str,
            vol.Required(
                "version", description="Required. The version from read_dashboard."
            ): str,
            vol.Required("changes", description="Required. The operations."): str,
            **_OF_EACH_PROPOSAL,
        }
    )

    @override
    async def async_checked(
        self, hass: HomeAssistant, inputs: dict[str, Any]
    ) -> Checked:
        operations = await _async_written(hass, inputs, "changes")
        base = _dashboard_of(hass, inputs["dashboard_id"], inputs["version"])
        types = hass.data[DOMAIN].widgets.widget_types
        changes = changed_design(export_file(base)["dashboard"], operations, types)
        check = partial(_checked_changes, hass, changes, base)
        checked = await async_checked_file(hass, changes.design, check)
        return checked._replace(change=Change(base, operations, changes.affected))


def _dashboard_of(hass: HomeAssistant, dashboard_id: str, version: str) -> Dashboard:
    """Return a saved dashboard, or refuse if this is not its version any more."""
    dashboard = saved_dashboard(hass, dashboard_id)
    if dashboard["updatedAt"] != version:
        raise RefusedError(OUTDATED)
    return dashboard


async def _async_written(hass: HomeAssistant, inputs: Element, key: str) -> Any:
    """Return what an assistant wrote as YAML, without a sign for what is hidden."""
    # It can take a fifth of a second.
    written = await hass.async_add_executor_job(read_yaml, inputs[key])
    # Not in the text, where a comment can have it and an escape can stand for it.
    if HIDDEN in str({**inputs, key: written}):
        fail(f"{HIDDEN} stands for something that you cannot see. Leave it out")
    return written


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


def _checked_changes(
    hass: HomeAssistant, changes: Changes, base: Dashboard, installation: Installation
) -> Checked:
    """Check a changed dashboard. An error calls each element by its id."""
    try:
        return _checked(hass, changes.design, base, installation)
    except DashboardValidationError:
        _checked(hass, changes.named_for_errors(), base, installation)
        # Without the names nothing is wrong. An error about one does not quote it.
        raise


def _checked(
    hass: HomeAssistant, design: Element, base: Dashboard, installation: Installation
) -> Checked:
    """Check a design as the editor does, and what it uses that its base does not."""
    file = {"format": FILE_FORMAT, "version": FILE_VERSION, "dashboard": design}
    prepared = prepare_new(file, installation, open_mode=design["mode"])
    had = {
        one["widget"]["type"] for one in every_item(base["items"]) if "widget" in one
    }
    missing = [one for one in prepared["report"]["missingWidgets"] if one not in had]
    if missing:
        fail(f"There is no Inklet of the type {missing[0]}. Use list_elements")
    design = prepared["design"]
    display = {**design["display"], "deviceId": base["display"]["deviceId"]}
    # The status, the id and the dates.
    others = {key: value for key, value in base.items() if key not in DESIGN_KEYS}
    content = validate_dashboard(
        {**others, **design, "display": display},
        installation.widgets,
        installation.primitives,
    )
    before = _used(hass, base["items"], installation)
    used = _used(hass, content["items"], installation)
    new = [one for one in used.entity_ids if one not in before.entity_ids]
    unshared = [one for one in new if not is_shared(hass, one)]
    if unshared:
        # The same for both, so nothing tells what the home has.
        fail(
            "These entities do not exist or are not shared with assistants: "
            f"{', '.join(unshared[:MOST_NAMED])}. Use find_entities"
        )
    return Checked(content, _warnings(used, before))


def _used(
    hass: HomeAssistant, items: list[Element], installation: Installation
) -> _Uses:
    """Return the entities that elements name, and what somebody should look at."""
    places = EntityPlaces(installation.widgets, installation.primitives)
    # Not all domains of the home, because the answer would tell which it has.
    known = installation.entities.entity_ids
    reader = TemplateReader(
        {one.split(".")[0] for one in known if is_shared(hass, one)}
    )
    uses = _Uses([], [])

    def note_entity(entity_id: str, _config: Element, _item: Element) -> str:
        uses.entity_ids.append(entity_id)
        return entity_id

    def note_template(template: str, item: Element) -> str:
        read = reader.read(template)
        uses.entity_ids.extend(read.found)
        if read.unclear:
            uses.notable.append(("entities_unclear", template, item["id"]))
        return template

    for item in every_item(items):
        if (
            places.uses_other_things(item)
            or places.has_entities_from_template(item)
            or _is_missing(item, installation)
            or ("widget" in item and any(places.settings_for_sources(item["widget"])))
        ):
            settings = str((item.get("widget"), item.get("expressions")))
            uses.notable.append(("entities_unclear", settings, item["id"]))
        for address in web_addresses([{**item, "children": []}]):
            code = "address_from_template" if address["template"] else "web_address"
            # The same text can be shown in one place and loaded in another.
            uses.notable.extend(
                (code, f"{address['id']} {use}", item["id"]) for use in address["uses"]
            )
    places.visit(items, note_entity, note_template)
    return _Uses(list(dict.fromkeys(uses.entity_ids)), uses.notable)


def _is_missing(item: Element, installation: Installation) -> bool:
    """Return whether nobody knows what the settings of an Inklet mean."""
    types = installation.widgets.widget_types
    return "widget" in item and item["widget"]["type"] not in types


def _warnings(used: _Uses, before: _Uses) -> list[Element]:
    """Return what is new to look at, with the ids of the elements."""
    known = {(code, what) for code, what, _ in before.notable}
    found: dict[str, dict[str, None]] = {code: {} for code in WARNINGS}
    for code, what, item_id in used.notable:
        if (code, what) not in known:
            found[code][item_id] = None
    return [
        {"code": code, "elements": list(ids), "message": WARNINGS[code]}
        for code, ids in found.items()
        if ids
    ]
