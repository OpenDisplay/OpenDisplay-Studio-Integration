"""Dashboards with turned Inklets and containers, and what they have to look like."""

from __future__ import annotations

from copy import deepcopy
from typing import Any

from PIL import Image

from custom_components.opendisplay_studio.items import every_item
from custom_components.opendisplay_studio.quarter_turn import Point


def with_turns(dashboard: dict[str, Any], turns: dict[str, int]) -> dict[str, Any]:
    """
    Return a checked dashboard with these items turned.

    The check still leaves a `rotation` out, so nobody can store one (19.7a).
    """
    turned = deepcopy(dashboard)
    items = {item["id"]: item for item in every_item(turned["items"])}
    for item_id, degrees in turns.items():
        assert items[item_id]["kind"] in {"widget", "container"}
        items[item_id]["rotation"] = degrees
    return turned


def turned_by_pillow(picture: Image.Image, point: Point, degrees: int) -> Image.Image:
    """Turn all of a picture clockwise about a point, and cut off what leaves it."""
    return picture.rotate(-degrees, center=point, fillcolor="white")
