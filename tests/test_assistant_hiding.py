"""An assistant reads a dashboard as it is, but without secrets and live values."""

from __future__ import annotations

import json
import threading
from typing import TYPE_CHECKING, Any
from unittest.mock import Mock

import pytest
import yaml
from homeassistant.components.homeassistant.exposed_entities import async_expose_entity
from homeassistant.setup import async_setup_component

from custom_components.opendisplay_studio import assistant_tools
from custom_components.opendisplay_studio.const import DOMAIN
from custom_components.opendisplay_studio.widget_reload import (
    async_reload_widgets,
    installed_widgets_path,
)

from . import test_assistants
from .test_assistants import Assistant
from .test_devices import add_device
from .test_embedded_pictures import address_of, picture_item
from .test_items import dashboard
from .test_send_dashboard import break_dashboard
from .test_widgets import widget_item
from .uploaded_packages import package_files, write_package

if TYPE_CHECKING:
    from pathlib import Path

    from homeassistant.core import HomeAssistant

    type Item = dict[str, Any]

assistant = test_assistants.assistant

SHARED = "sensor.kitchen"
ALARM = "alarm_control_panel.home"
HIDDEN = "(hidden)"
# In no answer, whatever is read: secrets, and the values of the home.
SECRETS = ("s3cret", "4711")


def share(hass: HomeAssistant, entity_id: str, *, is_shared: bool) -> None:
    async_expose_entity(hass, "conversation", entity_id, is_shared)


@pytest.fixture
async def reader(hass: HomeAssistant, assistant: Assistant) -> Assistant:
    """An assistant with a home of which the user shares only the kitchen."""
    assert await async_setup_component(hass, "homeassistant", {})
    hass.states.async_set(SHARED, "21.4711", {"friendly_name": "Kitchen"})
    hass.states.async_set(ALARM, "disarmed", {"code": "4711"})
    hass.states.async_set("frigate.door", "s3cret")
    share(hass, SHARED, is_shared=True)
    share(hass, ALARM, is_shared=False)
    await assistant.turn(on=True)
    await assistant.sign_in()
    return assistant


async def store(assistant: Assistant, *items: Item, **changes: Any) -> str:
    dashboards = assistant.hass.data[DOMAIN].dashboards
    stored = await dashboards.async_create({**dashboard(list(items)), **changes})
    dashboard_id: str = stored["id"]
    return dashboard_id


async def read(assistant: Assistant, *items: Item) -> tuple[list[Item], list[str]]:
    """Return the elements that an assistant gets, and the places that are hidden."""
    dashboard_id = await store(assistant, *items)
    answer = await assistant.ask("read_dashboard", dashboard_id=dashboard_id)
    text = json.dumps(answer)
    assert [secret for secret in SECRETS if secret in text] == []
    found: list[Item] = yaml.safe_load(answer["yaml"])["items"]
    return found, answer["hidden"]


def text(value: str = "Hello", **more: Any) -> Item:
    primitive = {"type": "text", "value": value, "x": 10, "y": 10, "size": 20}
    return {"id": "t", "kind": "primitive", "primitive": primitive, **more}


SECRET_TEXTS = (
    "See HTTPS://nas/s3cret",
    "http://Anna:s3cret@nas",
    "Anna:s3cret@nas",
    "//nas/s3cret",
    "\\\\nas\\s3cret",
    "nas.example/s3cret",
    "nas.local/2026/s3cret.jpg",
    "nas:8123/s3cret",
    "[fd00::1]/s3cret",
    "{{ '//nas/s3cret' }}",
    "s3cret.example:8123",
    "At 192.168.47.11, s3cret",
    "aa:bb:cc:dd:ee:ff s3cret",
    "/api/image/serve/s3cret?authSig=abc",
    "data:image/png;base64,s3cret",
    "Photo: data:,s3cret",
    "WIFI:S:Home;T:WPA;P:s3cret;;",
    "WLAN-Passwort: s3cret",
    "username=s3cret",
    "user_name=s3cret",
    "pass=s3cret",
    "api_key=s3cret",
    "Bearer s3cret",
    "Authorization: Basic s3cret==",
    "eyJhbGciOi.s3cret.abc",
    "0a1b2c3d4e5f60718293a4b5c6s3cret",
    "{{ 'https://nas/s3cret' }}",
    "{% set password = 's3cret' %}{{ password }}",
    "{{ {'access_token': 's3cret'} }}",
)
# What a dashboard is full of, and what the user knows to be shared.
SHOWN_TEXTS = (
    "Anna is at the doctor, call +1 202-555-0199",
    "Open 7.30/8.30, ct/kWh, km/h, 21.5 °C \U0001f3e0",
    "Studio v1.10.0, 24.12.2026 19:30:00, 2026-12-24T19:30:00",
    "8:00 Math\n9:45 Art",
    "mailto:anna@example.org",
    "A basic dashboard of 2026, [12:30:15] or Mon:10/12",
    "nas.local",
    "Our data: 5 tokens, no password",
    "[red]Hot[/red]",
    "/local/Anna.png",
    "x" * 100,
    f"{{{{ states('{ALARM}') }}}}",
    "{% for one in states.person %}{{ one.attributes['name'] }}{% endfor %}",
    "{{ states('sensor.kitchen') | float / 1000 // 2 }}",
    "{{ value.power/1000 }}{{ items[::2] }}",
    "{{ state_attr('camera.door', 'access_token') }}",
)


async def test_texts_and_templates_are_shown_unless_they_have_a_secret(
    reader: Assistant,
) -> None:
    both = [*SECRET_TEXTS, *SHOWN_TEXTS]
    items = [text(one, id=f"t{index}", name=one) for index, one in enumerate(both)]
    items += [
        text("21", id=f"e{index}", expressions={"value": one})
        for index, one in enumerate(both)
        if "{" in one
    ]

    found, hidden = await read(reader, *items)

    expected = {
        **dict.fromkeys(SECRET_TEXTS, HIDDEN),
        **{one: one for one in SHOWN_TEXTS},
    }
    plain, templated = found[: len(both)], found[len(both) :]
    shown = [item["primitive"]["value"] for item in plain]
    assert dict(zip(both, shown, strict=True)) == expected
    assert [item["name"] for item in plain] == shown
    templates = [one for one in both if "{" in one]
    templates_shown = [item["expressions"]["value"] for item in templated]
    assert dict(zip(templates, templates_shown, strict=True)) == {
        one: expected[one] for one in templates
    }
    assert hidden[:2] == ["items[0].name", "items[0].primitive.value"]
    assert len(hidden) == 2 * len(SECRET_TEXTS) + 4


async def test_an_entity_that_is_not_shared_is_read_but_not_found(
    reader: Assistant,
) -> None:
    pick = {"id": ALARM, "label": "Of Anna", "attribute": "code"}
    options = {"coloredStates": "1", "state1": "Disarmed"}
    card = widget_item("sensor-card", sources={"entities": [pick]}, options=options)
    condition = {
        "kind": "condition",
        "entity": ALARM,
        "when": {"is": "equal", "value": "Disarmed"},
    }
    picks = [{"id": SHARED, "label": "Kitchen"}, {"id": ALARM, "label": "Alarm"}]
    table = widget_item("table", sources={"rows": picks}, item_id="table")

    [found, rows, bound], hidden = await read(
        reader, card, table, text(bindings={"visible": condition})
    )

    assert found["widget"]["sources"]["entities"] == [pick]
    assert found["widget"]["options"]["state1"] == "Disarmed"
    assert rows["widget"]["sources"]["rows"] == picks
    assert bound["bindings"]["visible"]["entity"] == ALARM
    assert hidden == []
    entities = (await reader.ask("find_entities"))["entities"]
    assert [entity["id"] for entity in entities] == [SHARED]


@pytest.mark.parametrize(
    ("item", "places"),
    [
        # Only its data source knows what this is.
        (
            widget_item("device-card", sources={"device": [{"id": "s3cret"}]}),
            ["items[0].widget.sources.device[0].id"],
        ),
        (
            widget_item(
                "photo-frame", sources={"folder": [{"id": "/media/local/s3cret.png"}]}
            ),
            ["items[0].widget.sources.folder[0].id"],
        ),
        # Nobody knows what the texts of an Inklet are that is not installed.
        (
            widget_item("gone", sources={"a": [{"id": "a"}]}, options={"b": "Anna"}),
            ["items[0].widget.sources", "items[0].widget.options"],
        ),
    ],
    ids=["device", "media folder", "not installed"],
)
async def test_what_an_inklet_cannot_tell_is_hidden(
    reader: Assistant, item: Item, places: list[str]
) -> None:
    [found], hidden = await read(reader, item)

    assert found["widget"]["type"] == item["widget"]["type"]
    assert sorted(hidden) == sorted(places)


async def test_a_picture_inside_a_dashboard_makes_it_not_too_large(
    reader: Assistant,
) -> None:
    picture = picture_item("Photo", address_of(300_000))
    touched = text(id="t", touch={"name": "https://s3cret"})

    [photo, area], hidden = await read(reader, picture, touched)

    assert photo["primitive"]["url"] == HIDDEN
    assert (photo["name"], photo["primitive"]["type"]) == ("Photo", "dlimg")
    # The name of a touch area is a text of the user as any other.
    assert area["touch"] == {"name": HIDDEN}
    assert hidden == ["items[0].primitive.url", "items[1].touch.name"]


ACME = """\
api: 1
id: acme-solar
name: Acme
version: 1.0.0
description: Shows a device
icon: mdi:solar-power
layout:
  defaultSize: {width: 200, height: 100}
  minSize: {width: 100, height: 50}
sources:
  - key: device
    label: Device
    selector: {text: {}}
    data: device_entities
    perSource:
      - {key: label, label: Label, selector: {text: {}}}
  - key: meter
    label: Meter
    selector: {entity: {}}
    perSource:
      - {key: account, label: Account, selector: {number: {}}, data: device_entities}
      - {key: size, label: Size, selector: {number: {}}}
options:
  - section: content
    fields:
      - {key: note, label: Note, selector: {text: {}}}
      - {key: account, label: Account, selector: {text: {}}}
      - {key: apiKey, label: Key, selector: {text: {}}}
      - {key: code, label: Code, selector: {text: {type: password}}}
      - {key: bars, label: Bars, selector: {number: {}}}
data:
  device_entities: {login: "@options.account", bars: "@options.bars"}
"""


async def test_an_inklet_of_somebody_else_shows_what_is_clear_and_no_secret(
    reader: Assistant, tmp_path: Path
) -> None:
    reader.hass.config.config_dir = str(tmp_path)
    package = package_files(manifest=ACME)
    write_package(installed_widgets_path(reader.hass) / "acme_solar", package)
    await async_reload_widgets(reader.hass)
    item = widget_item(
        "acme-solar",
        sources={
            "device": [{"id": "s3cret", "label": "Anna"}],
            "meter": [{"id": SHARED, "account": "4711", "size": 3}],
        },
        options={
            "note": "Anna",
            "bars": 4,
            **dict.fromkeys(("apiKey", "code", "account"), "s3cret"),
        },
    )

    [found], hidden = await read(reader, item)

    assert found["widget"]["sources"] == {
        "device": [{"id": HIDDEN, "label": "Anna"}],
        "meter": [{"id": SHARED, "account": HIDDEN, "size": 3}],
    }
    assert found["widget"]["options"] == {
        "note": "Anna",
        "bars": 4,
        **dict.fromkeys(("apiKey", "code", "account"), HIDDEN),
    }
    assert "items[0].widget.options.apiKey" in hidden


async def test_both_lists_show_the_names_that_reading_shows(reader: Assistant) -> None:
    names = ("Attic", "https://s3cret", "s3cret.example:80", "Home, 7:30")
    ids = [await store(reader, text(), name=name) for name in names]
    for name in names[:2]:
        add_device(reader.hass, name, None)

    listed = (await reader.ask("list_dashboards"))["dashboards"]
    displays = (await reader.ask("list_displays"))["displays"]

    by_id = {entry["id"]: entry["name"] for entry in listed}
    assert [by_id[one] for one in ids] == ["Attic", HIDDEN, HIDDEN, "Home, 7:30"]
    for one in ids:
        answer = await reader.ask("read_dashboard", dashboard_id=one)
        assert yaml.safe_load(answer["yaml"])["name"] == by_id[one]
    # The place in the list would tell how a hidden name begins.
    shown = [HIDDEN, HIDDEN, "Attic", "Home, 7:30"]
    assert [entry["name"] for entry in listed] == shown
    assert [display["name"] for display in displays] == [HIDDEN, "Attic"]


async def test_the_answer_says_what_it_is_about_but_not_which_display_it_is_for(
    reader: Assistant,
) -> None:
    value = dashboard([text()])
    value["display"]["deviceId"] = "s3cret"
    dashboard_id = await store(reader, text(), display=value["display"], name="Hall")

    answer = await reader.ask("read_dashboard", dashboard_id=dashboard_id)

    stored = reader.hass.data[DOMAIN].dashboards.get(dashboard_id)
    found = yaml.safe_load(answer["yaml"])
    assert answer["version"] == stored["updatedAt"]
    assert (found["name"], found["mode"]) == ("Hall", "advanced")
    assert found["display"]["width"] == value["display"]["width"]
    assert "s3cret" not in answer["yaml"]


async def test_what_cannot_be_read_is_refused_without_a_reason_from_the_dashboard(
    reader: Assistant, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def error(dashboard_id: str) -> str:
        answer = await reader.ask("read_dashboard", dashboard_id=dashboard_id)
        assert "s3cret" not in json.dumps(answer)
        assert "an option is gone" not in json.dumps(answer)
        code: str = answer["error"]
        return code

    studio = reader.hass.data[DOMAIN]
    long = [text("so " * 1300, id=f"t{index}") for index in range(36)]
    large, larger = await store(reader, *long[:9]), await store(reader, *long)
    read_through = Mock(wraps=assistant_tools.hide_private)
    monkeypatch.setattr(assistant_tools, "hide_private", read_through)

    assert await error("Anna") == "dashboard_unknown"
    assert await error(large) == "answer_too_large"
    assert read_through.call_count == 1
    assert await error(larger) == "answer_too_large"
    assert read_through.call_count == 1

    # Somebody may have damaged the file with the dashboards.
    damaged = {**studio.dashboards.get(large), "updatedAt": {"a": "/local/s3cret"}}
    with monkeypatch.context() as patch:
        patch.setattr(studio.dashboards, "get", lambda _id: damaged)
        assert await error(large) == "dashboard_broken"
    break_dashboard(studio, monkeypatch)
    assert await error(large) == "dashboard_broken"


async def test_a_large_dashboard_does_not_hold_up_home_assistant(
    reader: Assistant, monkeypatch: pytest.MonkeyPatch
) -> None:
    threads = []

    def noted(*arguments: Any) -> Any:
        threads.append(threading.get_ident())
        return hide_private(*arguments)

    hide_private = assistant_tools.hide_private
    monkeypatch.setattr(assistant_tools, "hide_private", noted)

    long = [text("so " * 1200, id=f"t{index}") for index in range(7)]
    found, _ = await read(reader, *long)

    assert len(found) == len(long)
    assert threads
    assert threading.get_ident() not in threads
