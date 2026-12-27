"""The number of visitors in large digits, with the record since the start below it."""

from __future__ import annotations

from typing import Any

from opendisplay_studio.sdk import Look, WidgetContext, compose, fit_text

PADDING = 8


def render(context: WidgetContext) -> list[dict[str, Any]]:
    """Describe a framed column, or say what is missing."""
    look = Look.of(context)
    box = context.box
    if not context.data["visitors"]:
        return compose(context, look.message(box, context.t("choose_entity")))
    data = context.data["visitors"][0]
    if data["missing"]:
        # While the integration starts, and after its entity was deleted.
        return compose(context, look.message(box, context.t("no_number")))
    number = str(data["visitors"])
    room = box.width - 4 * PADDING
    height = box.height - 2 * PADDING
    lines = [
        look.text(text, size=fit_text(text, room, size), align="center", truncate=True)
        for text, size in (
            (context.t("title"), height // 6),
            (number, height // 3),
            (context.t("most", count=data["most"]), height // 7),
        )
    ]
    return compose(
        context,
        {
            "type": "column",
            "justify": "center",
            "padding": PADDING,
            **look.frame(),
            "children": lines,
        },
    )


RENDERER = render
