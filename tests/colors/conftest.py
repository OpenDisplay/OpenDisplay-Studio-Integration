"""
Leave these tests out where the library is missing or too old for Studio.

Home Assistant's own OpenDisplay integration pins an older library, and so does the
usual test environment. In a copy of that environment:

    python -m pip install "epaper-dithering>=7.1,<8"
    python -m pytest tests/colors

Where the library does not fit, the second command fails, because it finds no test.
"""

from importlib import metadata


def _library_fits() -> bool:
    try:
        installed = metadata.version("epaper-dithering")
    except metadata.PackageNotFoundError:
        return False
    major, minor = installed.split(".")[:2]
    return (7, 1) <= (int(major), int(minor)) < (8, 0)


collect_ignore_glob = [] if _library_fits() else ["test_*.py"]
