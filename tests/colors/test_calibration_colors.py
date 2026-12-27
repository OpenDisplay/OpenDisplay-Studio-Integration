"""The test pictures of a display in its own colors."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

import pytest
from opendisplay import ColorScheme

from custom_components.opendisplay_studio.calibration_pictures import KINDS
from custom_components.opendisplay_studio.palette import PALETTE_BY_COLOR_SCHEME
from tests.test_calibration_pictures import shown as picture_of
from tests.test_display_margins import ROTATIONS, hide, turned_display
from tests.test_native_color_sends import set_scheme
from tests.test_output_matches_preview import same_picture
from tests.test_preview_sending import as_picture
from tests.test_send_dashboard import LANDSCAPE, Uploads, add_display, save

from .test_native_colors import BLACK, INKS, colors_in

if TYPE_CHECKING:
    from collections.abc import Callable, Coroutine

    from homeassistant.core import HomeAssistant

    from custom_components.opendisplay_studio import OpenDisplayStudioData

    type Call = Callable[..., Coroutine[Any, Any, dict[str, Any]]]


@pytest.fixture
def uploads(hass: HomeAssistant, action: None) -> Uploads:
    return Uploads(hass)


@pytest.mark.usefixtures("unpaced")
@pytest.mark.parametrize("scheme", [ColorScheme.MONO, ColorScheme.BWGBRY])
@pytest.mark.parametrize("rotation", ROTATIONS)
async def test_a_test_picture_is_sent_as_it_was_shown(  # noqa: PLR0913, PLR0917
    hass: HomeAssistant,
    studio: OpenDisplayStudioData,
    call: Call,
    uploads: Uploads,
    scheme: ColorScheme,
    rotation: int,
) -> None:
    hall = add_display(hass, "Hall")
    set_scheme(hass, "Hall", scheme)
    inks = INKS[PALETTE_BY_COLOR_SCHEME[scheme.name]]
    await hide(studio, hall)
    await save(studio, **turned_display(rotation, deviceId=hall))

    for kind in KINDS:
        wanted = {"device_id": hall, "picture": kind, "beside_frame": True}
        shown = await call("calibration_picture", **wanted)
        assert (await call("calibration_picture", **wanted, send=True))["success"]

        sent = as_picture(uploads.pictures[hall])
        assert sent.size == LANDSCAPE
        assert same_picture(picture_of(shown), sent)
        assert colors_in(sent) <= inks
        assert uploads.calls[-1].data["dither_mode"] == "none"
        if kind == "colors":
            # Black comes first, wherever the display has its top.
            upright = sent.rotate(rotation, expand=True)
            last = (upright.width - 1, upright.height - 1)
            assert upright.getpixel((0, 0)) == BLACK != upright.getpixel(last)
            assert colors_in(sent) == inks
