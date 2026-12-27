"""Resolve the Home Assistant templates an item keeps beside its literal fields."""

from __future__ import annotations

import logging
from copy import deepcopy
from dataclasses import dataclass, field
from functools import partial
from typing import TYPE_CHECKING, Any

from homeassistant.helpers.template import Template, TemplateEnvironment
from jinja2 import TemplateSyntaxError, nodes

from .bindings import BINDINGS, VISIBLE
from .items import every_item, primitive_expressions
from .outside_access import UncheckedField
from .primitives import DEFAULT_PRIMITIVES, PrimitiveRegistry
from .render_warnings import RenderWarning, WarningCode, item_warning
from .validation import DashboardValidationError, without_picture_data

if TYPE_CHECKING:
    from collections.abc import Iterable

    from homeassistant.core import HomeAssistant

TEMPLATE_LOGGER = logging.getLogger("homeassistant.helpers.template")

_NUMERIC_SHAPES = frozenset({"number", "coordinate"})
_TEXT_SHAPES = frozenset({"string", "text", "font", "flags"})


@dataclass(slots=True)
class Resolution:
    """The item tree with its templates applied, and what they depend on."""

    items: list[dict[str, Any]]
    warnings: list[RenderWarning] = field(default_factory=list)
    entities: set[str] = field(default_factory=set)
    domains: set[str] = field(default_factory=set)
    all_states: bool = False
    uses_time: bool = False
    # The fields whose template or entity was left out.
    unchecked: tuple[UncheckedField, ...] = ()

    def as_dependencies(self, others: Iterable[str] = ()) -> dict[str, Any]:
        """Tell the panel which changes make this out of date, `others` as well."""
        return {
            "entities": sorted(self.entities.union(others)),
            "domains": sorted(self.domains),
            "allStates": self.all_states,
            "usesTime": self.uses_time,
        }


class _Failed(Exception):  # noqa: N818
    """One expression did not produce a usable value."""

    def __init__(self, message: str) -> None:
        """Keep the reason without the data of a picture in it."""
        super().__init__(without_picture_data(message))


def _expression_warning(item: dict[str, Any], key: str, message: str) -> RenderWarning:
    return item_warning(item, WarningCode.EXPRESSION_FAILED, field=key, message=message)


def _coerce(definition: dict[str, Any], value: object) -> object:
    """Bring a rendered value to what its field accepts."""
    shape = definition["shape"]
    if shape in _NUMERIC_SHAPES and isinstance(value, float):
        keeps_fraction = definition.get("decimal", False) and not value.is_integer()
        return value if keeps_fraction else round(value)
    if shape in _TEXT_SHAPES and isinstance(value, int | float):
        return str(value)
    return value


class _Resolver:
    def __init__(
        self,
        hass: HomeAssistant,
        primitives: PrimitiveRegistry,
        width: int,
        height: int,
    ) -> None:
        self._hass = hass
        self._primitives = primitives
        self._width = width
        self._height = height
        self.resolution = Resolution(items=[])

    def resolve(self, items: list[dict[str, Any]], *, relative: bool) -> list[Any]:
        return [self._resolve_item(item, relative=relative) for item in items]

    def _render(self, template: str, *, parse_result: bool = True) -> object:
        shown = without_picture_data(template)
        # Home Assistant logs the whole template of a variable that does not exist.
        log = None if shown == template else partial(_log_undefined, shown)
        info = Template(template, self._hass).async_render_to_info(
            parse_result=parse_result, log_fn=log
        )
        resolution = self.resolution
        resolution.entities |= set(info.entities)
        resolution.domains |= set(info.domains)
        resolution.all_states = resolution.all_states or info.all_states
        resolution.uses_time = resolution.uses_time or info.has_time
        if info.exception is not None:
            message = str(info.exception).strip().splitlines()[0]
            raise _Failed(message)
        return info.result()

    def _warn(self, item: dict[str, Any], key: str, message: str) -> None:
        self.resolution.warnings.append(_expression_warning(item, key, message))

    def _resolve_item(self, item: dict[str, Any], *, relative: bool) -> dict[str, Any]:
        resolved = deepcopy(item)
        expressions: dict[str, str] = resolved.pop("expressions", {})
        if VISIBLE in expressions:
            self._resolve_visible(resolved, expressions[VISIBLE])
        if resolved["hidden"]:
            return resolved
        if resolved["kind"] == "container":
            resolved["children"] = self.resolve(resolved["children"], relative=True)
        elif resolved["kind"] == "primitive":
            self._resolve_fields(resolved, expressions, relative=relative)
        return resolved

    def _resolve_visible(self, item: dict[str, Any], template: str) -> None:
        try:
            is_visible = self._visible_value(template)
        except _Failed as err:
            self._warn(item, VISIBLE, str(err))
            item["hidden"] = True
            return
        item["hidden"] = item["hidden"] or not is_visible

    def _visible_value(self, template: str) -> bool:
        value = self._render(template)
        if not isinstance(value, bool):
            message = f"must be true or false, not {value!r}"
            raise _Failed(message)
        return value

    def _resolve_fields(
        self, item: dict[str, Any], expressions: dict[str, str], *, relative: bool
    ) -> None:
        primitive = item["primitive"]
        failed = False
        for key, template in expressions.items():
            if key == VISIBLE:
                continue
            try:
                primitive[key] = self.value(
                    primitive["type"], key, template, relative=relative
                )
            except _Failed as err:
                self._warn(item, key, str(err))
                failed = True
        if not failed:
            failed = not self._geometry_holds(item)
        if failed:
            item["hidden"] = True

    def value(
        self, primitive_type: str, key: str, template: str, *, relative: bool
    ) -> object:
        """Return what a field gets from a template."""
        if key == VISIBLE:
            return self._visible_value(template)
        value = self._render(template)
        definition = self._primitives.field(primitive_type, key)
        is_plain = isinstance(value, str | int | float | None)
        if definition["shape"] == "text" and not is_plain:
            # Home Assistant takes "[21.5]" for a list and "21,5" for two numbers. In a
            # text they are what they look like. `none` stays no value.
            value = self._render(template, parse_result=False)
        try:
            return self._primitives.normalize_field(
                primitive_type,
                key,
                _coerce(definition, value),
                (self._width, self._height),
                relative=relative,
            )
        except DashboardValidationError as err:
            message = f"{err} (got {value!r})"
            raise _Failed(message) from err

    def _geometry_holds(self, item: dict[str, Any]) -> bool:
        try:
            self._primitives.check_geometry(item["primitive"])
        except DashboardValidationError as err:
            self._warn(item, "geometry", str(err))
            return False
        return True


def _log_undefined(template: str, level: int, message: str) -> None:
    TEMPLATE_LOGGER.log(level, "Template: %s when rendering '%s'", message, template)


def has_expressions(items: list[dict[str, Any]]) -> bool:
    """Return whether any item in the tree keeps a template."""
    return any(
        item.get("expressions") or has_expressions(item.get("children", []))
        for item in items
    )


def _template_error(environment: TemplateEnvironment, template: str) -> str | None:
    """
    Say what is wrong with a template, without running, compiling or quoting it.

    Compiling is not harmless: Jinja then calculates what is constant, and the filters
    of Home Assistant that read a state count as such.
    """
    try:
        tree = environment.parse(template)
        for node in tree.find_all((nodes.Filter, nodes.Test)):
            is_filter = isinstance(node, nodes.Filter)
            known = environment.filters if is_filter else environment.tests
            if node.name not in known:
                return f"a filter or test in line {node.lineno} is unknown"
    except TemplateSyntaxError as err:
        return f"the syntax is wrong in line {err.lineno}"
    except RecursionError:
        return "the template is nested too deeply"
    return None


def _literal(item: dict[str, Any]) -> dict[str, Any]:
    left_out = {"expressions", BINDINGS}
    literal = {key: value for key, value in item.items() if key not in left_out}
    if "children" in item:
        literal["children"] = [_literal(child) for child in item["children"]]
    return literal


def without_values_of_home(
    hass: HomeAssistant, items: list[dict[str, Any]]
) -> Resolution:
    """
    Return the tree with the values stored beside its templates and bindings.

    Templates are only parsed, and nobody looks whether the entity of a binding exists,
    so nothing here depends on a state. This is the only place that decides it: what
    else follows the home by itself has to be left out here too.
    """
    # An own one, so nothing gets into the templates that Home Assistant keeps.
    environment = TemplateEnvironment(hass)
    unchecked = []
    warnings = []
    for item in every_item(items):
        for key, template in item.get("expressions", {}).items():
            unchecked.append(UncheckedField(item["id"], key))
            if message := _template_error(environment, template):
                warnings.append(_expression_warning(item, key, message))
        unchecked += [UncheckedField(item["id"], key) for key in item.get(BINDINGS, {})]
    return Resolution(
        items=[_literal(item) for item in items],
        warnings=warnings,
        unchecked=tuple(unchecked),
    )


async def async_resolve_expressions(
    hass: HomeAssistant,
    items: list[dict[str, Any]],
    width: int,
    height: int,
    primitives: PrimitiveRegistry = DEFAULT_PRIMITIVES,
) -> Resolution:
    """
    Return the tree with every template replaced by its value.

    An item whose template fails is hidden, so nothing is drawn for it, and a
    warning names the item, the field and the reason. A hidden container is not
    resolved further: its `visible` template is evaluated once for the subtree.
    """
    resolver = _Resolver(hass, primitives, width, height)
    resolver.resolution.items = resolver.resolve(items, relative=False)
    return resolver.resolution


def evaluate_template(  # noqa: PLR0913
    hass: HomeAssistant,
    template: str,
    key: str,
    primitive_type: str,
    display: tuple[int, int],
    *,
    relative: bool,
) -> dict[str, Any]:
    """
    Return the value or the error of a template that somebody writes, and what it read.

    It is checked and evaluated as in a picture, but nothing is stored or drawn.
    """
    resolver = _Resolver(hass, DEFAULT_PRIMITIVES, *display)
    answer: dict[str, Any] = {}
    try:
        primitive_expressions(
            {"expressions": {key: template}},
            DEFAULT_PRIMITIVES,
            primitive_type,
            relative=relative,
        )
        answer["value"] = resolver.value(
            primitive_type, key, template, relative=relative
        )
    except (DashboardValidationError, _Failed) as err:
        answer["error"] = str(err)
    return {**answer, "dependencies": resolver.resolution.as_dependencies()}
