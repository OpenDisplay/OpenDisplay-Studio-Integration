"""
Leave these tests out where the library is missing or too old for Studio.

Home Assistant's own OpenDisplay integration pins an older library, and so does the
usual test environment. In a copy of that environment:

    python -m pip install -r requirements_colors.txt
    python -m pytest tests/colors

Where the library does not fit, the second command fails, because it finds no test.
"""

from importlib import import_module, metadata

import pytest

from custom_components.opendisplay_studio.native_colors import is_fitting_version


def _library_fits() -> bool:
    try:
        return is_fitting_version(metadata.version("epaper-dithering"))
    except metadata.PackageNotFoundError:
        return False


collect_ignore_glob = [] if _library_fits() else ["test_*.py"]


@pytest.fixture(autouse=True)
def color_library_of_opendisplay() -> None:
    """Load the library in place of OpenDisplay."""
    import_module("epaper_dithering")
