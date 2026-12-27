"""
What may decide about the look of a pasted SVG drawing.

Both attributes and CSS do. Each value is checked against what a color, a number or a
turn can look like, so no address, escape or comment gets through. The rules of a
`<style>` are taken apart and written anew.
"""

from __future__ import annotations

import re
from enum import StrEnum
from typing import Final


def words(text: str) -> frozenset[str]:
    """Return the words of a long list."""
    return frozenset(text.split())


class Ignored(StrEnum):
    """What was left out of a drawing. The panel has a sentence for each one."""

    TEXT = "text"
    PICTURES = "pictures"
    ANIMATION = "animation"
    SCRIPTS = "scripts"
    LINKS = "links"
    RULES = "rules"
    OTHER = "other"


LOOK: Final = words(
    """
    clip-path clip-rule color color-interpolation color-interpolation-filters display
    fill fill-opacity fill-rule filter flood-color flood-opacity isolation
    lighting-color marker marker-end marker-mid marker-start mask mask-type
    mix-blend-mode opacity overflow paint-order shape-rendering stop-color stop-opacity
    stroke stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin
    stroke-miterlimit stroke-opacity stroke-width transform transform-origin
    vector-effect visibility
    """
)
FUNCTIONS: Final = words(
    """
    rgb rgba hsl hsla matrix translate translatex translatey scale scalex scaley rotate
    skewx skewy blur brightness contrast drop-shadow grayscale hue-rotate invert
    opacity saturate sepia
    """
)
# Something else in the same drawing.
INNER_LINK: Final = re.compile(r"url\(\s*(['\"]?)#[^'\"()\s\\]+\1\s*\)", re.IGNORECASE)
ANY_LINK: Final = re.compile(r"url\(", re.IGNORECASE)
# Newer copies from Figma name a color, with the color itself behind the name.
NAMED_VALUE: Final = re.compile(r"var\(\s*--[\w-]+\s*,([^()]*)\)", re.IGNORECASE)
PLAIN: Final = re.compile(r"[\w\s.,%+#()/!-]*", re.ASCII)
# From the start of a word on, or a long word would be read again for each letter.
FUNCTION: Final = re.compile(r"(?<![\w-])([\w-]*)\(", re.ASCII)
SELECTOR: Final = re.compile(
    r"(?:[\w\s.#*,>+~:()-]"
    r"|\[\s*[\w-]+\s*(?:[~|^$*]?=\s*(?:\"[\w\s-]*\"|'[\w\s-]*'|[\w-]+)\s*)?\])+"
)
BRACE: Final = re.compile(r"[{}]")


def checked_value(value: str, ignored: set[Ignored]) -> str | None:
    """Return a value without names for it, or None if it may not stay."""
    value = NAMED_VALUE.sub(r"\1", value).strip()
    rest = INNER_LINK.sub(" ", value)
    if PLAIN.fullmatch(rest) and all(
        name.lower() in FUNCTIONS for name in FUNCTION.findall(rest)
    ):
        return value
    ignored.add(Ignored.LINKS if ANY_LINK.search(rest) else Ignored.RULES)
    return None


def checked_declarations(css: str, ignored: set[Ignored]) -> str:
    """Return what may stay of a `style`, or of what is between the braces of a rule."""
    kept = []
    for declaration in _without_comments(css).split(";"):
        name, _, value = declaration.partition(":")
        look = name.strip().lower()
        if look in LOOK and (checked := checked_value(value, ignored)):
            kept.append(f"{look}:{checked}")
    return ";".join(kept)


def checked_rules(css: str, ignored: set[Ignored]) -> str:
    """Return the rules of a `<style>` that can be used for a picture, written anew."""
    kept = []
    css = _without_comments(css).replace("<!--", " ").replace("-->", " ")
    depth = 0
    selector = ""
    start = 0
    for brace in BRACE.finditer(css):
        if brace.group() == "{":
            depth += 1
            if depth > 1:
                continue
            # `@import …;` has no braces and stands before the next rule.
            *statements, selector = css[start : brace.start()].split(";")
            if any(statement.strip() for statement in statements):
                ignored.add(Ignored.RULES)
            start = brace.end()
        elif depth:
            depth -= 1
            if depth:
                continue
            kept += _checked_rule(selector.strip(), css[start : brace.start()], ignored)
            start = brace.end()
    if css[start:].strip():
        ignored.add(Ignored.RULES)
    return "".join(kept)


def _checked_rule(selector: str, body: str, ignored: set[Ignored]) -> list[str]:
    # Such as `@media`, `@font-face` and `@keyframes`, with all that is in them.
    if not SELECTOR.fullmatch(selector):
        ignored.add(Ignored.RULES)
        return []
    declarations = checked_declarations(body, ignored)
    return [f"{selector}{{{declarations}}}"] if declarations else []


def _without_comments(css: str) -> str:
    """Return CSS without comments. An open one ends with the text."""
    first, *others = css.split("/*")
    return first + "".join(f" {other.partition('*/')[2]}" for other in others)
