"""An assistant finds the entities that are shared with it, and nothing about others."""

from __future__ import annotations

import json
from typing import TYPE_CHECKING, Any

import pytest
from homeassistant.components.homeassistant.const import DATA_EXPOSED_ENTITIES
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from pytest_homeassistant_custom_component.common import MockConfigEntry

from . import test_assistant_hiding, test_assistants
from .test_assistant_elements import install
from .test_assistant_hiding import read, share, text

if TYPE_CHECKING:
    from pathlib import Path

    from homeassistant.core import HomeAssistant

    from .test_assistants import Assistant

assistant = test_assistants.assistant
reader = test_assistant_hiding.reader

HIDDEN = "(hidden)"
VALUE = "21.4711"


def add_entity(
    hass: HomeAssistant,
    entity_id: str,
    name: str,
    *,
    area: str | None = None,
    is_shared: bool = True,
    **attributes: Any,
) -> None:
    """Add an entity whose device, and not the entity itself, is in an area."""
    domain, _, object_id = entity_id.partition(".")
    entry = MockConfigEntry(domain="acme")
    entry.add_to_hass(hass)
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=entry.entry_id, identifiers={("acme", object_id)}
    )
    if area is not None:
        area_id = ar.async_get(hass).async_get_or_create(area).id
        dr.async_get(hass).async_update_device(device.id, area_id=area_id)
    registered = er.async_get(hass).async_get_or_create(
        domain,
        "acme",
        object_id,
        suggested_object_id=object_id,
        config_entry=entry,
        device_id=device.id,
    )
    assert registered.entity_id == entity_id
    hass.states.async_set(entity_id, VALUE, {"friendly_name": name, **attributes})
    share(hass, entity_id, is_shared=is_shared)


@pytest.fixture
def home(reader: Assistant) -> Assistant:
    """A home with shared and hidden things, some of them in the same area."""
    hass = reader.hass
    climate = {"unit_of_measurement": "°C", "device_class": "temperature"}
    add_entity(hass, "sensor.bath", "Bath", area="Upstairs", code="s3cret", **climate)
    add_entity(hass, "sensor.wind", "Wind", unit_of_measurement="km/h")
    add_entity(hass, "calendar.family", "Family", area="Upstairs")
    add_entity(hass, "sensor.tracker", "Phone of Anna: nas.local", area="At nas.local")
    add_entity(hass, "sensor.diary", "Diary", area="Cellar", is_shared=False)
    add_entity(hass, "person.anna", "Anna", area="Upstairs", is_shared=False)
    return reader


async def ids(home: Assistant, **inputs: Any) -> list[str]:
    answer = await home.ask("find_entities", **inputs)
    return [entity["id"] for entity in answer["entities"]]


async def test_a_shared_entity_is_told_with_its_inherited_area_but_no_value(
    home: Assistant,
) -> None:
    answer = await home.ask("find_entities")

    assert answer["more"] is False
    assert answer["entities"] == [
        {"id": "sensor.tracker", "name": HIDDEN, "area": HIDDEN},
        {
            "id": "sensor.bath",
            "name": "Bath",
            "area": "Upstairs",
            "unit": "°C",
            "device_class": "temperature",
        },
        {"id": "calendar.family", "name": "Family", "area": "Upstairs"},
        {"id": "sensor.kitchen", "name": "Kitchen"},
        {"id": "sensor.wind", "name": "Wind", "unit": "km/h"},
    ]
    everything = json.dumps(answer)
    private = (VALUE, "s3cret", "nas", "Anna", "diary", "Cellar")
    assert [one for one in private if one in everything] == []


@pytest.mark.parametrize(
    "inputs",
    [
        {"text": "sensor.diary"},
        {"text": "Cellar"},
        {"text": "upstairs anna"},
        # They are in a name or an area that the answer would not show.
        {"text": "phone"},
        {"text": "hidden"},
        {"domain": "person"},
        # Another attribute.
        {"text": "s3cret"},
    ],
    ids=str,
)
async def test_a_search_for_something_hidden_answers_as_for_a_word_nobody_uses(
    home: Assistant, inputs: dict[str, Any]
) -> None:
    unused = await home.ask("find_entities", text="zeppelin")

    assert unused["entities"] == []
    assert await home.ask("find_entities", **inputs) == unused


async def test_all_words_are_searched_in_the_id_the_name_and_the_area(
    home: Assistant,
) -> None:
    assert await ids(home, text="UPSTAIRS") == ["sensor.bath", "calendar.family"]
    assert await ids(home, text="upstairs sensor") == ["sensor.bath"]
    assert await ids(home, text="tracker") == ["sensor.tracker"]
    assert await ids(home, domain="calendar") == ["calendar.family"]


async def test_for_a_source_only_what_fits_it_is_found(home: Assistant) -> None:
    assert await ids(home, for_source="calendar.calendars") == ["calendar.family"]
    assert "sensor.bath" in await ids(home, for_source="sensor-card.entities")
    for source in ("calendar.other", "other.calendars", "calendar", "todo-list.x", ""):
        answer = await home.ask("find_entities", for_source=source)
        assert answer["error"] == "source_unknown"


FILTERED = """\
api: 1
id: acme-solar
name: Acme
version: 1.0.0
description: Shows a sensor
icon: mdi:solar-power
layout:
  defaultSize: {width: 200, height: 100}
  minSize: {width: 100, height: 50}
sources:
  - key: private
    label: A
    selector: {entity: {filter: {unit_of_measurement: nas.local}}}
  - {key: named, label: B, selector: {entity: {include_entities: [sensor.bath]}}}
  - {key: known, label: C, selector: {entity: {filter: {unit_of_measurement: km/h}}}}
  - {key: warm, label: D, selector: {entity: {device_class: temperature}}}
"""


async def test_a_source_that_filters_by_something_hidden_is_as_unknown(
    home: Assistant, tmp_path: Path
) -> None:
    add_entity(home.hass, "sensor.odd", "Odd", unit_of_measurement="nas.local")
    await install(home, tmp_path, FILTERED)

    unknown = await home.ask("find_entities", for_source="acme-solar.other")
    for source in ("private", "named"):
        answer = await home.ask("find_entities", for_source=f"acme-solar.{source}")
        assert answer == unknown
    assert await ids(home, for_source="acme-solar.known") == ["sensor.wind"]
    assert await ids(home, for_source="acme-solar.warm") == ["sensor.bath"]


async def test_every_source_for_entities_of_studio_can_be_searched(
    home: Assistant,
) -> None:
    listed = [one["type"] for one in (await home.ask("list_elements"))["inklets"]]
    sources: list[str] = []
    for one in listed:
        [inklet] = (await home.ask("describe_elements", types=[one]))["inklets"]
        sources += [
            f"{one}.{source['key']}"
            for source in inklet["sources"]
            if "entity" in source["selector"]
        ]

    assert len(sources) > 10
    for source in sources:
        assert "error" not in await home.ask("find_entities", for_source=source)


async def test_an_attribute_that_is_no_text_is_left_out(home: Assistant) -> None:
    odd: dict[str, Any] = {"device_class": ["private"], "unit_of_measurement": 5}
    add_entity(home.hass, "sensor.odd", "Odd", **odd)

    answer = await home.ask("find_entities", text="odd")

    assert answer["entities"] == [{"id": "sensor.odd", "name": "Odd"}]


async def test_a_long_search_is_refused(home: Assistant) -> None:
    assert await ids(home, text="bath " * 40) == ["sensor.bath"]

    answer = await home.ask("find_entities", text="b" * 201)

    assert answer["error"] == "invalid_input"


async def test_more_tells_only_of_shared_entities(home: Assistant) -> None:
    async def more(text: str, limit: int) -> bool:
        answer = await home.ask("find_entities", text=text, limit=limit)
        assert len(answer["entities"]) == limit
        return bool(answer["more"])

    # A person is upstairs too, but not shared.
    assert not await more("upstairs", 2)
    assert await more("upstairs", 1)
    answer = await home.ask("find_entities", limit=51)
    assert answer["error"] == "invalid_input"


async def test_reading_stores_no_choice_for_an_entity_that_has_none(
    home: Assistant,
) -> None:
    """Home Assistant would share both by default, and keep that for good."""
    hass = home.hass
    registry = er.async_get(hass)
    lamp = registry.async_get_or_create(
        "light", "acme", "l", suggested_object_id="lamp"
    )
    for entity_id in ("light.lamp", "light.legacy"):
        hass.states.async_set(entity_id, "on")
    unasked = dict(hass.data[DATA_EXPOSED_ENTITIES].entities)
    template = "{{ states('light.lamp') }}{{ states('light.legacy') }}"

    assert await ids(home, domain="light") == []
    [found], _ = await read(home, text(expressions={"value": template}))

    assert found["expressions"] == {"value": HIDDEN}
    assert hass.data[DATA_EXPOSED_ENTITIES].entities == unasked
    after = registry.async_get("light.lamp")
    assert after is not None
    assert after.options == lamp.options


@pytest.mark.parametrize(
    ("unit", "shown"),
    [
        ("EUR/kWh", "EUR/kWh"),
        ("$/gal", "$/gal"),
        ("EUR/Anna", HIDDEN),
        ("nas/kWh", HIDDEN),
    ],
)
async def test_a_price_is_shown_but_not_any_text_with_a_slash(
    home: Assistant, unit: str, shown: str
) -> None:
    add_entity(home.hass, "sensor.price", "Price", unit_of_measurement=unit)

    [price] = (await home.ask("find_entities", text="price"))["entities"]

    assert price["unit"] == shown
