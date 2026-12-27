"""Show one picture from a media folder."""

from __future__ import annotations

from typing import Any, Final

from custom_components.opendisplay_studio.sdk import (
    Look,
    WidgetContext,
    compose,
    show_old_data,
)

RESIZE_METHODS: Final = {"fill": "cover", "whole": "contain"}


@show_old_data
def render(context: WidgetContext) -> list[dict[str, Any]]:
    """Fill the box with the current picture or explain why it is empty."""
    folder = context.data["folder"]
    if not folder:
        message = "choose_picture"
    elif folder[0]["missing"]:
        message = "folder_missing"
    elif not (picture := folder[0]["picture"]):
        message = "no_pictures"
    else:
        method = RESIZE_METHODS[context.options["fit"]]
        image = {"type": "dlimg", "url": picture, "resize_method": method, "grow": 1}
        return compose(context, {"type": "column", "children": [image]})
    return compose(context, Look.of(context).message(context.box, context.t(message)))


RENDERER = render
