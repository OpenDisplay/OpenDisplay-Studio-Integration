"""The YAML of an assistant is read as the editor reads that of a user, and safely."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
import yaml

from custom_components.opendisplay_studio.assistant_yaml import (
    MAX_NESTING,
    MAX_TEXT,
    YamlReadError,
    read_yaml,
    write_yaml,
)

from .test_dashboard_file_versions import stored_file

FIXTURES = Path(__file__).parent / "fixtures"
# `dashboard-yaml.test.ts` reads the same cases.
CASES: dict[str, list[dict[str, Any]]] = json.loads(
    (FIXTURES / "dashboard_yaml.json").read_text(encoding="utf-8")
)
FILES = sorted((FIXTURES / "dashboard_files").glob("*.yaml"))


def refusal(text: str) -> YamlReadError:
    with pytest.raises(YamlReadError) as error:
        read_yaml(text)
    # What is around the error can get into a log with it.
    assert error.value.__cause__ is None
    assert error.value.__context__ is None
    return error.value


@pytest.mark.parametrize("case", CASES["read"], ids=lambda case: repr(case["yaml"]))
def test_a_text_is_read_as_in_the_browser(case: dict[str, Any]) -> None:
    value = read_yaml(case["yaml"])

    assert value == case["value"]
    # Python takes True for 1 and 5.0 for 5, but the validators do not.
    assert json.dumps(value) == json.dumps(case["value"])


@pytest.mark.parametrize("path", FILES, ids=lambda path: path.stem)
def test_a_dashboard_file_is_read_as_its_json(path: Path) -> None:
    assert read_yaml(path.read_text(encoding="utf-8")) == stored_file(path.stem)


@pytest.mark.parametrize("case", CASES["refused"], ids=lambda case: repr(case["yaml"]))
def test_a_text_is_refused_as_in_the_browser(case: dict[str, Any]) -> None:
    error = refusal(case["yaml"])

    assert (error.code, error.line) == (case["reason"], case.get("line"))


@pytest.mark.parametrize(
    "text",
    [
        "a: 1\nsecret\u2028: 2",
        "a: 1\nsecret: \ud800",
        "a: 1\nb: secret\rc: 2",
        "a: 1\nb: -.inf",
        "a: 1\nb: .nan",
        "a: 1\nb: 1e999",
        f"a: 1\nb: 0x{'f' * 300}",
        "a: 1\nb: {?secret: 1}",
        "a: 1\n'secret",
    ],
)
def test_what_only_one_reader_knows_is_refused_without_a_part_of_it(text: str) -> None:
    error = refusal(text)

    assert (error.code, error.line) == ("invalid", 2)
    assert "secret" not in str(error)


def test_a_name_for_a_reference_is_refused_even_if_nothing_uses_it() -> None:
    error = refusal("a: 1\nb: &secret 2")

    assert (error.code, error.line) == ("reference", 2)
    assert "secret" not in str(error)


@pytest.mark.parametrize(
    "text",
    [r'a: "\ud800"', r'a: "\Uffffffff"', f"%YAML 1.{'2' * 5000}\n---\na: 1"],
    ids=["half a character", "no character", "a version with 5,000 digits"],
)
def test_a_number_that_python_cannot_use_is_refused(text: str) -> None:
    assert refusal(text).code == "invalid"


@pytest.mark.parametrize("opening", ["[", "- ", "? ", "{a: "])
def test_a_text_that_is_nested_too_deeply_is_refused(opening: str) -> None:
    # The parser would need an hour for all of it, or more levels than Python has.
    assert refusal(opening * (MAX_TEXT // len(opening))).code == "tooDeep"


def test_the_deepest_text_that_is_read_has_exactly_the_limit() -> None:
    assert read_yaml("[" * MAX_NESTING + "]" * MAX_NESTING)
    assert refusal("[" * (MAX_NESTING + 1) + "]" * (MAX_NESTING + 1)).code == "tooDeep"


def test_a_long_text_is_refused_before_it_is_read() -> None:
    assert read_yaml("a" * MAX_TEXT) == "a" * MAX_TEXT
    assert refusal("*" + "a" * MAX_TEXT).code == "tooLarge"


@pytest.mark.parametrize("case", CASES["read"], ids=lambda case: repr(case["yaml"]))
def test_what_an_assistant_gets_can_be_read_again(case: dict[str, Any]) -> None:
    # Each case also as a text, because many look like something else without quotes.
    value = [case["value"], case["yaml"], {case["yaml"]: "a: null\nb " * 20}]

    written = write_yaml(value)

    assert read_yaml(written) == value
    assert yaml.safe_load(written) == value


@pytest.mark.parametrize("text", ["1e5", "0o17", "-1E3", "on", "a\u2028b", "a\r\nb"])
def test_a_text_stays_a_text(text: str) -> None:
    assert read_yaml(write_yaml(text)) == text
