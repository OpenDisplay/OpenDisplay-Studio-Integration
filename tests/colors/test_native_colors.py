"""A picture in the colors of a display, drawn with the real library."""

from __future__ import annotations

import epaper_dithering
import pytest
from PIL import Image

from custom_components.opendisplay_studio.native_colors import (
    NativeColors,
    color_library,
    in_native_colors,
)

type Color = tuple[int, int, int]

BLACK, WHITE, RED = (0, 0, 0), (255, 255, 255), (255, 0, 0)
YELLOW, BLUE, GREEN = (255, 255, 0), (0, 0, 255), (0, 255, 0)
# Written out, because the code under test reads its colors from `palettes.json`.
INKS: dict[str, set[Color]] = {
    "bw": {BLACK, WHITE},
    "bwr": {BLACK, WHITE, RED},
    "bwy": {BLACK, WHITE, YELLOW},
    "bwry": {BLACK, WHITE, RED, YELLOW},
    "spectra6": {BLACK, WHITE, RED, YELLOW, BLUE, GREEN},
    "seven_color": {BLACK, WHITE, RED, YELLOW, BLUE, GREEN, (255, 128, 0)},
    "grayscale4": {(level * 85,) * 3 for level in range(4)},
    "grayscale16": {(level * 17,) * 3 for level in range(16)},
}
SIZE = (60, 40)
# The photo is in the middle, so that dots could leave it on every side.
PHOTO = (20, 10, 40, 30)


def picture(solid: Color, photo: Color) -> Image.Image:
    image = Image.new("RGB", SIZE, solid)
    image.paste(photo, PHOTO)
    return image


def photo_mask(opacity: int = 255) -> Image.Image:
    mask = Image.new("L", SIZE)
    mask.paste(opacity, PHOTO)
    return mask


def drawn(
    image: Image.Image, palette: str, method: str, photos: Image.Image | None
) -> Image.Image:
    library = color_library()
    assert library is epaper_dithering
    if photos is not None:
        mask, photos = photos, image.copy()
        photos.putalpha(mask)
    return in_native_colors(library, image, NativeColors(palette, method), photos)


def colors_in(image: Image.Image) -> set[Color]:
    return {color for _, color in image.getcolors(image.width * image.height) or []}


@pytest.mark.parametrize("palette", INKS)
def test_a_picture_has_only_pure_inks_and_a_pure_ink_stays_itself(palette: str) -> None:
    inks = INKS[palette]
    stripes = Image.new("RGB", (len(inks), 1))
    stripes.putdata(sorted(inks))
    assert drawn(stripes, palette, "burkes", None).tobytes() == stripes.tobytes()

    colorful = Image.merge(
        "RGB",
        [Image.linear_gradient("L").rotate(turn).resize(SIZE) for turn in (0, 90, 180)],
    )
    for photos in (None, Image.new("L", SIZE, 255)):
        assert colors_in(drawn(colorful, palette, "burkes", photos)) <= inks


@pytest.mark.parametrize("palette", ["bwr", "spectra6"])
def test_a_photo_is_made_of_dots_and_everything_else_is_solid(palette: str) -> None:
    # A soft red edge, and a gray that no ink comes near with pure white in it.
    image = picture(solid=(230, 40, 40), photo=(150, 150, 150))
    pure = (25, 15, 35, 25)
    image.paste(WHITE, pure)
    result = drawn(image, palette, "burkes", photo_mask())
    assert colors_in(result.crop(pure)) == {WHITE}
    assert {BLACK, WHITE} <= colors_in(result.crop((20, 10, 40, 15)))
    result.paste(RED, PHOTO)
    assert colors_in(result) == {RED}


def test_a_see_through_photo_is_not_mixed_with_the_solid_picture() -> None:
    image = picture(solid=WHITE, photo=(150, 150, 150))
    results = [
        drawn(image, "bw", "burkes", photo_mask(opacity)).tobytes()
        for opacity in (255, 1)
    ]
    assert results[0] == results[1]


@pytest.mark.parametrize("method", ["burkes", "ordered"])
def test_the_dots_of_a_photo_stay_when_another_one_appears(method: str) -> None:
    # Farther left and further up, by a number of pixels that no pattern repeats after.
    other = (3, 1, 10, 6)
    alone = picture(solid=WHITE, photo=(150, 150, 150))
    both, mask = alone.copy(), photo_mask()
    both.paste((90, 90, 90), other)
    mask.paste(255, other)
    results = [
        drawn(alone, "bw", method, photo_mask()),
        drawn(both, "bw", method, mask),
    ]
    assert results[0].crop(PHOTO).tobytes() == results[1].crop(PHOTO).tobytes()


def test_the_dashboard_chooses_how_the_dots_are_placed() -> None:
    image = picture(solid=WHITE, photo=(150, 150, 150))
    results = {
        method: drawn(image, "bw", method, photo_mask())
        for method in ("burkes", "ordered", "none")
    }
    assert results["burkes"].tobytes() != results["ordered"].tobytes()
    assert len(colors_in(results["none"].crop(PHOTO))) == 1
