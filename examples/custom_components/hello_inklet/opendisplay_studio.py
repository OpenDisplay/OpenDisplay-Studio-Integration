"""Tell OpenDisplay Studio where the Inklets are. Without Studio nobody reads this."""

from pathlib import Path

from homeassistant.core import HomeAssistant


def async_get_widget_folder(hass: HomeAssistant) -> Path:
    """Return the folder with the packages, one folder for each Inklet."""
    return Path(__file__).parent / "inklets"
