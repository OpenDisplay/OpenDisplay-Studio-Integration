"""What is left of a pasted SVG drawing: nothing that loads, runs or never ends."""

from collections.abc import Callable
from dataclasses import replace
from xml.etree import ElementTree as ET

import pytest

from custom_components.opendisplay_studio.svg_cleaning import (
    MAX_DEPTH,
    MAX_EFFECTS,
    MAX_LENGTH,
    MAX_SHAPES,
    SvgRefusedError,
    cleaned_svg,
)

NAMESPACES = (
    'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"'
)
RECT = '<rect width="9" height="9"/>'


def drawing(content: str, attributes: str = 'viewBox="0 0 90 45"') -> str:
    return f"<svg {NAMESPACES} {attributes}>{content}</svg>"


def refusal(text: str) -> str:
    with pytest.raises(SvgRefusedError) as error:
        cleaned_svg(text)
    return error.value.reason


def names(text: str) -> list[str]:
    """Return the elements of a cleaned drawing, read by another reader."""
    root = ET.fromstring(text)  # noqa: S314 - it is ours
    tags = [element.tag for element in root.iter()]
    return [tag.removeprefix("{http://www.w3.org/2000/svg}") for tag in tags]


@pytest.mark.parametrize(
    "content",
    [
        # A file and the web, in both ways to write it, and one hides behind the other.
        '<use href="/secret/a.svg#b"/>',
        '<use xlink:href="https://secret/a.svg#b"/>',
        '<use href="https://secret/#b" xlink:href="file:///secret"/>',
        # An attribute, a style and a rule, with capital letters, escapes and comments.
        '<path fill="url(https://secret/#a) red"/>',
        "<path fill=\"URL(  'https://secret/#a')\"/>",
        "<path fill=\"'https://secret/'\"/>",
        '<path style="fill:image(/secret/a.png)"/>',
        '<path style="fill:u/**/rl(https://secret/#a)"/>',
        '<path style="FILL:\\75rl(https://secret/#a)"/>',
        "<style>path{fill:url(#a)url(https://secret/)}</style>",
        '<style>path{fill:image-set("https://secret/" 1x)}</style>',
        "<style>@import 'https://secret/';path{fill:red}</style>",
        "<style>@font-face{font-family:a;src:url(https://secret/)}</style>",
        "<style>@media all{path{fill:url(https://secret/)}}</style>",
        # Elements that load by themselves, also with a prefix.
        '<image href="https://secret/"/>',
        '<s:image xmlns:s="http://www.w3.org/2000/svg" href="https://secret/"/>',
        '<filter><feImage href="https://secret/"/></filter>',
    ],
)
def test_no_link_leaves_the_drawing(content: str) -> None:
    clean = cleaned_svg(drawing(content + RECT))
    assert "secret" not in clean.text
    assert clean.ignored


def test_what_changes_the_meaning_of_all_links_is_gone() -> None:
    text = drawing(RECT, 'viewBox="0 0 9 9" xml:base="https://secret/"')
    clean = cleaned_svg(f'<?xml-stylesheet href="https://secret/"?>{text}')
    assert "secret" not in clean.text


def test_scripts_and_everything_unknown_are_gone_and_named() -> None:
    clean = cleaned_svg(
        drawing(
            "<script>alert(1)</script><foreignObject><rect/></foreignObject>"
            '<rect onclick="alert(1)" width="9"/><text>Acme</text>'
            '<animate attributeName="x"/><image/><SCRIPT>alert(1)</SCRIPT>'
            '<other:rect xmlns:other="other" alert="1"/><title>alert</title>'
        )
    )
    assert names(clean.text) == ["svg", "rect"]
    assert "alert" not in clean.text
    assert set(clean.ignored) == {"scripts", "text", "animation", "pictures", "other"}


def test_the_look_of_the_usual_editors_stays() -> None:
    clean = cleaned_svg(
        "\ufeff<!-- Illustrator -->"
        '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/svg11.dtd">'
        + drawing(
            "<style>/* a */ .st0, g > .b{fill:#E30613;font-size:9px;"
            "filter:url('#f');}</style>"
            '<g style="fill:rgb(1, 2 , 3) !important"><a href="https://a">'
            '<rect class="st0" width="9" fill="var(--fill-0, #FF0000)"/></a></g>'
            '<linearGradient id="g" xlink:href="#h"/>'
        )
    )
    assert ".st0, g &gt; .b{fill:#E30613;filter:url('#f')}" in clean.text
    assert 'style="fill:rgb(1, 2 , 3) !important"' in clean.text
    assert 'fill="#FF0000"' in clean.text
    assert 'href="#h"' in clean.text
    assert names(clean.text) == ["svg", "style", "g", "g", "rect", "linearGradient"]
    assert clean.ignored == ()


def test_rules_for_other_media_are_not_used_for_the_picture() -> None:
    clean = cleaned_svg(
        drawing(
            "<style>@media (prefers-color-scheme:dark){rect{fill:white}}rect{fill:red}"
            f"</style>{RECT}"
        )
    )
    assert "<style>rect{fill:red}</style>" in clean.text
    assert "white" not in clean.text
    assert clean.ignored == ("rules",)


@pytest.mark.parametrize(
    ("text", "reason"),
    [
        (f'<!DOCTYPE svg [<!ENTITY a "b">]>{drawing(RECT)}', "own_entities"),
        # It could give each element an attribute of its choice.
        (
            f'<!DOCTYPE svg [<!ATTLIST rect x CDATA "1">]>{RECT}',
            "own_entities",
        ),
        ("Acme", "broken"),
        ("", "broken"),
        ("<svg", "broken"),
        (drawing(RECT + "&unknown;"), "broken"),
        (drawing(RECT + "\ud800"), "broken"),
        ("<html><body/></html>", "not_svg"),
        ('<svg xmlns="other"><rect/></svg>', "not_svg"),
        (drawing("<text>Acme</text>"), "nothing_to_draw"),
        (drawing(RECT, ""), "no_size"),
        (drawing(RECT, 'width="100%" height="100%"'), "no_size"),
        (drawing(RECT, 'viewBox="0 0 1e999 9"'), "no_size"),
        (drawing(RECT, 'viewBox="0 0 NaN 9"'), "no_size"),
        (drawing(RECT, 'viewBox="0 0 -9 9"'), "no_size"),
        (drawing(RECT, 'viewBox="0 0 1000000 1"'), "no_size"),
    ],
)
def test_what_cannot_be_drawn_is_refused_with_its_reason(
    text: str, reason: str
) -> None:
    assert refusal(text) == reason


def nested(depth: int) -> str:
    """Return a drawing whose shape is so deep, together with the drawing itself."""
    return drawing("<g>" * (depth - 2) + RECT + "</g>" * (depth - 2))


def padded(length: int) -> str:
    """Return a drawing with so many bytes, of which one letter needs two."""
    empty = drawing(f'<path d="" id="ä"/>{RECT}')
    room = length - len(empty.encode())
    return empty.replace('d=""', f'd="{"M" * room}"')


@pytest.mark.parametrize(
    ("make", "most", "reason"),
    [
        (nested, MAX_DEPTH, "too_deep"),
        (lambda count: drawing("<path/>" * count), MAX_SHAPES, "too_many_shapes"),
        (
            lambda count: drawing(RECT + "<mask/>" * count),
            MAX_EFFECTS,
            "too_many_effects",
        ),
        (padded, MAX_LENGTH, "too_long"),
    ],
)
def test_each_limit_holds_exactly(
    make: Callable[[int], str], most: int, reason: str
) -> None:
    assert cleaned_svg(make(most)).text
    assert refusal(make(most + 1)) == reason


def test_shapes_count_as_often_as_use_repeats_them() -> None:
    # Ten times ten times ten times ten, in a few hundred characters.
    levels = "".join(
        f'<g id="a{level}">' + f'<use href="#a{level - 1}"/>' * 10 + "</g>"
        for level in range(1, 5)
    )
    assert refusal(drawing(f'<path id="a0"/>{levels}')) == "too_many_shapes"
    # The second of two equal names must not hide the first one.
    hidden = f'<path id="a0"/>{levels}<path id="a3"/>'
    assert refusal(drawing(hidden)) == "too_many_shapes"


def test_references_without_an_end_are_refused() -> None:
    circle = '<g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g>'
    assert refusal(drawing(RECT + circle)) == "too_deep"
    # It is not deep where it is seen first, but where it is used.
    deep = f"{'<g>' * 20}{{}}{'</g>' * 20}"
    late = deep.format('<use href="#a"/>')
    assert refusal(drawing(f'<g id="a">{deep.format(RECT)}</g>{late}')) == "too_deep"
    chain = "".join(f'<use id="a{n}" href="#a{n + 1}"/>' for n in range(2500))
    assert refusal(drawing(RECT + chain)) == "too_deep"


@pytest.mark.parametrize(
    ("attributes", "size"),
    [
        ('viewBox="0 0 90 45"', (90, 45)),
        # Inkscape: millimeters. The proportions are those of what is drawn.
        ('width="25.4mm" height="7mm" viewBox="0,0,80,40"', (96, 48)),
        ('width="1.5e1px" height="30"', (15, 30)),
        ('width="100%" height="10" viewBox="-5 -5 90 45"', (20, 10)),
        ('width="1e999" viewBox="0 0 90 45"', (90, 45)),
    ],
)
def test_the_size_has_the_proportions_of_the_drawing(
    attributes: str, size: tuple[float, float]
) -> None:
    assert cleaned_svg(drawing(RECT, attributes)).size == pytest.approx(size)


def test_cleaning_twice_changes_nothing() -> None:
    # A drawing is cleaned when it is pasted, and again each time before it is drawn.
    once = cleaned_svg(
        drawing(
            "<style>@media print{} g &gt; .b{fill:red}g > rect{fill:url( #a )}</style>"
            f"<g id='&lt;\"&#10;&amp;'>{RECT}</g><g/><g></g>",
            'width="33mm" viewBox="1e0 0.1 7.3 3.1"',
        )
    )
    without_box = cleaned_svg(drawing(RECT, 'width="33mm" height="7"'))
    for clean in (once, without_box):
        assert cleaned_svg(clean.text) == replace(clean, ignored=())


def test_a_drawing_that_grows_beyond_the_limit_is_refused_at_once() -> None:
    # Not only when it is drawn later. This sign needs four letters where it is safe.
    signs = ">" * (MAX_LENGTH - 300)
    assert refusal(drawing(f"<path id='{signs}'/>")) == "too_long"


@pytest.mark.parametrize(
    ("start", "piece", "end"),
    [
        ("<style>", "/*", "</style>"),
        ("<style>a{fill:", "a", "}</style>"),
        ("<style>a{fill:", "url(#", "}</style>"),
        ("<style>a{fill:", "var(--a", "}</style>"),
        ("<style>", "[a", "{fill:red}</style>"),
        ("<style>", "a{", "</style>"),
        ('<path fill="', "url( ", '"/>'),
        ('<svg viewBox="', "9", 'x"/>'),
        ("", "<g/>", ""),
    ],
)
def test_no_text_takes_endless_time(start: str, piece: str, end: str) -> None:
    # Work that grows with the square of the length would take minutes here.
    count = (MAX_LENGTH - 300) // len(piece)
    assert cleaned_svg(drawing(RECT + start + piece * count + end)).size == (90, 45)
