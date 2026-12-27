"""
Print what pytest runs in one of the two jobs that share the test suite.

The first job runs the paths below, which take about half of the time. The second one
runs the whole suite except these paths, so each file that pytest finds under `tests/`
runs in exactly one of them. To balance the jobs again, move paths here only.
"""

from __future__ import annotations

import argparse
from typing import Final

FIRST_PART: Final = (
    "tests/widgets",
    "tests/test_armed_rules.py",
    "tests/test_devkit_check.py",
    "tests/test_limited_rules.py",
    "tests/test_list_busy.py",
    "tests/test_list_steps.py",
    "tests/test_list_turns.py",
)


def pytest_arguments(part: int) -> list[str]:
    """Return the arguments that select part 1 or 2 of the suite."""
    if part == 1:
        return list(FIRST_PART)
    return [f"--ignore={path}" for path in FIRST_PART]


def main(arguments: list[str] | None = None) -> None:
    """Print the arguments for the part named on the command line."""
    parser = argparse.ArgumentParser(prog="integration.suite_parts")
    parser.add_argument("part", type=int, choices=(1, 2))
    print(*pytest_arguments(parser.parse_args(arguments).part))  # noqa: T201


if __name__ == "__main__":
    main()
