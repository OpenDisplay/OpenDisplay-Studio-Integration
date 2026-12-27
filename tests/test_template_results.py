"""What the panel is told about a template while somebody writes it."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

import pytest

from .test_items import HEIGHT, WIDTH, container, dashboard

if TYPE_CHECKING:
    from collections.abc import Callable, Coroutine

    from homeassistant.core import HomeAssistant

type Call = Callable[..., Coroutine[Any, Any, dict[str, Any]]]

EVALUATE = "evaluate_template"
LIST = "{{ [[0, 0], [9, 9], [0, 9]] }}"
TWO_PARTS = "{{ 1 }}{{ 5 }}"


def question(primitive_type: str | None, field: str, template: str) -> dict[str, Any]:
    shape = {} if primitive_type is None else {"primitive_type": primitive_type}
    size = {"width": WIDTH, "height": HEIGHT}
    return {**shape, "field": field, "template": template, **size, "relative": False}


@pytest.mark.parametrize(
    ("primitive_type", "field", "template", "value"),
    [
        ("text", "value", "{{ states('sensor.t') }}", "40.6"),
        # Home Assistant takes this for a list.
        ("text", "value", "[{{ states('sensor.t') }}]", "[40.6]"),
        ("text", "x", "{{ states('sensor.t') }}", 41),
        ("arc", "start_angle", "{{ 22.5 }}", 22.5),
        ("text", "truncate", "{{ 1 == 1 }}", True),
        ("text", "max_width", "{{ none }}", None),
        ("polygon", "points", LIST, [[0, 0], [9, 9], [0, 9]]),
        (None, "visible", "{{ is_state('sensor.t', 'on') }}", False),
    ],
)
async def test_a_template_has_the_value_that_is_drawn(  # noqa: PLR0913
    hass: HomeAssistant,
    call: Call,
    *,
    primitive_type: str | None,
    field: str,
    template: str,
    value: object,
) -> None:
    hass.states.async_set("sensor.t", "40.6")

    answer = await call(EVALUATE, **question(primitive_type, field, template))

    assert answer["result"] == {
        "value": value,
        "dependencies": {
            "entities": ["sensor.t"] if "sensor.t" in template else [],
            "domains": [],
            "allStates": False,
            "usesTime": False,
        },
    }


@pytest.mark.parametrize(
    ("field", "template"),
    [
        ("value", "{{ 1 / 0 }}"),
        ("size", "{{ states('sensor.t') }}"),
        ("x", "{{ 5000 }}"),
        ("visible", "{{ 'maybe' }}"),
    ],
)
async def test_an_error_has_the_words_of_the_warning(
    call: Call, field: str, template: str
) -> None:
    item = {
        "id": "t",
        "kind": "primitive",
        "primitive": {"type": "text", "value": "Hi", "x": 10, "y": 20},
        "expressions": {field: template},
    }
    drawn = await call("compose_preview", dashboard=dashboard([item]))
    [warning] = drawn["result"]["warnings"]

    answer = await call(EVALUATE, **question("text", field, template))

    assert answer["result"]["error"] == warning["message"]
    assert "value" not in answer["result"]


async def test_a_place_in_a_container_is_the_one_that_was_written(call: Call) -> None:
    """It can also be left of the container, and has to be a single expression."""
    inside = {**question("text", "x", "{{ -15 }}"), "relative": True}
    item = {
        "id": "t",
        "kind": "primitive",
        "primitive": {"type": "text", "value": "Hi", "x": 10, "y": 20},
        "expressions": {"x": TWO_PARTS},
    }
    refused = await call(
        "compose_preview", dashboard=dashboard([container("c", [item])])
    )

    placed = await call(EVALUATE, **inside)
    in_two_parts = await call(EVALUATE, **{**inside, "template": TWO_PARTS})

    assert placed["result"]["value"] == -15
    assert refused["error"]["message"].endswith(in_two_parts["result"]["error"])


@pytest.mark.parametrize(
    "wrong", [{"width": 63}, {"height": 4097}, {"primitive_type": "nonsense"}]
)
async def test_the_element_has_to_be_possible(
    call: Call, wrong: dict[str, Any]
) -> None:
    asked = question("text", "visible", "{{ true }}")

    refused = await call(EVALUATE, **{**asked, **wrong})

    assert refused["error"]["code"] == "invalid_format"


async def test_only_an_administrator_can_run_a_template(
    hass: HomeAssistant,
    studio: object,
    hass_ws_client: Callable[..., Coroutine[Any, Any, Any]],
    hass_read_only_access_token: str,
) -> None:
    client = await hass_ws_client(access_token=hass_read_only_access_token)

    await client.send_json_auto_id(
        {
            "type": f"opendisplay_studio/{EVALUATE}",
            **question(None, "visible", "{{ true }}"),
        }
    )

    assert (await client.receive_json())["error"]["code"] == "unauthorized"
