"""The examples for authors work when they are copied to Home Assistant."""

from __future__ import annotations

import shutil
from pathlib import Path
from typing import TYPE_CHECKING

import pytest
from homeassistant.config_entries import SOURCE_USER

from custom_components.opendisplay_studio.compiler import async_compile_dashboard
from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.widgets import (
    BUILTIN_WIDGET_DIRECTORY,
    WidgetRegistry,
)

from .other_integrations import OtherIntegrations
from .test_items import dashboard
from .test_widgets import widget_item

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

EXAMPLE = Path(__file__).parent.parent / "examples" / "widgets" / "hello_world"
INTEGRATION = EXAMPLE.parents[1] / "custom_components" / "hello_inklet"


def install(tmp_path: Path) -> WidgetRegistry:
    shutil.copytree(EXAMPLE, tmp_path / "hello_world")
    return WidgetRegistry.from_directories(BUILTIN_WIDGET_DIRECTORY, tmp_path)


def test_the_example_is_listed_as_a_user_widget_after_a_reload(
    tmp_path: Path,
) -> None:
    registry = install(tmp_path)

    hello = next(w for w in registry.definitions("en") if w["id"] == "hello-world")

    assert registry.errors == []
    assert hello["builtin"] is False
    assert hello["category"] == "Examples"


async def test_the_example_renders_in_the_language_of_the_dashboard(
    hass: HomeAssistant, tmp_path: Path
) -> None:
    registry = install(tmp_path)
    value = dashboard([widget_item("hello-world", options={"who": "Ola"})])
    value["language"] = "pl"

    validated = validate_dashboard(value, registry)
    compiled = await async_compile_dashboard(hass, validated, registry)

    greeting = next(e for e in compiled.elements if e["type"] == "text")
    assert greeting["value"] == "Witaj, Ola!"
    assert compiled.warnings == []


@pytest.mark.usefixtures("enable_custom_integrations")
async def test_the_example_integration_shows_its_number(
    hass: HomeAssistant, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    hass.config.config_dir = str(tmp_path)
    others = OtherIntegrations(hass, tmp_path, monkeypatch)
    others.copy(INTEGRATION)
    studio = await others.set_up_studio()
    flow = await hass.config_entries.flow.async_init(
        INTEGRATION.name, context={"source": SOURCE_USER}
    )
    await hass.config_entries.flow.async_configure(flow["flow_id"], {})
    await hass.async_block_till_done()
    number = "number.hello_inklet_visitors"
    for visitors in (12, 7):
        await hass.services.async_call(
            "number",
            "set_value",
            {"entity_id": number, "value": visitors},
            blocking=True,
        )
    # A dashboard from another home can name an entity that is not of this integration.
    hass.states.async_set("number.guests", "3")
    items = [
        widget_item(
            "hello-inklet-visitors",
            sources={"visitors": [{"id": entity}]},
            item_id=entity.replace(".", "-"),
        )
        for entity in (number, "number.guests")
    ]

    validated = validate_dashboard(dashboard(items), studio.widgets)
    compiled = await async_compile_dashboard(hass, validated, studio.widgets)

    others.forget()
    assert studio.widgets.errors == []
    assert studio.widgets.integrations == {"hello_inklet_visitors": "Hello Inklet"}
    texts = [entry["value"] for entry in compiled.elements if entry["type"] == "text"]
    assert texts == ["Visitors", "7", "Record since start: 12", "No number yet"]
    assert compiled.warnings == []
    # A new number draws the display again.
    assert number in compiled.dependencies.entities
