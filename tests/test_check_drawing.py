"""The panel asks what Studio makes of a pasted SVG drawing."""

from __future__ import annotations

import re
from base64 import b64decode
from io import BytesIO
from pathlib import Path
from typing import TYPE_CHECKING, Any, get_args
from unittest.mock import patch

import pytest
from PIL import Image

from custom_components.opendisplay_studio import svg_pictures
from custom_components.opendisplay_studio.svg_cleaning import Refusal, cleaned_svg
from custom_components.opendisplay_studio.svg_drawings import Problem, SvgDrawings
from custom_components.opendisplay_studio.svg_styles import Ignored

if TYPE_CHECKING:
    from collections.abc import Callable, Coroutine

    from homeassistant.auth.models import User

    from custom_components.opendisplay_studio import OpenDisplayStudioData

    type Call = Callable[..., Coroutine[Any, Any, dict[str, Any]]]

LIMIT = 400_000
START = "data:image/svg+xml;base64,"
PNG = "data:image/png;base64,"


def svg(content: str = '<path d="M0 0h3v1H0z" fill="red"/>', width: float = 3) -> str:
    return f'<svg viewBox="0 0 {width} 1">{content}</svg>'


async def test_a_drawing_is_cleaned_and_shown_as_a_png(call: Call) -> None:
    text = svg('<path d="M0 0h3v1H0z" fill="red"/><script>secret()</script><text/>')

    with patch.object(svg_pictures, "cleaned_svg", wraps=cleaned_svg) as cleaning:
        checked = (await call("check_drawing", text=text, left=LIMIT))["result"]

    cleaning.assert_called_once_with(text)
    assert checked.keys() == {"url", "picture", "width", "height", "ignored"}
    assert (checked["width"], checked["height"]) == (3, 1)
    assert checked["ignored"] == ["text", "scripts"]
    clean = b64decode(checked["url"].removeprefix(START)).decode()
    assert "<path" in clean
    assert "secret" not in clean
    assert checked["picture"].startswith(PNG)
    with Image.open(BytesIO(b64decode(checked["picture"][len(PNG) :]))) as image:
        assert image.size == (640, 214)
        assert image.convert("RGB").getpixel((639, 213)) == (255, 0, 0)


async def test_what_does_not_fit_any_more_says_so(call: Call) -> None:
    length = len((await call("check_drawing", text=svg(), left=LIMIT))["result"]["url"])

    fits = await call("check_drawing", text=svg(), left=length)
    refused = await call("check_drawing", text=svg(), left=length - 1)

    assert fits["success"]
    assert refused["error"]["code"] == "image_too_large"


@pytest.mark.parametrize(
    ("text", "code"),
    [
        (svg("<private"), "drawing_broken"),
        (svg("<text>private</text>"), "drawing_nothing_to_draw"),
        (svg(" " * 100_000), "drawing_too_long"),
        (svg('<path d="M0 0h1v1z" id="private"/>'), "drawing_too_slow"),
    ],
    ids=["broken", "empty", "long", "slow"],
)
async def test_each_reason_has_its_code(
    call: Call,
    studio: OpenDisplayStudioData,
    caplog: pytest.LogCaptureFixture,
    text: str,
    code: str,
) -> None:
    caplog.set_level("INFO")
    studio.svg_drawings = SvgDrawings(studio.renderer, draw_seconds=0)

    error = (await call("check_drawing", text=text, left=LIMIT))["error"]

    assert error["code"] == code
    assert "private" not in f"{error}{caplog.text}"


async def test_an_unexpected_error_does_not_quote_the_drawing(
    call: Call, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def broken(text: str) -> None:
        raise RuntimeError(text)

    monkeypatch.setattr(
        "custom_components.opendisplay_studio.svg_pictures.cleaned_svg", broken
    )
    caplog.set_level("INFO")

    error = (await call("check_drawing", text="private", left=LIMIT))["error"]

    assert error["code"] == "image_failed"
    assert "private" not in f"{error}{caplog.text}"


async def test_only_an_administrator_checks_a_drawing(
    call: Call, hass_admin_user: User
) -> None:
    hass_admin_user.groups = []

    answer = await call("check_drawing", text=svg(), left=LIMIT)

    assert answer["error"]["code"] == "unauthorized"


def test_the_panel_knows_every_reason_and_every_part() -> None:
    source = Path(__file__).parents[1] / "frontend-src" / "src" / "strings.ts"
    _, _, texts = source.read_text(encoding="utf-8").partition("  svgDrawing: {")

    def names(group: str) -> set[str]:
        _, _, rest = texts.partition(f"    {group}: {{")
        return set(
            re.findall(r"^      (\w+):", rest.partition("\n    }")[0], re.MULTILINE)
        )

    reasons = {*Refusal, *get_args(Problem.__value__)}
    # This one is about a file, which only the panel reads.
    assert names("reasons") == reasons | {"no_text"}
    assert names("ignored") == set(Ignored)
