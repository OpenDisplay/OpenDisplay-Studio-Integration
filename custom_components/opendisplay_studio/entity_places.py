"""
Every place an element names an entity, visited by one walk.

Finding the entities and replacing them cannot disagree this way. What a field is comes
from the manifest of an Inklet or the definition of a primitive. An Inklet that is not
installed has no manifest, so nobody knows which of its texts are entities.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
from typing import Any, Final

from .bindings import BINDINGS
from .data_providers.resolver import OPTION_REFERENCE_PREFIX, PICK_REFERENCE_PREFIX
from .home_entities import ENTITY_SELECTOR, entity_config
from .items import every_item
from .primitives import ENTITY_ID_PATTERN, ENTITY_SHAPES, PrimitiveRegistry
from .widgets import WidgetRegistry
from .widgets.options import FONT_SELECTOR, RANGES_SELECTOR, option_fields

type Element = dict[str, Any]
# Gets the entity of a field, the settings of the selector for it and the element, and
# returns the entity the field has from now on.
type VisitEntity = Callable[[str, dict[str, Any], Element], str]
# Gets a template and its element, and returns the template the element has then.
type VisitTemplate = Callable[[str, Element], str]

# Selectors for a value that is the same in every home. What any other one chooses, such
# as a device or an area, may be something only the home of the maker has. An option of
# the kind `text` can hold anything; it is taken for a text to show.
SAME_IN_EVERY_HOME: Final = frozenset(
    [
        "attribute",
        "automation_behavior",
        "boolean",
        "color_rgb",
        "color_temp",
        "constant",
        "country",
        "date",
        "datetime",
        "device_class",
        "duration",
        "icon",
        "language",
        "number",
        "opendisplay_color",
        FONT_SELECTOR,
        RANGES_SELECTOR,
        "qr_code",
        "select",
        "state",
        "state_class",
        "text",
        "time",
        "unit_of_measurement",
    ]
)


def entity_configs(registry: WidgetRegistry) -> list[dict[str, Any]]:
    """Return the settings of every selector for entities the Inklets have."""
    fields: list[dict[str, Any]] = []
    for widget_type in sorted(registry.widget_types):
        definition = registry.definition(widget_type)
        fields += option_fields(definition).values()
        for source in definition["sources"]:
            fields += [source, *source["perSource"]]
    configs = [entity_config(field["selector"]) for field in fields]
    return [config for config in configs if config is not None]


class EntityPlaces:
    """Walks over elements and changes them where a visitor returns something else."""

    def __init__(self, registry: WidgetRegistry, primitives: PrimitiveRegistry) -> None:
        """Take the definitions that say which fields are entities."""
        self._registry = registry
        self._primitives = primitives

    def visit(
        self,
        items: list[dict[str, Any]],
        visit_entity: VisitEntity,
        visit_template: VisitTemplate,
    ) -> None:
        """Visit validated elements at any depth, in their order."""
        for item in every_item(items):
            for key, template in item.get("expressions", {}).items():
                item["expressions"][key] = visit_template(template, item)
            for binding in item.get(BINDINGS, {}).values():
                # The user may choose any entity for it, so any entity can replace it.
                binding["entity"] = visit_entity(binding["entity"], {}, item)
            if item["kind"] == "primitive":
                primitive = item["primitive"]
                fields = self._primitives.definition(primitive["type"])["fields"]
                _visit_fields(fields, primitive, item, visit_entity)
            elif item["kind"] == "widget":
                for fields, values in self.settings(item["widget"]):
                    _visit_selectors(fields, values, item, visit_entity)

    def uses_other_things(self, item: Element) -> bool:
        """Return whether an Inklet may use a device, an area or the like of a home."""
        return item["kind"] == "widget" and any(
            values.get(field["key"])
            and not field["selector"].keys() <= {ENTITY_SELECTOR, *SAME_IN_EVERY_HOME}
            for fields, values in self.settings(item["widget"])
            for field in fields
        )

    def has_entities_from_template(self, item: Element) -> bool:
        """Return whether a template gives a field in which any entity can stand."""
        if item["kind"] != "primitive":
            return False
        definition = self._primitives.definition(item["primitive"]["type"])
        templates = item.get("expressions", {})
        return any(
            field["key"] in templates and _can_hold_entity(field)
            for field in definition["fields"]
        )

    def settings_for_sources(self, widget: Element) -> Iterator[tuple[Element, str]]:
        """
        Yield the settings that only a data source understands, unless they are empty.

        Each is the values it is in and its key. What an entity is, everybody knows.
        """
        if widget["type"] not in self._registry.widget_types:
            return
        data = self._registry.package(widget["type"]).manifest["data"]
        parameters = {str(one) for params in data.values() for one in params.values()}
        for fields, values in self.settings(widget):
            for field in fields:
                key, [kind] = field["key"], field["selector"]
                is_parameter = kind == "text" and not parameters.isdisjoint(
                    {OPTION_REFERENCE_PREFIX + key, PICK_REFERENCE_PREFIX + key}
                )
                is_data = "data" in field and kind != ENTITY_SELECTOR
                if values.get(key) and (is_parameter or is_data):
                    yield values, key

    def settings(
        self, widget: dict[str, Any]
    ) -> Iterator[tuple[list[dict[str, Any]], dict[str, Any]]]:
        """
        Yield the options and then each pick of an Inklet, with the fields they have.

        One that is not installed has none that are known.
        """
        if widget["type"] not in self._registry.widget_types:
            return
        definition = self._registry.definition(widget["type"])
        yield list(option_fields(definition).values()), widget["options"]
        for source in definition["sources"]:
            data = source.get("data")
            fields = [{"key": "id", "selector": source["selector"], "data": data}]
            fields += source["perSource"]
            for pick in widget["sources"][source["key"]]:
                yield fields, pick


def _visit_fields(
    fields: list[dict[str, Any]],
    values: dict[str, Any],
    item: Element,
    visit_entity: VisitEntity,
) -> None:
    """Visit the fields of a primitive or of an object nested in one."""
    for field in fields:
        value = values.get(field["key"])
        if field["shape"] == "object" and isinstance(value, dict):
            _visit_fields(field["nested"], value, item, visit_entity)
        elif field["shape"] == "objects" and isinstance(value, list):
            for entry in value:
                _visit_fields(field["nested"], entry, item, visit_entity)
        elif isinstance(value, str) and _names_entity(field, value):
            config = {"domain": field["domains"]} if "domains" in field else {}
            values[field["key"]] = visit_entity(value, config, item)


def _can_hold_entity(field: dict[str, Any]) -> bool:
    """Return whether a field or one nested in it is for an entity."""
    nested = field.get("nested", [])
    return field["shape"] in ENTITY_SHAPES or any(map(_can_hold_entity, nested))


def _names_entity(field: dict[str, Any], value: str) -> bool:
    """Return whether a field holds an entity; an image can be a file or address too."""
    if field["shape"] not in ENTITY_SHAPES or not ENTITY_ID_PATTERN.fullmatch(value):
        return False
    return field["shape"] == "entity" or value.partition(".")[0] in field["domains"]


def _visit_selectors(
    fields: list[dict[str, Any]],
    values: dict[str, Any],
    item: Element,
    visit_entity: VisitEntity,
) -> None:
    """Visit the fields of an Inklet that are edited with a selector for entities."""
    for field in fields:
        config = entity_config(field["selector"])
        value = values.get(field["key"])
        if config is None or not value:
            continue
        if isinstance(value, list):
            values[field["key"]] = [
                visit_entity(entity_id, config, item) for entity_id in value
            ]
        else:
            values[field["key"]] = visit_entity(value, config, item)
