"""A color or the visibility depends on the state of an entity, without a template."""

from __future__ import annotations

import json
from pathlib import Path
from typing import TYPE_CHECKING, Any

import pytest

from custom_components.opendisplay_studio.bindings import bindable_fields
from custom_components.opendisplay_studio.bound_values import bound_values
from custom_components.opendisplay_studio.color_mapping import recolored, used_colors
from custom_components.opendisplay_studio.dashboard_files import export_file
from custom_components.opendisplay_studio.dashboard_import import Choices
from custom_components.opendisplay_studio.primitives import DEFAULT_PRIMITIVES
from custom_components.opendisplay_studio.validation import DashboardValidationError
from custom_components.opendisplay_studio.widgets import DEFAULT_REGISTRY

from . import test_auto_refresh, test_paced_sends
from .test_automatic_layout import FLEX, Studio, automatic, draw, primitive, same
from .test_dashboard_yaml import refusal
from .test_entity_choices import as_new, as_replacement
from .test_entity_values import (
    KITCHEN,
    binding,
    bound,
    checked,
    code,
    every_binding,
    warned,
)
from .test_items import container, dashboard, text
from .test_send_dashboard import design
from .test_widgets import widget_item

if TYPE_CHECKING:
    from collections.abc import Callable, Coroutine

    from homeassistant.core import HomeAssistant

    from .test_auto_refresh import Kept

    type Call = Callable[..., Coroutine[Any, Any, dict[str, Any]]]

__all__ = ["draw"]

home = test_paced_sends.home
kept = test_auto_refresh.kept

type Item = dict[str, Any]

DOOR = "binary_sensor.door"
HOT: Item = {"is": "above", "value": 25, "color": "red"}
WARM: Item = {"is": "above", "value": 20, "color": "yellow"}
COLD: Item = {"is": "below", "value": -2.5}
OPEN: Item = {"is": "equal", "value": "on"}
DEFINITIONS = (DEFAULT_REGISTRY, DEFAULT_PRIMITIVES)


def rules(*chosen: Item, entity: str = KITCHEN) -> Item:
    return {"kind": "rules", "entity": entity, "rules": list(chosen)}


def only_when(when: Item, entity: str = DOOR) -> Item:
    return {"kind": "condition", "entity": entity, "when": when}


def colored(item: Item, **bindings: Item) -> Item:
    return {**item, "name": "Kitchen", "bindings": bindings}


def box(**fields: Any) -> Item:
    item = primitive("r", "rectangle")
    item["primitive"] |= fields
    return item


def shown_when(item: Item, when: Item = OPEN) -> Item:
    return {**item, "name": "Note", "bindings": {"visible": only_when(when)}}


@pytest.fixture(autouse=True)
def warm(hass: HomeAssistant) -> None:
    hass.states.async_set(KITCHEN, "21.5")
    hass.states.async_set(DOOR, "off")


class TestWhatIsStored:
    @pytest.mark.parametrize(
        ("item", "key", "stored"),
        [
            (text(), "color", rules(HOT)),
            (text(), "color", rules(HOT, WARM, {**OPEN, "color": "accent"}, HOT)),
            (box(), "fill", rules({**HOT, "color": None})),
            (box(), "outline", rules(HOT)),
            (text(), "visible", only_when(OPEN)),
            (text(), "visible", only_when({"is": "below", "value": -0.5})),
            (text(), "visible", only_when({"is": "not_equal", "value": " On "})),
            (text(), "visible", only_when({"is": "equal", "value": ""})),
            (text(), "visible", only_when({"is": "equal", "value": "x" * 255})),
            (widget_item("clock"), "visible", only_when(OPEN)),
            (container(), "visible", only_when(OPEN)),
        ],
    )
    def test_what_can_be_said(self, item: Item, key: str, stored: Item) -> None:
        raw = {**item, "bindings": {key: stored}}

        [kept_item] = checked([raw])["items"]

        # The order of the keys is that of the file too.
        assert json.dumps(kept_item["bindings"]) == json.dumps({key: stored})
        assert kept_item["bindings"][key] is not stored

    @pytest.mark.parametrize(
        ("key", "wrong", "message"),
        [
            ("color", binding(), ".color.kind must be rules"),
            ("value", rules(HOT), ".value.kind must be entity"),
            ("visible", rules(HOT), ".visible.kind must be condition"),
            ("color", {**rules(HOT), "kind": ["rules"]}, ".color.kind must be a str"),
            ("size", rules(HOT), ".size is not a field that can depend on an entity"),
            ("color", {**rules(HOT), "entity": "Oven"}, ".color.entity must be an ent"),
            ("color", {**rules(HOT), "unit": "K"}, ".color.unit is not a field"),
            ("color", rules(), ".color.rules must be a list of 1 to 4 rules"),
            ("color", rules(*[HOT] * 5), ".color.rules must be a list of 1 to 4"),
            ("color", {**rules(HOT), "rules": HOT}, ".color.rules must be a list"),
            ("color", rules("red"), ".color.rules[0] must be an object"),  # type: ignore[arg-type]
            (
                "color",
                rules(HOT, {**HOT, "size": 3}),
                ".color.rules[1].size is not a field",
            ),
            (
                "color",
                rules({"is": "above", "value": 25}),
                ".color.rules[0].color is missing",
            ),
            (
                "color",
                rules({**HOT, "color": None}),
                ".color.rules[0].color is not a supported palette color",
            ),
            (
                "color",
                rules({**HOT, "is": ["above"]}),
                ".color.rules[0].is must be above, below, equal or not_equal",
            ),
            ("visible", only_when(HOT), ".visible.when.color is not a field"),
            (
                "visible",
                {**only_when(OPEN), "when": None},
                ".visible.when must be an object",
            ),
            *(
                (
                    "visible",
                    only_when({"is": "above", "value": value}),
                    f".visible.when.value must be {wanted}",
                )
                for value, wanted in (
                    ("25", "a number"),
                    (True, "a number"),
                    (None, "a number"),
                    (float("nan"), "between"),
                    (float("inf"), "between"),
                    (10**15 + 1, "between"),
                    (10**400, "between"),
                )
            ),
            *(
                (
                    "visible",
                    only_when({"is": "equal", "value": value}),
                    f".visible.when.value must {wanted}",
                )
                for value, wanted in (
                    (True, "be a string"),
                    ("x" * 256, "contain at most 255 characters"),
                    ("a\0", "not contain a NUL character"),
                )
            ),
        ],
    )
    async def test_what_is_wrong_is_named(
        self, key: str, wrong: Item, message: str
    ) -> None:
        with pytest.raises(DashboardValidationError) as raised:
            checked([{**text(), "name": "Kitchen", "bindings": {key: wrong}}])

        assert str(raised.value).startswith(f"Kitchen.bindings{message}")

    @pytest.mark.parametrize(
        ("key", "template"), [("color", "{{ 'red' }}"), ("visible", "{{ true }}")]
    )
    def test_a_field_has_a_template_or_a_rule(self, key: str, template: str) -> None:
        depends = {"color": rules(HOT), "visible": only_when(OPEN)}[key]
        both = {**colored(text(), **{key: depends}), "expressions": {key: template}}

        with pytest.raises(DashboardValidationError, match="template or a binding"):
            checked([both])

    def test_the_fields_of_an_element_that_can_depend_on_an_entity(self) -> None:
        def fields(primitive_type: str) -> dict[str, tuple[str, bool]]:
            return {
                key: (field.kind, field.nullable)
                for key, field in bindable_fields(
                    DEFAULT_PRIMITIVES, primitive_type
                ).items()
            }

        visible = {"visible": ("condition", False)}
        assert fields("text") == {
            **visible,
            "value": ("entity", False),
            "color": ("rules", False),
            "stroke_fill": ("rules", False),
        }
        assert fields("rectangle") == {
            **visible,
            "fill": ("rules", True),
            "outline": ("rules", False),
        }
        # The colors of its lines are nested, so they follow no entity.
        assert fields("plot") == visible


def fill_now(hass: HomeAssistant, *chosen: Item) -> str | None:
    """Return the fill of a black shape with these rules, without drawing it."""
    items = checked([colored(box(fill="black"), fill=rules(*chosen))])["items"]
    [now] = bound_values(hass, items, "en").items
    fill: str | None = now["primitive"]["fill"]
    return fill


async def color_of(studio: Studio, *chosen: Item) -> str:
    compiled = await studio.compiled([colored(text(), color=rules(*chosen))])
    [element] = compiled.elements
    [written] = code(compiled)
    assert written["color"] == element["color"]
    assert written.keys().isdisjoint({"bindings", "visible"})
    color: str = element["color"]
    return color


@pytest.mark.parametrize(
    ("state", "comparison", "fits"),
    [
        ("25", HOT, False),
        ("25.1", HOT, True),
        ("-2.5", COLD, False),
        ("-3", COLD, True),
        ("2.6e1", HOT, True),
        (" 26", HOT, True),
        ("25,5", HOT, False),
        ("on", COLD, False),
        ("nan", HOT, False),
        ("inf", HOT, False),
        ("-inf", COLD, False),
        ("on", OPEN, True),
        ("On", OPEN, False),
        ("25.0", {"is": "equal", "value": "25"}, False),
        ("", {"is": "equal", "value": ""}, True),
        ("off", {"is": "not_equal", "value": "on"}, True),
        ("on", {"is": "not_equal", "value": "on"}, False),
        # Nothing fits an entity without a state, also not its own words.
        ("unknown", {"is": "not_equal", "value": "on"}, False),
        ("unavailable", {"is": "equal", "value": "unavailable"}, False),
    ],
)
def test_every_comparison(
    hass: HomeAssistant, state: str, comparison: Item, *, fits: bool
) -> None:
    hass.states.async_set(KITCHEN, state)

    found = fill_now(hass, {**comparison, "color": "red"})

    assert found == ("red" if fits else "black")


class TestColors:
    @pytest.mark.parametrize(
        ("state", "wanted"), [("30", "red"), ("25", "yellow"), ("20", "black")]
    )
    async def test_the_first_rule_that_fits_wins(
        self, hass: HomeAssistant, draw: Studio, state: str, wanted: str
    ) -> None:
        hass.states.async_set(KITCHEN, state)

        assert await color_of(draw, HOT, WARM) == wanted
        assert await color_of(draw, WARM, HOT) == ("yellow", "black")[state == "20"]

    @pytest.mark.parametrize("turned", [0, 30])
    @pytest.mark.parametrize("state", ["26", "24"])
    async def test_looks_like_the_plain_color(
        self, hass: HomeAssistant, draw: Studio, state: str, turned: int
    ) -> None:
        hass.states.async_set(KITCHEN, state)
        shape = box(fill=None, outline="black", rotation=turned)
        note = text(rotation=turned, color="black")
        depends = [
            colored(shape, fill=rules(HOT), outline=rules(HOT)),
            container("c", [colored(note, color=rules(HOT))]),
        ]
        hot = {"fill": "red", "outline": "red"} if state == "26" else {}
        plain = [
            box(**shape["primitive"] | hot),
            container("c", [text(**note["primitive"] | {"color": "red"})])
            if hot
            else container("c", [note]),
        ]

        shown = await draw.picture(depends, palette="bwr")

        assert same(shown, await draw.picture(plain, palette="bwr"))
        assert (await draw.compiled(depends)).yaml == (await draw.compiled(plain)).yaml

    async def test_a_fill_can_go_and_come(
        self, hass: HomeAssistant, draw: Studio
    ) -> None:
        shape = box(fill="yellow")
        hollow = colored(shape, fill=rules({**HOT, "color": None}))
        fills = []
        for state in ("24", "26"):
            hass.states.async_set(KITCHEN, state)
            [element] = (await draw.compiled([hollow])).elements
            fills.append(element["fill"])

        assert fills == ["yellow", None]

    async def test_a_missing_entity_keeps_the_normal_color_and_warns(
        self, hass: HomeAssistant, draw: Studio
    ) -> None:
        hass.states.async_remove(KITCHEN)
        rule = {"is": "not_equal", "value": "on", "color": "red"}

        compiled = await draw.compiled([colored(text(), color=rules(rule))])

        assert compiled.elements[0]["color"] == "black"
        assert [(one["field"], one["entity"]) for one in warned(compiled)] == [
            ("color", KITCHEN)
        ]
        # So the color comes when the entity does.
        assert compiled.dependencies.entities == {KITCHEN}

    async def test_each_element_warns_once_of_a_missing_entity(
        self, hass: HomeAssistant, draw: Studio
    ) -> None:
        hass.states.async_remove(KITCHEN)
        note = bound()
        note["bindings"] |= {"color": rules(HOT), "stroke_fill": rules(WARM)}
        shape = colored(box(), fill=rules(HOT), outline=rules(WARM, entity=DOOR))

        warnings = warned(await draw.compiled([note, shape]))

        assert [(one["itemId"], one["field"], one["entity"]) for one in warnings] == [
            (note["id"], "value", KITCHEN),
            (shape["id"], "fill", KITCHEN),
        ]

    async def test_it_works_beside_the_value_and_a_template(self, draw: Studio) -> None:
        both = bound(before="Now: ")
        both["bindings"]["color"] = rules(WARM)
        both["expressions"] = {"x": "{{ 3 * 5 }}"}

        [element] = (await draw.compiled([both])).elements

        shown = (element["value"], element["color"], element["x"])
        assert shown == ("Now: 21.5", "yellow", 15)


class TestVisibility:
    ELEMENTS: tuple[Item, ...] = (
        text(),
        box(),
        widget_item("clock"),
        container("c", [text("inside")], background={"fill": "black"}),
        automatic("c", FLEX, [bound(text("inside"))]),
    )

    @pytest.mark.parametrize("element", ELEMENTS)
    async def test_an_element_comes_and_goes(
        self, hass: HomeAssistant, draw: Studio, element: Item
    ) -> None:
        depends = shown_when(element)
        plain = {**element, "name": "Note"}

        gone = await draw.compiled([depends])
        hass.states.async_set(DOOR, "on")
        there = await draw.compiled([depends])

        assert (gone.elements, code(gone), gone.warnings) == ([], [], [])
        # What it hides has no part in when a picture is due.
        assert gone.dependencies.entities == {DOOR}
        assert there.dependencies.entities >= {DOOR}
        always = await draw.compiled([plain])
        assert there.elements == always.elements != []
        assert there.yaml == always.yaml
        assert there.item_bounds == always.item_bounds

    @pytest.mark.parametrize("state", ["unavailable", None])
    async def test_an_entity_without_a_state_hides_and_only_a_missing_one_warns(
        self, hass: HomeAssistant, draw: Studio, state: str | None
    ) -> None:
        hass.states.async_remove(DOOR)
        if state:
            hass.states.async_set(DOOR, state)
        not_off = {"is": "not_equal", "value": "off"}

        compiled = await draw.compiled([shown_when(text(), not_off)])

        assert compiled.elements == []
        warnings = [(one["code"], one["field"]) for one in warned(compiled)]
        assert warnings == ([] if state else [("entity_missing", "visible")])

    @pytest.mark.parametrize(
        "items",
        [
            [{**shown_when(text()), "hidden": True}],
            [container("c", [shown_when(text())], hidden=True)],
            [
                {
                    **container("c", [shown_when(text())]),
                    "expressions": {"visible": "{{ false }}"},
                }
            ],
        ],
        ids=["by hand", "in a hidden container", "by the template of a container"],
    )
    @pytest.mark.parametrize("state", ["on", None])
    async def test_what_is_hidden_anyway_reads_no_entity(
        self, hass: HomeAssistant, draw: Studio, items: list[Item], state: str | None
    ) -> None:
        hass.states.async_remove(DOOR)
        if state:
            hass.states.async_set(DOOR, state)

        compiled = await draw.compiled(items)

        assert compiled.elements == []
        assert compiled.warnings == []
        assert compiled.dependencies.entities == set()

    async def test_a_child_with_a_condition_in_a_container_with_a_template(
        self, hass: HomeAssistant, draw: Studio
    ) -> None:
        outer = {
            **container("c", [shown_when(text())]),
            "expressions": {"visible": "{{ true }}"},
        }
        assert code(await draw.compiled([outer])) == []

        hass.states.async_set(DOOR, "on")

        [element] = code(await draw.compiled([outer]))
        assert element["visible"] == "{{ (true) }}"


class TestUpdates:
    async def drawn(self, kept: Kept, item: Item, *values: object) -> list[int]:
        """Return how many pictures went out after each state."""
        uploads = test_auto_refresh.Uploads(kept.hass)
        kept.measure(24)
        value = design("X", deviceId=kept.home.hall)
        value["items"] = [text("always"), item]
        await kept.show(await kept.studio.dashboards.async_create(value))
        sent = [len(uploads.displays)]
        for number, state in enumerate(values, 1):
            kept.measure(state)
            await kept.until(5 * number)
            sent.append(len(uploads.displays))
        return sent

    @pytest.mark.parametrize("field", ["color", "visible"])
    async def test_a_picture_goes_out_only_when_something_else_is_shown(
        self, kept: Kept, field: str
    ) -> None:
        entity = test_auto_refresh.TEMPERATURE
        hot = {"is": "above", "value": 25}
        depends = {
            "color": rules({**hot, "color": "white"}, entity=entity),
            "visible": only_when(hot, entity),
        }[field]
        item = colored(text(y=100), **{field: depends})

        assert await self.drawn(kept, item, 24.5, 26, 27, 20) == [1, 1, 2, 2, 3]


class TestItSurvives:
    ITEM = colored(text(color="black"), color=rules(HOT, WARM), visible=only_when(OPEN))

    async def test_a_mistake_in_the_yaml_is_refused(self, call: Call) -> None:
        file = export_file(checked([self.ITEM]))
        [item] = file["dashboard"]["items"]
        item["bindings"]["color"]["rules"][1]["value"] = "20"

        assert "Kitchen.bindings.color.rules[1].value must be a" in await refusal(
            call, file
        )

    @pytest.mark.parametrize("read", [as_new, as_replacement])
    async def test_an_import_asks_for_each_entity(
        self, hass: HomeAssistant, read: Any
    ) -> None:
        outer = {
            **container("c", [self.ITEM]),
            "bindings": {"visible": only_when(OPEN)},
        }
        file = export_file(checked([outer]))
        hass.states.async_set("binary_sensor.gate", "on")
        choices = Choices(entities={DOOR: "binary_sensor.gate"})

        asked = read(file, hass, Choices())["entities"]["entities"]
        changed = read(file, hass, choices)["items"]

        assert {one["id"]: len(one["usedBy"]) for one in asked} == {KITCHEN: 1, DOOR: 2}
        found = [one["entity"] for one in every_binding(changed)]
        assert found == ["binary_sensor.gate", KITCHEN, "binary_sensor.gate"]

    async def test_a_container_that_becomes_absolute(
        self, hass: HomeAssistant, call: Call, draw: Studio
    ) -> None:
        hass.states.async_set(DOOR, "on")
        row = automatic("c", FLEX, [self.ITEM, text("end")])

        response = await call(
            "free_container", dashboard=dashboard([row]), container_id="c"
        )

        freed = response["result"]["container"]
        assert freed["children"][0]["bindings"] == self.ITEM["bindings"]
        assert freed["children"][0]["primitive"]["color"] == "black"
        assert same(await draw.picture([row]), await draw.picture([freed]))


class TestColorsOfAnotherPalette:
    def test_the_colors_of_rules_are_mapped(self) -> None:
        shape = box(fill=None)
        frame = colored(shape, fill=rules(HOT, {**WARM, "color": None}))
        items = checked([frame, colored(text("u"), color=rules(WARM))])["items"]

        changed = recolored(items, {"red": "black", "yellow": "white"}, *DEFINITIONS)

        assert {"red", "yellow"} <= set(used_colors(items, *DEFINITIONS))
        chosen = [
            rule["color"] for one in every_binding(changed) for rule in one["rules"]
        ]
        assert chosen == ["black", None, "white"]

    async def test_a_display_without_a_color_asks_for_it(self, call: Call) -> None:
        here = checked([colored(text(), color=rules(HOT))])
        there = here["display"] | {"palette": "bw"}

        async def moved(**choices: Any) -> tuple[list[Item], str]:
            answer = await call(
                "change_display", dashboard=here, display=there, **choices
            )
            result = answer["result"]
            [item] = result["content"]["items"]
            [rule] = item["bindings"]["color"]["rules"]
            return result["colorsToMap"], rule["color"]

        asked, _color = await moved()
        assert [one["source"] for one in asked] == ["red"]
        assert await moved(colorMap={"red": "white"}) == ([], "white")


# What the editor writes: `entity-rules.test.ts` checks the same file.
TEMPLATES = json.loads(Path("tests/fixtures/rule_templates.json").read_text("utf-8"))
STATES = (
    *("26", "25", "24", "2.6e1", " 26", "25,5", "-3"),
    *("inf", "-inf", "nan", "1e999"),
    *("on", "off", "", "{{door}}", "it's {% \\", "unknown", "unavailable", None),
)


class TestTheTemplateThatTheEditorStartsWith:
    """It gives the same as the rules, for every state."""

    @pytest.fixture(params=STATES)
    def _state(self, hass: HomeAssistant, request: pytest.FixtureRequest) -> None:
        hass.states.async_remove(KITCHEN)
        if request.param is not None:
            hass.states.async_set(KITCHEN, request.param)

    @pytest.mark.usefixtures("_state")
    async def test_for_colors(self, hass: HomeAssistant, draw: Studio) -> None:
        def shape(number: int, template: str) -> Item:
            item = box(fill="black")
            item["id"] = f"r{number}"
            return item | {"expressions": {"fill": template}}

        colors = TEMPLATES["colors"]
        items = [shape(n, one["template"]) for n, one in enumerate(colors)]

        compiled = await draw.compiled([container("c", items)])

        wanted = [fill_now(hass, *one["rules"]) for one in colors]
        assert [element["fill"] for element in compiled.elements] == wanted

    @pytest.mark.usefixtures("_state")
    async def test_for_the_visibility(self, draw: Studio) -> None:
        for one in TEMPLATES["conditions"]:
            ruled = {"bindings": {"visible": only_when(one["when"], KITCHEN)}}
            templated = {"expressions": {"visible": one["template"]}}
            shown = [
                len((await draw.compiled([container("c", [text() | how])])).elements)
                for how in (ruled, templated)
            ]

            assert shown[0] == shown[1], one
