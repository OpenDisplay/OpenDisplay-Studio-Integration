"""
Reads and writes YAML for assistants, as the editor reads that of a user.

`frontend-src/src/dashboard-yaml.ts` is the other reader. Both are tested with the cases
in `tests/fixtures/dashboard_yaml.json`. This one refuses a little more, such as a tab
after a value. What both read has the same values, but for a few rare texts, such as
the last empty lines of a block of lines. The validators check what comes out.
"""

from __future__ import annotations

import re
from contextlib import suppress
from typing import TYPE_CHECKING, Any, Final

import yaml  # type: ignore[import-untyped]

if TYPE_CHECKING:
    from collections.abc import Iterator

MAX_TEXT: Final = 64 * 1024
# Lists and objects in each other. The deepest dashboard needs about half of it.
MAX_NESTING: Final = 50

# What YAML 1.2 takes for something else than text.
_WORDS: Final[dict[str, bool | None]] = {
    **dict.fromkeys(("", "~", "null", "Null", "NULL")),
    **dict.fromkeys(("true", "True", "TRUE"), True),
    **dict.fromkeys(("false", "False", "FALSE"), False),
}
_NUMBER: Final = re.compile(
    r"[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)(?:[eE][-+]?[0-9]+)?|0o[0-7]+"
    r"|0x[0-9a-fA-F]+|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN)"
)
# From here on the browser cannot tell each whole number from the next.
_FIRST_INEXACT: Final = 2**53
# Control characters, the other ends of a line, the byte order mark and half characters.
# The readers disagree on some of them.
_HIDDEN_CHARACTER: Final = re.compile(
    r"[^\t\n\r -~\u00a0-\u2027\u202a-\ud7ff\ue000-\ufefe\uff00-\ufffd"
    r"\U00010000-\U0010ffff]|\r(?!\n)"
)
_REASONS: Final = {
    "tooLarge": f"This text has more than {MAX_TEXT} characters.",
    "invalid": "This is not valid YAML. Put a text with special characters in quotes.",
    "otherVersion": "This is not YAML 1.2.",
    "severalDocuments": "Write only one YAML document.",
    "tooDeep": "This is nested too deeply.",
    "tag": "Leave out the tag (!).",
    "reference": "Repeat the value instead of using & and *.",
    "keyIsNotText": "A name has to be a text. Put it in quotes, also a template.",
    "repeatedKey": "This name is there twice.",
}


class YamlReadError(Exception):
    """A text is refused. Nothing of it is quoted here, because it can be private."""

    def __init__(self, code: str, line: int | None = None) -> None:
        """Keep the reason, and the line it is on if there is one."""
        super().__init__(f"{f'Line {line}: ' if line else ''}{_REASONS[code]}")
        self.code = code
        self.line = line


class _Loader(yaml.SafeLoader):
    """Splits a text into events."""

    def check_key(self) -> bool:
        """Return whether a `?` is a sign. In YAML 1.1 it always is inside `{}`."""
        return self.peek(1) in "\0 \r\n"


class _Dumper(yaml.SafeDumper):
    """Writes for `read_yaml` and for the loader of PyYAML."""


def _text_node(dumper: _Dumper, text: str) -> yaml.ScalarNode:
    """Put a text in quotes that only `read_yaml` takes for something else."""
    is_other = _NUMBER.fullmatch(text) or _HIDDEN_CHARACTER.search(text)
    style = '"' if is_other else None
    return dumper.represent_scalar("tag:yaml.org,2002:str", text, style=style)


_Dumper.add_representer(str, _text_node)


def write_yaml(value: Any) -> str:
    """Return a YAML text from which `read_yaml` gets the same values."""
    text: str = yaml.dump(value, Dumper=_Dumper, allow_unicode=True, sort_keys=False)
    return text


def read_yaml(text: str) -> Any:
    """Return the values in a YAML text, or raise `YamlReadError`."""
    if len(text) > MAX_TEXT:
        raise YamlReadError("tooLarge")
    if hidden := _HIDDEN_CHARACTER.search(text):
        raise YamlReadError("invalid", text.count("\n", 0, hidden.start()) + 1)
    # The events come one by one, so nothing is built of what follows a refusal.
    # Without a last line end, a block of lines would lose its own.
    events = yaml.parse(text.removesuffix("\n") + "\n", Loader=_Loader)
    try:
        return _document(events)
    except yaml.MarkedYAMLError as err:
        # An open quote is only noticed at the end of the text.
        is_quote = "quoted" in (err.context or "")
        mark = err.context_mark if is_quote else err.problem_mark
        line = min(mark.line, text.count("\n")) + 1
    except ValueError:
        # Such as an escape for a character that does not exist.
        line = None
    # After the handler, because an error that is raised in it keeps the text.
    raise YamlReadError("invalid", line)


def _document(events: Iterator[Any]) -> Any:
    _, start = next(events), next(events)
    if isinstance(start, yaml.StreamEndEvent):
        return None
    if start.version not in {None, (1, 2)}:
        raise YamlReadError("otherVersion")
    value = _value(next(events), events, 0)
    _, end = next(events), next(events)
    if not isinstance(end, yaml.StreamEndEvent):
        raise YamlReadError("severalDocuments")
    return value


def _value(event: Any, events: Iterator[Any], depth: int) -> Any:
    line = event.start_mark.line + 1
    if event.anchor is not None:
        raise YamlReadError("reference", line)
    if event.tag is not None:
        raise YamlReadError("tag", line)
    if isinstance(event, yaml.ScalarEvent):
        # Two escapes can stand for one character, as in JSON.
        text = event.value.encode("utf-16", "surrogatepass").decode("utf-16")
        return text if event.style else _plain(text, line)
    if depth == MAX_NESTING:
        raise YamlReadError("tooDeep", line)
    if isinstance(event, yaml.MappingStartEvent):
        return _mapping(events, depth + 1)
    return [_value(entry, events, depth + 1) for entry in _entries(events)]


def _entries(events: Iterator[Any]) -> Iterator[Any]:
    """Give the first event of each entry, up to the end of the list or object."""
    while not isinstance(event := next(events), yaml.CollectionEndEvent):
        yield event


def _mapping(events: Iterator[Any], depth: int) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key in _entries(events):
        name = _value(key, events, depth)
        if not isinstance(name, str):
            raise YamlReadError("keyIsNotText", key.start_mark.line + 1)
        if name in result:
            raise YamlReadError("repeatedKey", key.start_mark.line + 1)
        result[name] = _value(next(events), events, depth)
    return result


def _plain(text: str, line: int) -> Any:
    """Return the value of a text without quotes. As in the browser, 5.0 is 5."""
    if text in _WORDS:
        return _WORDS[text]
    if not _NUMBER.fullmatch(text):
        return text
    with suppress(OverflowError, ValueError):
        number = float(int(text, 0) if text[1:2] in {"o", "x"} else text)
        whole = int(number)
        return whole if whole == number and abs(whole) < _FIRST_INEXACT else number
    # JSON has no infinite number either.
    raise YamlReadError("invalid", line)
