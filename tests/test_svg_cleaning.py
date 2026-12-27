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

SVG = "http://www.w3.org/2000/svg"
NAMESPACES = f'xmlns="{SVG}" xmlns:xlink="http://www.w3.org/1999/xlink"'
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
    return [tag.removeprefix(f"{{{SVG}}}") for tag in tags]


@pytest.mark.parametrize(
    ("content", "ignored"),
    [
        # A file and the web, in both ways to write it.
        ('<use href="/secret/a.svg#b"/>', "links"),
        ('<use xlink:href="https://secret/a.svg#b"/>', "links"),
        ('<a href="https://secret/"><rect/></a>', "links"),
        # An attribute, a style and a rule, with capital letters, escapes and comments.
        ('<path fill="url(https://secret/#a) red"/>', "links"),
        ("<path fill=\"URL(  'https://secret/#a')\"/>", "links"),
        ("<path fill=\"'https://secret/'\"/>", "rules"),
        ('<path style="background:url(https://secret/)"/>', "links"),
        ('<path style="fill:image(/secret/a.png)"/>', "rules"),
        ('<path style="fill:u/**/rl(https://secret/#a)"/>', "rules"),
        ('<path style="FILL:\\75rl(https://secret/#a)"/>', "rules"),
        ("<style>path{fill:url(#a)url(https://secret/)}</style>", "links"),
        ('<style>path{fill:image-set("https://secret/" 1x)}</style>', "rules"),
        ("<style>@import 'https://secret/';path{fill:red}</style>", "rules"),
        ("<style>@font-face{src:url(https://secret/)}</style>", "rules"),
        ("<style>@media all{path{fill:url(https://secret/)}}</style>", "rules"),
        # Elements that load by themselves, also with a prefix.
        ('<image href="https://secret/"/>', "pictures"),
        (f'<s:image xmlns:s="{SVG}" href="https://secret/"/>', "pictures"),
        ('<filter><feImage href="https://secret/"/></filter>', "pictures"),
    ],
)
def test_no_link_leaves_the_drawing(content: str, ignored: str) -> None:
    clean = cleaned_svg(drawing(content + RECT))
    assert "secret" not in clean.text
    assert clean.ignored == (ignored,)


@pytest.mark.parametrize(
    ("links", "kept"),
    [
        ('href="#a" xlink:href="#b"', ' href="#a"'),
        ('xlink:href="#b" href="#a"', ' href="#a"'),
        ('xlink:href="#b" href="https://secret/"', ""),
    ],
)
def test_the_newer_kind_of_link_counts_if_there_are_both(links: str, kept: str) -> None:
    assert f"<use{kept}/>" in cleaned_svg(drawing(f"<use {links}/>{RECT}")).text


@pytest.mark.parametrize("condition", ["requiredExtensions", "requiredFeatures"])
def test_an_alternative_for_another_program_is_not_drawn(condition: str) -> None:
    other = f'<path {condition}="urn:example"/>'
    known = '<g requiredFeatures="http://www.w3.org/TR/SVG11/feature#Shape"/>'
    clean = cleaned_svg(drawing(f"<switch>{other}{known}{RECT}</switch>"))
    assert names(clean.text) == ["svg", "switch", "g", "rect"]
    assert clean.ignored == ("other",)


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
            '<g style="fill:rgb(1, 2 , 3) !important"><a>'
            '<rect class="st0" width="9" fill="var(--fill-0, rgb(255,0,0))"/></a></g>'
            '<linearGradient id="g" xlink:href="#h"/>'
        )
    )
    assert ".st0, g &gt; .b{fill:#E30613;filter:url('#f')}" in clean.text
    assert 'style="fill:rgb(1, 2 , 3) !important"' in clean.text
    assert 'fill="rgb(255,0,0)"' in clean.text
    assert 'href="#h"' in clean.text
    assert names(clean.text) == ["svg", "style", "g", "g", "rect", "linearGradient"]
    assert clean.ignored == ()


def test_a_script_of_another_language_is_named_too() -> None:
    script = '<other:script xmlns:other="other">alert(1)</other:script>'
    clean = cleaned_svg(drawing(script + RECT))
    assert names(clean.text) == ["svg", "rect"]
    assert clean.ignored == ("scripts",)


def test_a_rule_within_a_rule_is_left_out_and_named() -> None:
    rules = "<style>g{fill:red;rect{fill:blue}}</style>"
    clean = cleaned_svg(drawing(rules + RECT))
    assert "<style>g{fill:red}</style>" in clean.text
    assert clean.ignored == ("rules",)


def test_rules_for_other_media_are_not_used_for_the_picture() -> None:
    clean = cleaned_svg(
        drawing(
            '<style media="print">rect{fill:blue}</style>'
            "<style>@media (prefers-color-scheme:dark){rect{fill:white}}rect{fill:red}"
            f"</style>{RECT}"
        )
    )
    assert "<style>rect{fill:red}</style>" in clean.text
    assert "blue" not in clean.text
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
        ("", "broken"),
        ("<svg", "broken"),
        (drawing(RECT + "&unknown;"), "broken"),
        (drawing(RECT + "\ud800"), "broken"),
        ("<html><body/></html>", "not_svg"),
        ('<svg xmlns="other"><rect/></svg>', "not_svg"),
        (drawing("<text>Acme</text>"), "nothing_to_draw"),
        (drawing(f"<symbol>{RECT}</symbol><defs>{RECT}</defs>"), "nothing_to_draw"),
        (drawing(f"<mask>{RECT}</mask><use/>"), "nothing_to_draw"),
        (drawing(RECT, ""), "no_size"),
        (drawing(RECT, 'width="100%" height="100%"'), "no_size"),
        (drawing(RECT, 'viewBox="0 0 1e999 9"'), "no_size"),
        (drawing(RECT, 'viewBox="0 0 NaN 9"'), "no_size"),
        (drawing(RECT, 'viewBox="0 0 -9 9"'), "no_size"),
        (drawing(RECT, 'viewBox="0 0 1000000 1"'), "no_size"),
        (drawing(RECT, 'viewBox="0 0 0.0009 0.0009"'), "no_size"),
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


def test_a_space_around_a_name_hides_nothing() -> None:
    levels = "".join(
        f'<g id="a{level}">' + f'<use href=" #a{level - 1} "/>' * 8 + "</g>"
        for level in range(1, 6)
    )
    assert refusal(drawing(f'<path id="a0"/>{levels}')) == "too_many_shapes"
    assert refusal(drawing(f'{RECT}<g id="a"><use href="#a "/></g>')) == "too_deep"


@pytest.mark.parametrize(
    ("tag", "reference"),
    [
        ("pattern", 'fill="url(#{})"'),
        ("pattern", "style=\"stroke:url( '#{}' ) red\""),
        ("clipPath", 'clip-path="url(#{})"'),
        ("mask", 'style="opacity:1;mask:url(#{})"'),
        ("marker", 'marker-mid="url(#{})"'),
    ],
)
def test_what_a_shape_refers_to_counts_each_time(tag: str, reference: str) -> None:
    def levels(count: int, shapes: int) -> str:
        return "".join(
            f'<{tag} id="a{level}">'
            + f"<path {reference.format(f'a{level - 1}')}/>" * shapes
            + f"</{tag}>"
            for level in range(1, count + 1)
        )

    assert cleaned_svg(drawing(levels(2, 8) + RECT)).text
    assert refusal(drawing(levels(5, 8) + RECT)) == "too_many_shapes"
    assert refusal(drawing(levels(20, 1) + RECT)) == "too_deep"
    itself = f'<{tag} id="a"><path {reference.format("a")}/></{tag}>'
    assert refusal(drawing(itself + RECT)) == "too_deep"


def test_a_mask_only_counts_where_it_is_used() -> None:
    # Such as a QR code from an editor, whose dots are the shapes of a mask.
    mask = f'<mask id="a">{RECT * (MAX_SHAPES - 1)}</mask>'
    used = '<rect mask="url(#a)"/>'
    assert cleaned_svg(drawing(mask + used)).text
    assert refusal(drawing(mask + used * 2)) == "too_many_shapes"


def test_a_pattern_and_a_filter_that_never_end_are_refused() -> None:
    pattern = '<pattern id="a" href="#b"/><pattern id="b" href="#a"/>'
    assert refusal(drawing(pattern + RECT)) == "too_deep"
    effect = '<filter id="a"><feFlood filter="url(#a)"/></filter>'
    assert refusal(drawing(effect + RECT)) == "too_deep"


def test_references_that_go_too_deep_or_never_end_are_refused() -> None:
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
            "<style>@media print{} g &gt; .c,&#13;.d{fill:&#13;red}"
            ".b{fill:red}g > rect{fill:url( #a )}</style>"
            f"<g id='&lt;\"&#10;&amp;'>{RECT}</g><g/><g></g>",
            'width="33mm" viewBox="1e0 0.1 7.3 3.1"',
        )
    )
    sizes = ('width="33mm" height="7"', 'viewBox="0 0 6.9 7.3"')
    others = [cleaned_svg(drawing(RECT, size)) for size in sizes]
    for clean in (once, *others):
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
        ("<style>a{fill:var(--a,", "(a)", "}</style>"),
        ("", "<g/>", ""),
    ],
)
def test_no_text_takes_endless_time(start: str, piece: str, end: str) -> None:
    # Work that grows with the square of the length would take minutes here.
    count = (MAX_LENGTH - 300) // len(piece)
    assert cleaned_svg(drawing(RECT + start + piece * count + end)).size == (90, 45)
    digits = f'viewBox="0 0 90 45" width="{"9" * (MAX_LENGTH - 300)}x"'
    assert cleaned_svg(drawing(RECT, digits)).size == (90, 45)


def test_a_symbol_is_drawn_where_it_is_used() -> None:
    symbol = f'<symbol id="a">{RECT}</symbol><g><use href="#a"/></g>'
    assert cleaned_svg(drawing(symbol)).ignored == ()
