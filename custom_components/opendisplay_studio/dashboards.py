"""Persistent freeform dashboard model for OpenDisplay Studio."""

from __future__ import annotations

import asyncio
import re
from collections.abc import Callable
from copy import deepcopy
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Final, NamedTuple
from uuid import uuid4

from homeassistant.core import CALLBACK_TYPE, HomeAssistant
from homeassistant.helpers.storage import Store

from .basic_layout import apply_layout, as_advanced, in_regions, validate_layout
from .column_grid import COLUMN_GRID, checked_column_grid
from .const import (
    LOGGER,
    NATIVE_COLORS,
    OPTIONAL_DISPLAY_CHOICES,
    SCHEMA_VERSION,
    STORAGE_KEY,
    STORAGE_VERSION,
)
from .dashboard_names import DashboardSummary
from .dashboard_usage import holds
from .devices import sent_picture_size
from .display_fill import fill_display
from .items import TOUCH, element_label, every_item, validate_items
from .listeners import Listeners
from .palette import PALETTE_COLORS
from .primitives import DEFAULT_PRIMITIVES, PrimitiveRegistry
from .stored_file import async_save_confirmed
from .validation import (
    DashboardValidationError,
    ModeIsFixedError,
    boolean,
    check_nesting,
    color,
    device_id,
    fail,
    integer,
    rotation,
    string,
)
from .versions import (
    StoredVersions,
    VersionNotFoundError,
    VersionNotKeptError,
    VersionStore,
)
from .widget_conversions import async_catalog_for
from .widgets import WidgetRegistry

type Dashboard = dict[str, Any]
# What the gallery shows of a dashboard that cannot be used: id, name, date and error.
type BrokenDashboard = dict[str, str]
# What the list of versions shows of one: updatedAt, name, status, error and the mark.
type DashboardVersion = dict[str, str | bool]
type DashboardVersions = list[DashboardVersion]

MAX_DASHBOARDS = 100
MAX_NAME_LENGTH = 100
# Of a display.
SIDE_LIMITS = (64, 4096)
MAX_PADDING = 1024
LANGUAGE_PATTERN = re.compile(r"^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$")
PALETTES = frozenset(PALETTE_COLORS)
# Advanced: a free canvas. Basic: a grid of regions with a widget in each.
TIME_FORMATS = ("12", "24")
MODES = frozenset({"advanced", "basic"})
# The mark of a version that was saved with changes of an AI assistant.
ASSISTANT_CHANGES: Final = "assistantChanges"


class DashboardConflictError(Exception):
    """Somebody saved the dashboard after the version that this save is based on."""


def _text(record: object, key: str) -> str:
    """Return a text of a record, or "" when it has none under `key`."""
    value = record.get(key) if isinstance(record, dict) else None
    return value if isinstance(value, str) else ""


def _content(dashboard: Dashboard) -> Dashboard:
    """Return what the user makes of a dashboard, without what a save adds to it."""
    added = ("id", "createdAt", "updatedAt", ASSISTANT_CHANGES)
    return {key: value for key, value in dashboard.items() if key not in added}


def _mark(record: object) -> Dashboard:
    """Return the mark of a record, or nothing when it has none."""
    is_marked = isinstance(record, dict) and record.get(ASSISTANT_CHANGES) is True
    return {ASSISTANT_CHANGES: True} if is_marked else {}


def _without_mark(dashboard: Dashboard) -> Dashboard:
    """Return a dashboard to use. The mark is about one save and not about the next."""
    return {key: dashboard[key] for key in dashboard if key != ASSISTANT_CHANGES}


def _next_version(previous: str) -> str:
    """
    Return the `updatedAt` of a save that replaces the version `previous`.

    It is the time of the save, but always later than `previous`: the clock can stand
    still between two saves or go back, and two versions must never look the same.
    """
    now = datetime.now(UTC)
    try:
        earliest = datetime.fromisoformat(previous)
        if earliest.tzinfo is None:
            earliest = earliest.replace(tzinfo=UTC)
        earliest = earliest.astimezone(UTC) + timedelta(microseconds=1)
    except OverflowError, ValueError:
        # Not a time that Studio wrote, so this one differs from it anyway.
        return now.isoformat()
    return max(now, earliest).isoformat()


def checked_area(display: dict[str, Any]) -> dict[str, int]:
    """Return the size and the padding of a display that a dashboard may have."""
    width = integer(display.get("width"), "display.width", *SIDE_LIMITS)
    height = integer(display.get("height"), "display.height", *SIDE_LIMITS)
    padding = integer(display.get("padding", 0), "display.padding", 0, MAX_PADDING)
    if padding * 2 >= min(width, height):
        raise DashboardValidationError("display.padding leaves no working area")
    return {"width": width, "height": height, "padding": padding}


def checked_language(value: object) -> str:
    """Return a language code that a dashboard may have."""
    if not isinstance(value, str) or LANGUAGE_PATTERN.fullmatch(value) is None:
        raise DashboardValidationError("language is invalid")
    return value


def _optional_settings(display: dict[str, Any]) -> dict[str, Any]:
    """Return the optional settings that a display has; one it lacks is not added."""
    chosen: dict[str, Any] = {}
    if COLUMN_GRID in display:
        chosen[COLUMN_GRID] = checked_column_grid(display[COLUMN_GRID])
    if NATIVE_COLORS in display:
        chosen[NATIVE_COLORS] = boolean(
            display[NATIVE_COLORS], f"display.{NATIVE_COLORS}"
        )
    for key, choices in OPTIONAL_DISPLAY_CHOICES.items():
        if key not in display:
            continue
        if display[key] not in choices:
            raise DashboardValidationError(
                f"display.{key} must be one of {', '.join(choices)}"
            )
        chosen[key] = display[key]
    return chosen


def validate_dashboard(
    value: object,
    registry: WidgetRegistry,
    primitives: PrimitiveRegistry = DEFAULT_PRIMITIVES,
) -> Dashboard:
    """Normalize one complete freeform dashboard."""
    if not isinstance(value, dict):
        raise DashboardValidationError("dashboard must be an object")
    check_nesting(value)
    if value.get("schemaVersion") != SCHEMA_VERSION:
        raise DashboardValidationError(f"schemaVersion must be {SCHEMA_VERSION}")
    display = value.get("display")
    if not isinstance(display, dict):
        raise DashboardValidationError("display must be an object")
    area = checked_area(display)
    palette = display.get("palette")
    if not isinstance(palette, str) or palette not in PALETTES:
        raise DashboardValidationError("display.palette is invalid")
    snap_size = integer(display.get("snapSize", 5), "display.snapSize", 1, 256)
    media_as_designed = boolean(
        display.get("mediaAsDesigned", False), "display.mediaAsDesigned"
    )
    raw_items = value.get("items", [])
    if value.get("mode") == "basic":
        layout = validate_layout(value.get("layout"))
        raw_items = in_regions(raw_items, layout, area)
    else:
        raw_items = fill_display(raw_items, area)
    items = validate_items(
        raw_items, registry, primitives, area["width"], area["height"]
    )
    language = checked_language(value.get("language", "en"))
    status = value.get("status", "draft")
    if status not in ("draft", "ready"):
        raise DashboardValidationError("status must be draft or ready")
    # A dashboard stored before the modes existed is an advanced one.
    mode = value.get("mode", "advanced")
    if not isinstance(mode, str) or mode not in MODES:
        raise DashboardValidationError("mode must be advanced or basic")
    normalized: Dashboard = {
        "schemaVersion": SCHEMA_VERSION,
        "name": string(value.get("name"), "name", MAX_NAME_LENGTH),
        "status": status,
        "mode": mode,
        "language": language,
        "display": {
            "profileId": display.get("profileId")
            if isinstance(display.get("profileId"), str)
            else None,
            **area,
            "palette": palette,
            "background": color(
                display.get("background", "white"), "display.background"
            ),
            "snapSize": snap_size,
            "rotation": rotation(display.get("rotation", 0), "display.rotation"),
            "deviceId": device_id(display.get("deviceId")),
            "mediaAsDesigned": media_as_designed,
            **_optional_settings(display),
        },
        "items": items,
    }
    if "timeFormat" in value:
        if value["timeFormat"] not in TIME_FORMATS:
            raise DashboardValidationError('timeFormat must be "12" or "24"')
        normalized["timeFormat"] = value["timeFormat"]
    _apply_mode(normalized, value)
    for key in ("id", "createdAt", "updatedAt"):
        if key in value:
            normalized[key] = value[key]
    return {**normalized, **_mark(value)}


def _apply_mode(normalized: Dashboard, value: dict[str, Any]) -> None:
    """Check what only a basic dashboard has, and put its widgets in their regions."""
    labels = [
        element_label(raw, f"items[{index}]")
        for index, raw in enumerate(value.get("items", []))
    ]
    if normalized["mode"] == "advanced":
        if "layout" in value:
            raise DashboardValidationError("layout belongs to a basic dashboard")
        for item, label in zip(normalized["items"], labels, strict=True):
            if "region" in item:
                fail(f"{label}.region belongs to a basic dashboard")
        return
    normalized["layout"] = validate_layout(value.get("layout"))
    apply_layout(
        normalized["items"], labels, normalized["layout"], normalized["display"]
    )


def _touch_names(dashboard: Dashboard) -> frozenset[str]:
    items = every_item(dashboard["items"])
    return frozenset(item[TOUCH]["name"] for item in items if TOUCH in item)


@dataclass(slots=True)
class _Record:
    """
    One dashboard as the storage holds it, and what came of checking it.

    `stored` is written back exactly as it was read. Only saving the dashboard itself
    replaces it, so neither an update nor saving another dashboard can change it.
    """

    stored: Any
    dashboard: Dashboard | None = None
    error: str = ""
    # Found once for each `dashboard`, because it has to be searched for them.
    touch_names: frozenset[str] = frozenset()

    def text(self, key: str) -> str:
        """Return a text of the stored record, or "" when it has none under `key`."""
        return _text(self.stored, key)

    def mode(self) -> str | None:
        """Return the mode, of a broken dashboard too; None when nothing tells it."""
        if not isinstance(self.stored, dict):
            return None
        mode = self.stored.get("mode", "advanced")
        return mode if isinstance(mode, str) and mode in MODES else None

    def summary(self, record_id: str) -> DashboardSummary:
        """Return what a list needs to know, without a copy of the dashboard."""
        name, created_at = self.text("name").strip(), self.text("createdAt")
        if self.dashboard is None:
            return DashboardSummary(record_id, name, created_at, "broken")
        return DashboardSummary(
            record_id,
            name,
            created_at,
            self.dashboard["status"],
            self.dashboard["display"]["deviceId"],
            sent_picture_size(self.dashboard),
            self.touch_names,
        )

    def check(self, record_id: str, registry: WidgetRegistry) -> None:
        """
        Validate the stored record; one that fails is broken until it passes again.

        A missing dependency (`ImportError`) is a failure of Studio and not of the
        dashboard, so it is raised instead of recorded.
        """
        self.dashboard = None
        try:
            dashboard = validate_dashboard(self.stored, registry)
        except DashboardValidationError as err:
            self.error = str(err)
        except (AttributeError, KeyError, TypeError, ValueError) as err:
            self.error = f"the stored dashboard is damaged ({err})"
        else:
            if dashboard.get("id") != record_id:
                self.error = "id is missing or belongs to another dashboard"
                return
            self.dashboard = _without_mark(dashboard)
            self.touch_names = _touch_names(dashboard)
            self.error = ""


class SavedDashboard(NamedTuple):
    """A dashboard as it was stored, and what became of the version it replaced."""

    dashboard: Dashboard
    # True when there was one to keep, but it could not be stored.
    version_lost: bool


class DashboardStore:
    """Serialize dashboard mutations and persist them through HA Store."""

    def __init__(self, hass: HomeAssistant, registry: WidgetRegistry) -> None:
        self._hass = hass
        self._store: Store[dict[str, Any]] = Store(
            hass, STORAGE_VERSION, STORAGE_KEY, atomic_writes=True
        )
        self.widgets = registry
        self._versions = VersionStore(hass)
        # What the storage holds; whatever is there besides the dashboards is kept.
        self._data: dict[str, Any] = {}
        self._records: dict[str, _Record] = {}
        # Held until a save is on the disk. Also what replaces the catalog needs it.
        self.lock = asyncio.Lock()
        self._listeners = Listeners[()]("Could not tell of changed dashboards")

    def notify_on_change(self, on_change: Callable[[], None]) -> CALLBACK_TYPE:
        """
        Call `on_change` after each save and each check of the dashboards.

        Returns what stops this.
        """
        return self._listeners.add(on_change)

    async def async_load(self) -> None:
        """Load every stored dashboard; one that fails validation is kept as broken."""
        self._data = await self._store.async_load() or {}
        stored = self._data.get("dashboards", [])
        for value in stored if isinstance(stored, list) else [stored]:
            record = _Record(value)
            record_id = record.text("id")
            if not record_id or record_id in self._records:
                # Nothing else can name this record. A new id at each start keeps a
                # panel left open from naming another record by accident.
                record_id = str(uuid4())
            self._records[record_id] = record
        async with async_catalog_for(self._hass, self, self.stored()) as registry:
            self.revalidate(registry)

    def _reclaim_ids(self) -> None:
        """Name a record by its stored id again once no other record has that id."""
        taken = set(self._records)
        records: dict[str, _Record] = {}
        for record_id, record in self._records.items():
            stored_id = record.text("id")
            if stored_id and stored_id not in taken:
                taken.add(stored_id)
                records[stored_id] = record
            else:
                records[record_id] = record
        self._records = records

    def revalidate(self, registry: WidgetRegistry) -> None:
        """Check every stored record against `registry`, which is used from now on."""
        self.widgets = registry
        self._reclaim_ids()
        for record_id, record in self._records.items():
            record.check(record_id, registry)
            if record.dashboard is None:
                LOGGER.warning(
                    "Dashboard %s cannot be used and is kept unchanged: %s",
                    record_id,
                    record.error,
                )
        self._listeners.tell()

    def stored(self) -> tuple[Any, ...]:
        """Return every record as the storage holds it, to be read only."""
        return tuple(record.stored for record in self._records.values())

    def unusable_with(self, registry: WidgetRegistry) -> list[dict[str, str]]:
        """
        Return the id and name of what can be used now, but not with `registry`.

        Every record is converted as `revalidate` would do it, and nothing changes.
        This can run beside the event loop, because a record is replaced and not edited.
        """
        unusable: list[dict[str, str]] = []
        for record_id, record in tuple(self._records.items()):
            # Not a copy: a check leaves the record alone, and copying one that is
            # nested too deeply would fail before the check could refuse it.
            checked = _Record(record.stored)
            checked.check(record_id, registry)
            if record.dashboard is not None and checked.dashboard is None:
                unusable.append({"id": record_id, "name": record.text("name").strip()})
        return sorted(unusable, key=lambda entry: entry["name"].casefold())

    def broken(self) -> list[BrokenDashboard]:
        """Return what identifies each dashboard that cannot be used, and why."""
        entries = map(self.broken_entry, self._records)
        return [entry for entry in entries if entry is not None]

    def broken_entry(self, dashboard_id: str) -> BrokenDashboard | None:
        """Return the same for one dashboard; None for a usable or unknown one."""
        record = self._records.get(dashboard_id)
        if record is None or record.dashboard is not None:
            return None
        return {
            "id": dashboard_id,
            "name": record.text("name").strip(),
            "updatedAt": record.text("updatedAt"),
            "error": record.error,
        }

    def broken_with(self, is_it: Callable[[object], bool]) -> list[dict[str, str]]:
        """
        Return the id and name of every broken dashboard with such a value in it.

        It may recover and need again what it used. Its record can have any shape, so
        every value anywhere in it is asked about.
        """
        return [
            {"id": entry["id"], "name": entry["name"] or entry["id"]}
            for entry in self.broken()
            if holds(self._records[entry["id"]].stored, is_it)
        ]

    def broken_record(self, dashboard_id: str) -> Any:
        """Return the original record of a broken dashboard, or raise `KeyError`."""
        record = self._records[dashboard_id]
        if record.dashboard is not None:
            raise KeyError(dashboard_id)
        return deepcopy(record.stored)

    def is_broken(self, dashboard_id: str) -> bool:
        """Return whether a dashboard is stored but cannot be used."""
        record = self._records.get(dashboard_id)
        return record is not None and record.dashboard is None

    def has(self, dashboard_id: str) -> bool:
        """Return whether a dashboard is stored, even if it cannot be used."""
        return dashboard_id in self._records

    def summaries(self) -> tuple[DashboardSummary, ...]:
        """Return what a list needs to know about every stored dashboard."""
        records = self._records.items()
        return tuple(record.summary(record_id) for record_id, record in records)

    def list(self, *, ready_only: bool = False) -> list[Dashboard]:
        """Return the dashboards that can be used, by name."""
        dashboards = [
            record.dashboard
            for record in self._records.values()
            if record.dashboard is not None
            and (not ready_only or record.dashboard["status"] == "ready")
        ]
        return deepcopy(
            sorted(dashboards, key=lambda dashboard: dashboard["name"].casefold())
        )

    def get(self, dashboard_id: str) -> Dashboard | None:
        """Return a dashboard that can be used; None for a broken or unknown one."""
        record = self._records.get(dashboard_id)
        return deepcopy(record.dashboard) if record is not None else None

    async def async_create(self, value: object, *, advanced: bool = False) -> Dashboard:
        """
        Store a new dashboard.

        With `advanced`, a basic one becomes an advanced one with the same picture: the
        widgets stay in the frames that their regions gave them.
        """
        async with async_catalog_for(self._hass, self, value, self.lock) as registry:
            if len(self._records) >= MAX_DASHBOARDS:
                raise DashboardValidationError("dashboard limit reached")
            dashboard = validate_dashboard(value, registry)
            if advanced and dashboard["mode"] == "basic":
                dashboard = validate_dashboard(as_advanced(dashboard), registry)
            now = datetime.now(UTC).isoformat()
            dashboard.update({"id": str(uuid4()), "createdAt": now, "updatedAt": now})
            return await self._async_put(dashboard)

    async def async_update(
        self, dashboard_id: str, value: object, *, must_keep_version: bool = False
    ) -> SavedDashboard:
        """
        Replace a dashboard, a broken one too, once the new content is valid.

        The `updatedAt` of `value` names the version it was made from. Any other than
        the stored one raises `DashboardConflictError`, and so does a missing one,
        unless the stored record has none either. The mode never changes.

        The stored version that is replaced is kept as it was, unless the new one has
        the same content. A widget converted to its installed version is a change.
        It is kept before the new one is stored: if Home Assistant stops in between,
        both hold the same version, and none is lost.

        When it cannot be kept, the save goes on and the answer says so. With
        `must_keep_version` nothing is saved and `VersionNotKeptError` is raised.
        """
        async with async_catalog_for(self._hass, self, value, self.lock) as registry:
            current = self._records[dashboard_id]
            version = current.text("updatedAt")
            if _text(value, "updatedAt") != version:
                raise DashboardConflictError(
                    "the dashboard was saved since this version was opened"
                )
            dashboard = validate_dashboard(value, registry)
            if current.mode() not in (None, dashboard["mode"]):
                raise ModeIsFixedError(
                    f"the dashboard is {current.mode()} and stays so; create a new one "
                    f"to use the {dashboard['mode']} editor"
                )
            updated_at = _next_version(version)
            dashboard.update(
                {
                    "id": dashboard_id,
                    "createdAt": current.text("createdAt") or updated_at,
                    "updatedAt": updated_at,
                }
            )
            # A widget may have converted the checked copy already, so only the stored
            # record tells whether this save replaces something that is not kept yet.
            has_changed = current.dashboard is None or (
                _content(current.stored) != _content(dashboard)
            )
            staged: StoredVersions = []
            if has_changed:
                staged = await self._versions.async_keep(dashboard_id, current.stored)
                if not staged and must_keep_version:
                    raise VersionNotKeptError(
                        "the version that would be replaced cannot be stored"
                    )
            else:
                # The mark is about what was changed, so it stays as it is too.
                dashboard = {**_without_mark(dashboard), **_mark(current.stored)}
                if not await self._versions.async_clear_staged(dashboard_id, version):
                    # Preserve the timestamp that keeps a possible staged copy hidden.
                    dashboard["updatedAt"] = version
            saved = await self._async_put(dashboard)
            if staged:
                await self._versions.async_prune(dashboard_id, staged)
            return SavedDashboard(saved, version_lost=has_changed and not staged)

    async def async_delete(self, dashboard_id: str) -> None:
        """Remove earlier versions only after the dashboard is gone."""
        async with self.lock:
            records = self._records.copy()
            del records[dashboard_id]
            await self._async_save(records)
            await self._versions.async_remove(dashboard_id)

    async def _async_earlier(self, dashboard_id: str) -> StoredVersions:
        """Return the stored earlier versions of a dashboard, newest first."""
        current = self._records[dashboard_id].text("updatedAt")
        # A staged copy of the current dashboard must not displace an earlier one.
        earlier = [
            version
            for version in await self._versions.async_load(dashboard_id)
            if _text(version, "updatedAt") != current
        ]
        return await self._versions.async_limit(earlier)

    async def _async_checked(
        self, dashboard_id: str, versions: StoredVersions
    ) -> tuple[_Record, ...]:
        records = tuple(
            _Record({**version, "id": dashboard_id}) for version in versions
        )
        async with async_catalog_for(self._hass, self, versions) as registry:
            for record in records:
                record.check(dashboard_id, registry)
        return records

    async def async_versions(self, dashboard_id: str) -> DashboardVersions:
        """
        Return what identifies each earlier version, newest first.

        `error` says why a version cannot be used any more; it is empty for the others.
        """
        earlier = await self._async_earlier(dashboard_id)
        records = await self._async_checked(dashboard_id, earlier)
        return [
            {
                "updatedAt": record.text("updatedAt"),
                "name": record.text("name").strip(),
                "status": record.text("status"),
                "error": record.error,
                ASSISTANT_CHANGES: bool(_mark(record.stored)),
            }
            for record in records
        ]

    def has_assistant_changes(self, dashboard_id: str) -> bool:
        """Return whether a dashboard was last saved with changes of an assistant."""
        return bool(_mark(self._records[dashboard_id].stored))

    async def async_version(self, dashboard_id: str, version: str) -> Dashboard:
        """Return the earlier version saved at `version` with its mark, if usable."""
        for stored in await self._async_earlier(dashboard_id):
            if _text(stored, "updatedAt") == version:
                [record] = await self._async_checked(dashboard_id, [stored])
                if record.dashboard is None:
                    raise DashboardValidationError(record.error)
                return {**record.dashboard, **_mark(stored)}
        raise VersionNotFoundError("the dashboard has no such version any more")

    async def async_restore(
        self, dashboard_id: str, version: str, updated_at: str
    ) -> Dashboard:
        """
        Save an earlier version again, in place of the version `updated_at`.

        It is a save like any other, but only when the version it replaces is kept.
        """
        dashboard = await self.async_version(dashboard_id, version)
        saved = await self.async_update(
            dashboard_id,
            {**dashboard, "updatedAt": updated_at},
            must_keep_version=True,
        )
        return saved.dashboard

    async def _async_put(self, dashboard: Dashboard) -> Dashboard:
        """Store what the user saved, which becomes the record that is kept."""
        usable = _without_mark(dashboard)
        records = {
            **self._records,
            dashboard["id"]: _Record(
                dashboard, usable, touch_names=_touch_names(dashboard)
            ),
        }
        await self._async_save(records)
        return deepcopy(usable)

    async def _async_save(self, records: dict[str, _Record]) -> None:
        """Publish changes only after reading them back under the same write lock."""
        data = {
            **self._data,
            "dashboards": [record.stored for record in records.values()],
        }
        await async_save_confirmed(self._hass, self._store, data, "dashboards")
        self._records = records
        self._listeners.tell()
