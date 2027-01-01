"""Dashboards with turned Inklets and containers, and what they have to look like."""

from __future__ import annotations

from copy import deepcopy
from typing import Any

from PIL import Image

from custom_components.opendisplay_studio.dashboards import validate_dashboard
from custom_components.opendisplay_studio.items import every_item
from custom_components.opendisplay_studio.quarter_turn import Point
from custom_components.opendisplay_studio.widgets import (
    DEFAULT_REGISTRY,
    WidgetRegistry,
)


def with_turns(
    dashboard: dict[str, Any],
    turns: dict[str, int],
    registry: WidgetRegistry = DEFAULT_REGISTRY,
) -> dict[str, Any]:
    """Return a checked dashboard with these items turned, checked again."""
    turned = deepcopy(dashboard)
    items = {item["id"]: item for item in every_item(turned["items"])}
    for item_id, degrees in turns.items():
        items[item_id]["rotation"] = degrees
    return validate_dashboard(turned, registry)


def turned_by_pillow(picture: Image.Image, point: Point, degrees: int) -> Image.Image:
    """Turn all of a picture clockwise about a point, and cut off what leaves it."""
    return picture.rotate(-degrees, center=point, fillcolor="white")
