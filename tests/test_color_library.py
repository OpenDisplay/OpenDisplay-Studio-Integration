"""Studio only uses a color library that OpenDisplay has loaded and that fits."""

from __future__ import annotations

import sys
from types import ModuleType
from typing import TYPE_CHECKING

import pytest

from custom_components.opendisplay_studio.native_colors import color_library

if TYPE_CHECKING:
    from pathlib import Path

NAME = "epaper_dithering"


@pytest.mark.parametrize(
    ("version", "fits"),
    [
        # The one of Home Assistant's own OpenDisplay, and the edges of what fits.
        ("6.1.1", False),
        ("7.0.1", False),
        ("7.1.0", True),
        ("7.12.3", True),
        ("8.0.0", False),
        # Another thread is still importing it, or it is no release.
        (None, False),
        ("unknown", False),
    ],
)
def test_only_a_fitting_version_is_used(
    monkeypatch: pytest.MonkeyPatch, version: str | None, *, fits: bool
) -> None:
    loaded = ModuleType(NAME)
    if version is not None:
        loaded.__version__ = version  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, NAME, loaded)
    assert color_library() is (loaded if fits else None)


def test_studio_never_loads_the_library_itself(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    # OpenDisplay may install another version later, and would then get this one.
    monkeypatch.delitem(sys.modules, NAME, raising=False)
    monkeypatch.syspath_prepend(tmp_path)
    (tmp_path / f"{NAME}.py").write_text('__version__ = "7.1.0"\n')
    assert color_library() is None
    assert NAME not in sys.modules
