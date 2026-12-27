"""
Keep only what is known to be harmless of an SVG drawing that somebody pasted.

What is not on the lists here is left out, with everything in it. A drawing is cleaned
when it is pasted and again before it is drawn, because it can also come from a file.
The second time changes nothing.

How long it takes to draw is still unknown. The shapes are counted as often as the
elements refer to them. What a rule in `<style>` refers to, a marker at each corner,
opacity and dashes are not counted. There, the drawing itself is limited in its time and
its memory.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Final, NamedTuple
from xml.parsers import expat
from xml.sax.saxutils import escape, quoteattr

from .svg_styles import (
    INNER_LINK,
    LOOK,
    Ignored,
    checked_declarations,
    checked_rules,
    checked_value,
    words,
)

SVG: Final = "http://www.w3.org/2000/svg"
OLD_LINK: Final = "http://www.w3.org/1999/xlink href"
# The conditions for an alternative that a drawing program can fulfil.
FEATURES: Final = "http://www.w3.org/TR/SVG11/feature#"

# In bytes, before and after the cleaning.
MAX_LENGTH: Final = 100_000
# With those that an element refers to, and as deep as that makes them.
MAX_SHAPES: Final = 2000
MAX_DEPTH: Final = 32
MAX_EFFECTS: Final = 50
# How long a side may be, and how many times as long as the other one.
MIN_SIDE: Final = 0.001
MAX_SIDE: Final = 1_000_000
MAX_PROPORTION: Final = 1000

SHAPES: Final = words("path rect circle ellipse line polyline polygon")
EFFECTS: Final = words("filter clipPath mask pattern marker")
ELEMENTS: Final = (
    SHAPES
    | EFFECTS
    | words(
        """
        svg g defs symbol use switch style linearGradient radialGradient stop
        feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix
        feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA
        feFuncB feFuncG feFuncR feGaussianBlur feMerge feMergeNode feMorphology feOffset
        fePointLight feSpecularLighting feSpotLight feTile feTurbulence
        """
    )
)
# What is in them is only drawn where something refers to it.
DEFINITIONS: Final = EFFECTS | words("defs symbol")
# What a drawing says about itself. Nobody misses it in the picture.
UNSEEN: Final = words("title desc metadata")
LEFT_OUT: Final = (
    dict.fromkeys(words("text flowRoot font font-face"), Ignored.TEXT)
    | dict.fromkeys(words("image feImage"), Ignored.PICTURES)
    | dict.fromkeys(words("script foreignObject"), Ignored.SCRIPTS)
    | dict.fromkeys(
        words("animate animateColor animateMotion animateTransform set"),
        Ignored.ANIMATION,
    )
)
NAMES: Final = words("id class")
ATTRIBUTES: Final = LOOK | words(
    """
    x y x1 x2 y1 y2 cx cy r rx ry fx fy fr d points pathLength width height viewBox
    preserveAspectRatio offset gradientUnits gradientTransform spreadMethod
    clipPathUnits maskUnits maskContentUnits patternUnits patternContentUnits
    patternTransform markerWidth markerHeight markerUnits refX refY orient
    systemLanguage filterUnits primitiveUnits in in2 result mode type values tableValues
    slope intercept amplitude exponent operator k1 k2 k3 k4 order kernelMatrix divisor
    bias targetX targetY edgeMode kernelUnitLength preserveAlpha surfaceScale
    diffuseConstant specularConstant specularExponent limitingConeAngle azimuth
    elevation z pointsAtX pointsAtY pointsAtZ dx dy stdDeviation radius scale
    xChannelSelector yChannelSelector baseFrequency numOctaves seed stitchTiles
    """
)

# Its digits can be read in one way only, or a long row of them would take minutes.
NUMBER: Final = r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?"
VIEW_BOX: Final = re.compile(rf"{NUMBER}(?:(?:\s+|\s*,\s*){NUMBER}){{3}}")
LENGTH: Final = re.compile(rf"({NUMBER})(px|pt|pc|mm|cm|in|)", re.IGNORECASE)
PIXELS_IN: Final = {
    "": 1,
    "px": 1,
    "pt": 96 / 72,
    "pc": 16,
    "mm": 96 / 25.4,
    "cm": 96 / 2.54,
    "in": 96,
}

type Size = tuple[float, float]


class Refusal(StrEnum):
    """Why a drawing cannot be used. The panel has a sentence for each one."""

    TOO_LONG = "too_long"
    BROKEN = "broken"
    NOT_SVG = "not_svg"
    OWN_ENTITIES = "own_entities"
    # Also when something in it repeats itself.
    TOO_DEEP = "too_deep"
    TOO_MANY_SHAPES = "too_many_shapes"
    TOO_MANY_EFFECTS = "too_many_effects"
    NO_SIZE = "no_size"
    NOTHING_TO_DRAW = "nothing_to_draw"


class SvgRefusedError(Exception):
    """A drawing cannot be used."""

    def __init__(self, reason: str) -> None:
        """Keep the reason, which is one of `Refusal`."""
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True, slots=True)
class CleanSvg:
    """A drawing that may be drawn."""

    text: str
    # In pixels, as the drawing asks for. Its proportions are those of what is drawn.
    size: Size
    # What was left out, in the order of `Ignored`.
    ignored: tuple[Ignored, ...]


def cleaned_svg(text: str) -> CleanSvg:
    """
    Return what may be drawn of a pasted text, or raise `SvgRefusedError`.

    It takes some milliseconds, and more on a small computer: call it from a thread.
    """
    try:
        content = text.removeprefix("\ufeff").strip().encode()
    except UnicodeEncodeError:
        raise SvgRefusedError(Refusal.BROKEN) from None
    if len(content) > MAX_LENGTH:
        raise SvgRefusedError(Refusal.TOO_LONG)
    cleaning = _Cleaning()
    cleaning.read(content)
    clean = "".join(cleaning.written)
    # It can be longer than before. It must pass once more when it is drawn.
    if len(clean.encode()) > MAX_LENGTH:
        raise SvgRefusedError(Refusal.TOO_LONG)
    ignored = tuple(kind for kind in Ignored if kind in cleaning.ignored)
    return CleanSvg(clean, cleaning.size, ignored)


class _Extent(NamedTuple):
    """What an element holds, with what it refers to."""

    shapes: int
    depth: int
    # Whether one of the shapes is seen, and not only defined.
    is_drawn: bool


@dataclass(slots=True)
class _Node:
    """An element that stays, as far as it is needed for counting."""

    tag: str
    # Where its start is in what is written.
    position: int
    # The names of what it refers to.
    links: list[str]
    children: list[_Node] = field(default_factory=list)
    extent: _Extent | None = None


class _Cleaning:
    """Reads one drawing and writes what may stay."""

    def __init__(self) -> None:
        self.written: list[str] = []
        self.ignored: set[Ignored] = set()
        self.size: Size = (0, 0)
        self._namespace = ""
        self._root: _Node | None = None
        self._open: list[_Node] = []
        self._by_id: dict[str, _Node] = {}
        self._effects = 0
        # How many elements are open that are left out, one in another.
        self._left_out = 0
        self._rules: list[str] = []

    def read(self, content: bytes) -> None:
        # The encoding that the text names was that of a file.
        parser = expat.ParserCreate("utf-8", " ")
        parser.buffer_text = True
        parser.StartDoctypeDeclHandler = self._on_document_type
        parser.StartElementHandler = self._on_start
        parser.EndElementHandler = self._on_end
        parser.CharacterDataHandler = self._on_text
        try:
            parser.Parse(content, True)  # noqa: FBT003 - it takes no names
        except expat.ExpatError:
            raise SvgRefusedError(Refusal.BROKEN) from None
        if self._root is None:
            raise SvgRefusedError(Refusal.BROKEN)
        if not self._measured(self._root, 1).is_drawn:
            raise SvgRefusedError(Refusal.NOTHING_TO_DRAW)

    def _on_document_type(
        self, _name: str, _system: str | None, _public: str | None, has_own: int
    ) -> None:
        """Allow the line that older editors write; what it names is not loaded."""
        if has_own:
            raise SvgRefusedError(Refusal.OWN_ENTITIES)

    def _on_start(self, name: str, attributes: dict[str, str]) -> None:
        namespace, _, tag = name.rpartition(" ")
        if self._root is None:
            # An icon that is copied out of a web page has no namespace.
            if tag != "svg" or namespace not in {SVG, ""}:
                raise SvgRefusedError(Refusal.NOT_SVG)
            self._namespace = namespace
        if self._left_out or not self._stays(namespace, tag, attributes):
            self._left_out += 1
            return
        kept = self._checked_attributes(attributes)
        links = [name for _, name in INNER_LINK.findall(" ".join(kept.values()))]
        links.append(kept.get("href", "").removeprefix("#"))
        # An `a` is a link around a part of the drawing.
        node = _Node("g" if tag == "a" else tag, len(self.written), links)
        self._add(node, kept)
        if node.tag == "style":
            kept = {}
        shown = "".join(f" {key}={quoteattr(value)}" for key, value in kept.items())
        self.written.append(f"<{node.tag}{shown}>")

    def _stays(self, namespace: str, tag: str, attributes: dict[str, str]) -> bool:
        if namespace != self._namespace:
            # Mostly the notes of an editor.
            if tag == "script":
                self.ignored.add(Ignored.SCRIPTS)
            return False
        if tag == "style" and attributes.get("media", "all") not in {"all", "screen"}:
            self.ignored.add(Ignored.RULES)
            return False
        is_for_all = "requiredExtensions" not in attributes and attributes.get(
            "requiredFeatures", FEATURES
        ).startswith(FEATURES)
        if is_for_all and (tag in ELEMENTS or tag == "a"):
            return True
        if tag not in UNSEEN:
            self.ignored.add(LEFT_OUT.get(tag, Ignored.OTHER))
        return False

    def _checked_attributes(self, attributes: dict[str, str]) -> dict[str, str]:
        kept = {}
        for name, value in attributes.items():
            key = "href" if name == OLD_LINK and "href" not in attributes else name
            if key == "href":
                link = value.strip()
                if link.startswith("#"):
                    kept[key] = link
                elif link:
                    self.ignored.add(Ignored.LINKS)
            elif key in NAMES:
                kept[key] = value
            elif key == "style":
                kept[key] = checked_declarations(value, self.ignored)
            elif key in ATTRIBUTES:
                checked = checked_value(value, self.ignored)
                if checked is not None:
                    kept[key] = checked
            elif key.startswith("on"):
                self.ignored.add(Ignored.SCRIPTS)
        return kept

    def _add(self, node: _Node, attributes: dict[str, str]) -> None:
        """Put an element into the drawing, and change what its place asks for."""
        if self._root is None:
            self._root = node
            self._set_size(attributes)
        else:
            self._open[-1].children.append(node)
        self._open.append(node)
        name = attributes.get("id")
        if name in self._by_id:
            # Two with one name: nobody could tell which one `use` repeats.
            del attributes["id"]
        elif name:
            self._by_id[name] = node
        if node.tag in EFFECTS:
            self._effects += 1
            if self._effects > MAX_EFFECTS:
                raise SvgRefusedError(Refusal.TOO_MANY_EFFECTS)

    def _set_size(self, attributes: dict[str, str]) -> None:
        """Give the drawing a size in pixels, with the proportions of its content."""
        width = _pixels(attributes.pop("width", ""))
        height = _pixels(attributes.pop("height", ""))
        box = _numbers(attributes.get("viewBox", ""))
        if not box and width and height:
            box = [0.0, 0.0, width, height]
        if not box or not _is_drawable(box[2], box[3]):
            raise SvgRefusedError(Refusal.NO_SIZE)
        across, down = box[2:]
        # The height always follows from the width, so that it stays the same next time.
        for wanted in (width, height and height * across / down):
            if wanted == across:
                break  # Dividing and multiplying could change the last digit.
            if wanted and _is_drawable(wanted, wanted * down / across):
                across, down = wanted, wanted * down / across
                break
        self.size = (across, down)
        attributes["viewBox"] = " ".join(map(repr, box))
        attributes["width"], attributes["height"] = map(repr, self.size)
        attributes["xmlns"] = SVG

    def _on_end(self, _name: str) -> None:
        if self._left_out:
            self._left_out -= 1
            return
        node = self._open.pop()
        if node.tag == "style":
            rules = checked_rules("".join(self._rules), self.ignored)
            self.written.append(escape(rules))
            self._rules = []
        if len(self.written) == node.position + 1:
            # Nothing is in it. The short form keeps a drawing below the limit.
            self.written[-1] = self.written[-1].removesuffix(">") + "/>"
        else:
            self.written.append(f"</{node.tag}>")

    def _on_text(self, text: str) -> None:
        if not self._left_out and self._open and self._open[-1].tag == "style":
            self._rules.append(text)

    def _measured(self, node: _Node, depth: int) -> _Extent:
        """
        Return what an element holds. One that repeats itself gets too deep.

        Each element is only looked at once.
        """
        if depth > MAX_DEPTH:
            raise SvgRefusedError(Refusal.TOO_DEEP)
        if node.extent is None:
            children = [(c, self._measured(c, depth + 1)) for c in node.children]
            named = [self._by_id[name] for name in node.links if name in self._by_id]
            others = [(other, self._measured(other, depth + 1)) for other in named]
            is_shape = node.tag in SHAPES
            # What is only defined here counts where something refers to it.
            seen = [
                extent for child, extent in children if child.tag not in DEFINITIONS
            ]
            repeated = [
                extent
                for other, extent in others
                if node.tag == "use" and other.tag not in DEFINITIONS - {"symbol"}
            ]
            node.extent = _Extent(
                is_shape + sum(e.shapes for e in [*seen, *(e for _, e in others)]),
                1 + max((e.depth for _, e in [*children, *others]), default=0),
                is_shape or any(extent.is_drawn for extent in [*seen, *repeated]),
            )
        if node.extent.shapes > MAX_SHAPES:
            raise SvgRefusedError(Refusal.TOO_MANY_SHAPES)
        if depth - 1 + node.extent.depth > MAX_DEPTH:
            raise SvgRefusedError(Refusal.TOO_DEEP)
        return node.extent


def _pixels(length: str) -> float | None:
    """Return a length in pixels, or None if it depends on something else."""
    read = LENGTH.fullmatch(length.strip())
    if read is None:
        return None
    pixels = float(read[1]) * PIXELS_IN[read[2].lower()]
    return pixels if _is_drawable(pixels, pixels) else None


def _numbers(view_box: str) -> list[float]:
    if not VIEW_BOX.fullmatch(view_box.strip()):
        return []
    numbers = [float(number) for number in re.findall(NUMBER, view_box)]
    return numbers if all(abs(number) <= MAX_SIDE for number in numbers) else []


def _is_drawable(width: float, height: float) -> bool:
    """Whether a size is neither endless nor nearly nothing, and no line."""
    shorter, longer = sorted((width, height))
    return shorter >= MIN_SIDE and longer <= min(MAX_SIDE, shorter * MAX_PROPORTION)
