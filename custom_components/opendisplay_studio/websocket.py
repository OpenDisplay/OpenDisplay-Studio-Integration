"""Home Assistant WebSocket API for the Studio panel."""

from __future__ import annotations

from functools import partial
from typing import Any, Final, cast

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError

from .basic_layout import LAYOUT_LIMITS
from .const import DOMAIN, INTEGRATION_VERSION, RENDER_HTTP_PATH, SCHEMA_VERSION
from .dashboard_files import DashboardFileError, export_file, export_group_file
from .dashboard_import import prepare_group, prepare_import, prepare_new
from .dashboards import (
    MODES,
    Dashboard,
    DashboardConflictError,
    DashboardStore,
    DashboardValidationError,
    validate_dashboard,
)
from .delivery import PictureTraits, RenderedDashboard, async_render_dashboard
from .devices import (
    is_damaged,
    list_display_devices,
    list_unavailable_displays,
    pixels_per_mm,
)
from .display_change import change_display
from .icons import ICON_CODEPOINTS, SORTED_ICON_NAMES
from .native_colors import color_library
from .outside_access import Access
from .palette import PALETTE_COLORS
from .primitives import DEFAULT_PRIMITIVES
from .render_warnings import CONTRAST_CODES
from .rendering import OdlRenderService
from .sdk.locale import dashboard_languages
from .send_checks import known_name, refusal
from .send_history import Cause
from .sending import log_refused
from .stored_file import SaveUnconfirmedError
from .touch_areas import fingertip, reach_of
from .upload_settings import async_offered_choices
from .versions import VersionNotFoundError, VersionNotKeptError, VersionsUnreadableError
from .websocket_assistants import async_register_assistant_commands
from .websocket_automatic import async_register_automatic_commands
from .websocket_basic import async_register_basic_commands
from .websocket_calibration import async_register_calibration_commands
from .websocket_delivery import (
    async_register_delivery_commands,
    async_send_for_person,
    describe_outcome,
    source_prompts,
)
from .websocket_displays import async_register_display_commands
from .websocket_expressions import async_register_expression_commands
from .websocket_failures import report_failed_drawing
from .websocket_files import FILE_CHOICES, async_checked_file, choices_from
from .websocket_fonts import async_describe_fonts, async_register_font_commands
from .websocket_health import async_register_health_commands
from .websocket_images import async_register_image_commands
from .websocket_orientation import async_register_orientation_commands
from .websocket_packages import async_register_package_commands
from .websocket_proposals import async_register_proposal_commands
from .websocket_rules import async_register_rule_commands
from .websocket_schedule_copies import async_register_schedule_copy_commands
from .websocket_sends import async_register_send_commands
from .websocket_starters import async_register_starter_commands
from .websocket_templates import async_register_template_commands
from .websocket_thumbnails import async_register_thumbnail_commands
from .websocket_widgets import async_register_widget_commands, widget_catalog
from .widget_conversions import async_checked
from .widgets import WidgetRegistry

ERROR_CODES: Final[dict[type[Exception], str]] = {
    KeyError: "not_found",
    DashboardConflictError: "dashboard_changed",
    SaveUnconfirmedError: "save_unconfirmed",
    VersionNotFoundError: "version_not_found",
    VersionNotKeptError: "version_not_kept",
    VersionsUnreadableError: "versions_unreadable",
}
# Why an earlier version of a dashboard cannot be had.
VERSION_ERRORS: Final = (
    KeyError,
    DashboardValidationError,
    VersionNotFoundError,
    VersionsUnreadableError,
)


def _store(hass: HomeAssistant) -> DashboardStore:
    return cast("DashboardStore", hass.data[DOMAIN].dashboards)


def _widgets(hass: HomeAssistant) -> WidgetRegistry:
    return cast("WidgetRegistry", hass.data[DOMAIN].widgets)


def _renderer(hass: HomeAssistant) -> OdlRenderService:
    return cast("OdlRenderService", hass.data[DOMAIN].renderer)


# The display a design is put on. Validation checks the rest of its settings.
DISPLAY: Final = vol.Schema(
    {
        vol.Required("width"): int,
        vol.Required("height"): int,
        vol.Required("palette"): vol.In(list(PALETTE_COLORS)),
    },
    extra=vol.ALLOW_EXTRA,
)
# Which color of the palette each color that it lacks becomes.
COLOR_MAP: Final = {str: str}

# The same with the colors, for what comes into the open dashboard.
CHOICES_FOR_OPEN: Final = {
    vol.Optional("colorMap", default=dict): COLOR_MAP,
    **FILE_CHOICES,
}


def _error(
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    err: Exception,
) -> None:
    code = ERROR_CODES.get(type(err), "invalid_dashboard")
    if isinstance(err, DashboardFileError | DashboardValidationError):
        code = err.code
    connection.send_error(msg["id"], code, str(err))


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/bootstrap",
        vol.Optional("language", default="en"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_bootstrap(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return authoritative dashboards, widgets, and primitive metadata."""
    connection.send_result(
        msg["id"],
        {
            "version": INTEGRATION_VERSION,
            "dashboardLanguages": await hass.async_add_executor_job(
                dashboard_languages
            ),
            **widget_catalog(hass, msg["language"]),
            "primitives": DEFAULT_PRIMITIVES.localized(msg["language"]),
            "fonts": await async_describe_fonts(hass),
            "layoutLimits": LAYOUT_LIMITS,
        },
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/create_dashboard",
        vol.Required("dashboard"): dict,
        # Store a basic dashboard as an advanced one that looks the same.
        vol.Optional("as_advanced", default=False): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_create_dashboard(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    try:
        dashboard = await _store(hass).async_create(
            msg["dashboard"], advanced=msg["as_advanced"]
        )
    except (DashboardValidationError, SaveUnconfirmedError) as err:
        _error(connection, msg, err)
        return
    connection.send_result(msg["id"], {"dashboard": dashboard})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/update_dashboard",
        vol.Required("dashboard_id"): str,
        vol.Required("dashboard"): dict,
        # The user replaces a version of somebody else, which must not get lost.
        vol.Optional("overwrite", default=False): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_update_dashboard(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    try:
        saved = await _store(hass).async_update(
            msg["dashboard_id"], msg["dashboard"], must_keep_version=msg["overwrite"]
        )
    except (
        KeyError,
        DashboardConflictError,
        DashboardValidationError,
        SaveUnconfirmedError,
        VersionNotKeptError,
    ) as err:
        _error(connection, msg, err)
        return
    connection.send_result(
        msg["id"],
        {"dashboard": saved.dashboard, "versionLost": saved.version_lost},
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/get_dashboard",
        vol.Required("dashboard_id"): str,
    }
)
@websocket_api.require_admin
def websocket_get_dashboard(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return the stored version of one dashboard, or why it cannot be used."""
    dashboard_id = msg["dashboard_id"]
    store = _store(hass)
    dashboard = store.get(dashboard_id)
    broken = store.broken_entry(dashboard_id)
    if dashboard is not None:
        connection.send_result(msg["id"], {"dashboard": dashboard})
    elif broken is not None:
        connection.send_result(msg["id"], {"brokenDashboard": broken})
    else:
        _error(connection, msg, KeyError(dashboard_id))


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/delete_dashboard",
        vol.Required("dashboard_id"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_delete_dashboard(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    try:
        await _store(hass).async_delete(msg["dashboard_id"])
    except (KeyError, SaveUnconfirmedError) as err:
        _error(connection, msg, err)
        return
    hass.data[DOMAIN].thumbnails.forget(msg["dashboard_id"])
    connection.send_result(msg["id"], {})


async def _async_valid_dashboard(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> Dashboard | None:
    """Return the dashboard of a message; None once the user was told what is wrong."""
    check = partial(validate_dashboard, msg["dashboard"])
    try:
        dashboard, _ = await async_checked(hass, msg["dashboard"], check)
    except DashboardValidationError as err:
        _error(connection, msg, err)
        return None
    return dashboard


async def _async_draw(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    dashboard: Dashboard,
    *,
    editor: bool = False,
) -> RenderedDashboard | None:
    """Draw a valid dashboard as designed; None once the user was told why it failed."""
    try:
        return await async_render_dashboard(
            hass,
            dashboard,
            for_device=False,
            with_margin=editor,
            examples=editor,
            access=Access.WITHOUT_WEB if msg.get("without_web") else Access.FULL,
            original_colors=msg.get("original_colors", False),
            checks_contrast=editor or msg.get("checks_contrast", False),
        )
    except Exception as err:  # noqa: BLE001
        report_failed_drawing(connection, msg, err)
    return None


def _picture_url(hass: HomeAssistant, png: bytes) -> str:
    """Offer a picture for a short time, and return where."""
    token = hass.data[DOMAIN].cache.put(png)
    return RENDER_HTTP_PATH.replace("{token}", token)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/list_versions",
        vol.Required("dashboard_id"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_list_versions(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return the earlier versions of a dashboard, newest first, without content."""
    store, dashboard_id = _store(hass), msg["dashboard_id"]
    try:
        versions = await store.async_versions(dashboard_id)
        has_assistant_changes = store.has_assistant_changes(dashboard_id)
    except (KeyError, VersionsUnreadableError) as err:
        _error(connection, msg, err)
        return
    result = {"versions": versions, "assistantChanges": has_assistant_changes}
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/preview_version",
        vol.Required("dashboard_id"): str,
        vol.Required("version"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_preview_version(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Draw an earlier version as designed, with the data of today."""
    try:
        dashboard = await _store(hass).async_version(
            msg["dashboard_id"], msg["version"]
        )
    except VERSION_ERRORS as err:
        _error(connection, msg, err)
        return
    rendered = await _async_draw(hass, connection, msg, dashboard)
    if rendered is not None:
        connection.send_result(
            msg["id"], {"imageUrl": _picture_url(hass, rendered.picture.png)}
        )


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/restore_version",
        vol.Required("dashboard_id"): str,
        vol.Required("version"): str,
        # The version that the user knows as the current one, as for any other save.
        vol.Required("updated_at"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_restore_version(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Save an earlier version of a dashboard as its newest one."""
    try:
        dashboard = await _store(hass).async_restore(
            msg["dashboard_id"], msg["version"], msg["updated_at"]
        )
    except (
        *VERSION_ERRORS,
        DashboardConflictError,
        SaveUnconfirmedError,
        VersionNotKeptError,
    ) as err:
        _error(connection, msg, err)
        return
    connection.send_result(msg["id"], {"dashboard": dashboard})


def _describe_traits(traits: PictureTraits) -> dict[str, Any]:
    """
    Return what the display changed about the picture.

    That is where the dashboard is in it, if a frame hides some of it, and whether it
    has the mark of a low battery.
    """
    fit = traits.fit
    told = {"fit": fit.as_dict(), "hidden": fit.hidden._asdict()} if fit else {}
    return {**told, "batteryMark": True} if traits.has_battery_mark else told


def _describe_touch_areas(
    hass: HomeAssistant, dashboard: Dashboard, rendered: RenderedDashboard
) -> list[dict[str, Any]]:
    """Return the touch areas, with how far each reaches for a finger on the display."""
    if not rendered.touch_areas:
        return []
    display = dashboard["display"]
    size = (display["width"], display["height"])
    device_id = display.get("deviceId")
    density = None if device_id is None else pixels_per_mm(hass, device_id)
    finger = fingertip(density, rendered.traits.fit, size)
    return [
        {
            "itemId": area.item_id,
            "name": area.name,
            "box": area.box.as_dict(),
            "reach": reach_of(area.box, size, finger).as_dict(),
        }
        for area in rendered.touch_areas
    ]


def _followed_battery(hass: HomeAssistant, dashboard: Dashboard) -> set[str]:
    """
    Return the battery whose changes make the editor draw again, if there is one.

    It is that of the display, unless its mark is turned off. Only the editor follows
    it. A display gets the mark with its next picture.
    """
    studio = hass.data[DOMAIN]
    device_id = dashboard["display"].get("deviceId")
    if device_id is not None and studio.display_settings.has_battery_mark(device_id):
        sensor = studio.display_batteries.sensor(device_id)
        return {sensor} if sensor else set()
    return set()


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/compose_preview",
        vol.Required("dashboard"): dict,
        # Also the picture before it gets the colors of the display.
        vol.Optional("original_colors"): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_compose_preview(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Compile and render the canvas, as designed, for the editor."""
    dashboard = await _async_valid_dashboard(hass, connection, msg)
    if dashboard is None:
        return
    rendered = await _async_draw(hass, connection, msg, dashboard, editor=True)
    if rendered is None:
        return
    compiled = rendered.compiled
    picture = rendered.picture
    original = rendered.original_png
    connection.send_result(
        msg["id"],
        {
            "imageUrl": _picture_url(hass, picture.png),
            **({"originalUrl": _picture_url(hass, original)} if original else {}),
            "margin": rendered.margin,
            **_describe_traits(rendered.traits),
            "yaml": compiled.yaml,
            "itemBounds": compiled.item_bounds,
            "exampleItems": list(compiled.example_messages),
            "itemPivots": rendered.item_pivots,
            "itemRotations": compiled.template_rotations,
            "touchAreas": _describe_touch_areas(hass, dashboard, rendered),
            "warnings": [warning.as_dict() for warning in compiled.warnings],
            "dependencies": compiled.dependencies.as_dependencies(
                _followed_battery(hass, dashboard)
            ),
            "timings": {
                "queue": picture.timings["queue"],
                "data": compiled.data_ms,
                "compile": compiled.compile_ms,
                "render": picture.timings["render"],
                "encode": picture.timings["encode"],
                "pipeline": rendered.pipeline_ms,
            },
        },
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/preview_sending",
        vol.Required("dashboard"): dict,
        # For a proposal, whose web addresses the user has not allowed yet.
        vol.Optional("without_web", default=False): bool,
        # Only when the user looks for what is hard to see, because it takes time.
        vol.Optional("checks_contrast", default=False): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_preview_sending(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Draw what a display would get now, upright and without example data."""
    dashboard = await _async_valid_dashboard(hass, connection, msg)
    if dashboard is None:
        return
    rendered = await _async_draw(hass, connection, msg, dashboard)
    if rendered is None:
        return
    connection.send_result(
        msg["id"],
        {
            "imageUrl": _picture_url(hass, rendered.picture.png),
            "sourcePrompts": source_prompts(rendered),
            "contrastWarnings": [
                warning.as_dict()
                for warning in rendered.compiled.warnings
                if warning.code in CONTRAST_CODES
            ],
        },
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/send_to_device",
        vol.Required("dashboard"): dict,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_send_to_device(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Render the dashboard as the device shows it and upload it to the device."""
    dashboard = await _async_valid_dashboard(hass, connection, msg)
    if dashboard is None:
        return
    device_id = dashboard["display"]["deviceId"]
    if device_id is None:
        connection.send_error(
            msg["id"], "no_device", "The dashboard is not made for a device"
        )
        return
    if is_damaged(hass, device_id):
        name = known_name(hass, device_id)
        error = refusal("display_unavailable", display=name)
        log_refused(hass, device_id, error, dashboard, Cause("person"))
        connection.send_error(msg["id"], "send_failed", str(error))
        return
    sent = await async_send_for_person(hass, connection, msg, dashboard, [device_id])
    if sent is None:
        return
    try:
        outcome = describe_outcome(sent, device_id)
    except HomeAssistantError as err:
        connection.send_error(msg["id"], "send_failed", str(err))
        return
    # A display that got a newer picture does not ask for the sources of this one.
    rendered = None if outcome["isReplaced"] else sent.rendered
    connection.send_result(
        msg["id"], {"sourcePrompts": source_prompts(rendered), **outcome}
    )


def _devices_with_margins(hass: HomeAssistant) -> list[dict[str, Any]]:
    settings = hass.data[DOMAIN].display_settings
    return [
        {**device, **settings.describe(device["id"])}
        for device in list_display_devices(hass)
    ]


@websocket_api.websocket_command(
    {vol.Required("type"): "opendisplay_studio/list_devices"}
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_list_devices(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return the devices a dashboard can be sized for, and how it can be sent."""
    connection.send_result(
        msg["id"],
        {
            "devices": _devices_with_margins(hass),
            "unavailable": list_unavailable_displays(hass),
            "uploadSettings": await async_offered_choices(hass),
            "hasColorLibrary": color_library() is not None,
        },
    )


@websocket_api.websocket_command(
    {vol.Required("type"): "opendisplay_studio/list_icons"}
)
@websocket_api.require_admin
def websocket_list_icons(
    _hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return every icon the renderer can draw and its character, for the picker."""
    connection.send_result(
        msg["id"], {"icons": SORTED_ICON_NAMES, "glyphs": ICON_CODEPOINTS}
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/export_dashboard",
        vol.Required("dashboard"): dict,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_export_dashboard(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return the file for the dashboard as the panel has it, saved or not."""
    dashboard = await _async_valid_dashboard(hass, connection, msg)
    if dashboard is None:
        return
    connection.send_result(msg["id"], {"file": export_file(dashboard)})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/export_broken_dashboard",
        vol.Required("dashboard_id"): str,
    }
)
@websocket_api.require_admin
def websocket_export_broken_dashboard(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return the record of a broken dashboard exactly as it is stored."""
    try:
        record = _store(hass).broken_record(msg["dashboard_id"])
    except KeyError as err:
        _error(connection, msg, err)
        return
    connection.send_result(msg["id"], {"record": record})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/prepare_import",
        vol.Required("file"): object,
        vol.Required("mode"): vol.In(sorted(MODES)),
        vol.Required("display"): DISPLAY,
        vol.Optional("choices", default=dict): CHOICES_FOR_OPEN,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_prepare_import(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Check a dashboard file against the open dashboard and bring its colors over."""
    check = partial(
        prepare_import,
        msg["file"],
        msg["mode"],
        msg["display"],
        choices_from(msg["choices"]),
    )
    try:
        result = await async_checked_file(hass, msg["file"], check)
    except (DashboardFileError, DashboardValidationError) as err:
        _error(connection, msg, err)
        return
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/export_group",
        vol.Required("group"): dict,
        vol.Required("display"): DISPLAY,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_export_group(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return the file for a group, with its place on the display of its dashboard."""
    alone = {
        "schemaVersion": SCHEMA_VERSION,
        "name": "Group",
        "display": msg["display"],
        "items": [msg["group"]],
    }
    check = partial(validate_dashboard, alone)
    try:
        file = export_group_file((await async_checked(hass, alone, check))[0])
    except DashboardValidationError as err:
        _error(connection, msg, err)
        return
    connection.send_result(msg["id"], {"file": file})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/prepare_group",
        vol.Required("file"): object,
        vol.Required("display"): DISPLAY,
        vol.Optional("choices", default=dict): CHOICES_FOR_OPEN,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_prepare_group(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return the group of a file, ready to be put in the open dashboard."""
    choices = choices_from(msg["choices"])
    check = partial(prepare_group, msg["file"], msg["display"], choices)
    try:
        result = await async_checked_file(hass, msg["file"], check)
    except (DashboardFileError, DashboardValidationError) as err:
        _error(connection, msg, err)
        return
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/change_display",
        vol.Required("dashboard"): dict,
        vol.Required("display"): DISPLAY,
        vol.Optional("colorMap", default=dict): COLOR_MAP,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_change_display(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """
    Return the elements of the open dashboard for another display.

    Only the result is validated: a layout that no longer fits the display it has may
    be the reason to choose a larger one.
    """
    dashboard = msg["dashboard"]
    check = partial(change_display, dashboard, msg["display"], msg["colorMap"])
    try:
        result = await async_checked_file(hass, dashboard, check)
    except DashboardValidationError as err:
        _error(connection, msg, err)
        return
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/read_dashboard_file",
        vol.Required("file"): object,
        # The editor of the open dashboard, when the file is its own edited YAML.
        vol.Optional("mode"): vol.In(sorted(MODES)),
        vol.Optional("choices", default=dict): FILE_CHOICES,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_read_dashboard_file(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return the whole design of a file, new or of the open one; nothing is saved."""
    check = partial(
        prepare_new,
        msg["file"],
        choices=choices_from(msg["choices"]),
        open_mode=msg.get("mode"),
    )
    try:
        result = await async_checked_file(hass, msg["file"], check)
    except (DashboardFileError, DashboardValidationError) as err:
        _error(connection, msg, err)
        return
    connection.send_result(msg["id"], result)


def async_register_commands(hass: HomeAssistant) -> None:
    async_register_font_commands(hass)
    async_register_assistant_commands(hass)
    async_register_automatic_commands(hass)
    async_register_basic_commands(hass)
    async_register_calibration_commands(hass)
    async_register_delivery_commands(hass)
    async_register_display_commands(hass)
    async_register_expression_commands(hass)
    async_register_health_commands(hass)
    async_register_image_commands(hass)
    async_register_starter_commands(hass)
    async_register_orientation_commands(hass)
    async_register_package_commands(hass)
    async_register_proposal_commands(hass)
    async_register_rule_commands(hass)
    async_register_schedule_copy_commands(hass)
    async_register_send_commands(hass)
    async_register_template_commands(hass)
    async_register_thumbnail_commands(hass)
    async_register_widget_commands(hass)
    websocket_api.async_register_command(hass, websocket_export_dashboard)
    websocket_api.async_register_command(hass, websocket_export_broken_dashboard)
    websocket_api.async_register_command(hass, websocket_prepare_import)
    websocket_api.async_register_command(hass, websocket_export_group)
    websocket_api.async_register_command(hass, websocket_prepare_group)
    websocket_api.async_register_command(hass, websocket_change_display)
    websocket_api.async_register_command(hass, websocket_read_dashboard_file)
    websocket_api.async_register_command(hass, websocket_list_icons)
    websocket_api.async_register_command(hass, websocket_list_devices)
    websocket_api.async_register_command(hass, websocket_preview_sending)
    websocket_api.async_register_command(hass, websocket_send_to_device)
    websocket_api.async_register_command(hass, websocket_bootstrap)
    websocket_api.async_register_command(hass, websocket_create_dashboard)
    websocket_api.async_register_command(hass, websocket_update_dashboard)
    websocket_api.async_register_command(hass, websocket_get_dashboard)
    websocket_api.async_register_command(hass, websocket_list_versions)
    websocket_api.async_register_command(hass, websocket_preview_version)
    websocket_api.async_register_command(hass, websocket_restore_version)
    websocket_api.async_register_command(hass, websocket_delete_dashboard)
    websocket_api.async_register_command(hass, websocket_compose_preview)
