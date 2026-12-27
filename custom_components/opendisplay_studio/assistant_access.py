"""
Whether AI assistants may use Studio, and who may ask through them.

It is off until the user turns it on. Until then nothing of Home Assistant's tools for
assistants is loaded, and no assistant can know of Studio.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Final, NamedTuple

from homeassistant.config_entries import ConfigEntryState
from homeassistant.helpers.importlib import async_import_module

from .assistant_proposals import Proposals
from .const import CONF_ASSISTANTS, DOMAIN, LOGGER
from .private_errors import traceback_without_addresses

if TYPE_CHECKING:
    from collections.abc import Callable

    from homeassistant.config_entries import ConfigEntry
    from homeassistant.core import Context, HomeAssistant

API_MODULE: Final = f"{__package__}.assistant_api"


class Refusal(NamedTuple):
    """Why an assistant gets nothing, as a code and as a sentence for the user."""

    code: str
    message: str


TURNED_OFF: Final = Refusal(
    "turned_off", "AI assistants are turned off for OpenDisplay Studio."
)
NOT_ALLOWED: Final = Refusal(
    "not_allowed", "Only an administrator who is signed in can use OpenDisplay Studio."
)


def is_turned_on(hass: HomeAssistant) -> bool:
    """Return whether the user lets assistants use Studio, and Studio is loaded."""
    entries = hass.config_entries.async_loaded_entries(DOMAIN)
    return any(_wants_assistants(entry) for entry in entries)


async def async_refusal(hass: HomeAssistant, context: Context | None) -> Refusal | None:
    """
    Return why whoever asks gets nothing, or None if nothing is in the way.

    A chat can keep its tools for hours, so each of them asks this each time.
    """
    if not is_turned_on(hass):
        return TURNED_OFF
    if context is None or context.user_id is None:
        return NOT_ALLOWED
    user = await hass.auth.async_get_user(context.user_id)
    # An owner counts as an administrator even when inactive. Home Assistant has some of
    # its own, for the Supervisor and its cloud, and those are no persons.
    if user is None or user.system_generated or not user.is_active:
        return NOT_ALLOWED
    return None if user.is_admin else NOT_ALLOWED


async def async_follow_assistant_switch(
    hass: HomeAssistant, entry: ConfigEntry
) -> None:
    """Offer the tools while the switch is on, until an unload of the entry begins."""
    offer = _Offer(hass, entry)
    # What is given to `async_on_unload` is not called after an unload that failed.
    entry.async_on_unload(entry.async_on_state_change(offer.end_unless_loaded))
    entry.async_on_unload(entry.add_update_listener(offer.async_update))
    await offer.async_update(hass, entry)


def _wants_assistants(entry: ConfigEntry) -> bool:
    return entry.options.get(CONF_ASSISTANTS) is True


class _Offer:
    """The tools of one loaded entry, registered with Home Assistant or not."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self._hass = hass
        self._entry = entry
        self._has_ended = False
        self._unregister: Callable[[], None] | None = None

    async def async_update(self, _hass: HomeAssistant, _entry: ConfigEntry) -> None:
        """Register or unregister, as the switch says now."""
        if not _wants_assistants(self._entry):
            self._withdraw()
            return
        try:
            module = await async_import_module(self._hass, API_MODULE)
            # The user may have turned it off again, or unloaded Studio.
            is_wanted = _wants_assistants(self._entry) and not self._has_ended
            if is_wanted and self._unregister is None:
                self._unregister = module.async_register(self._hass)
        except Exception as err:  # noqa: BLE001
            # The displays must go on, whatever Home Assistant changed in its tools.
            details = traceback_without_addresses(err)
            LOGGER.error("Could not offer the tools for AI assistants:\n%s", details)

    def end_unless_loaded(self) -> None:
        """Unregister for good when an unload begins, however it ends."""
        if self._entry.state is not ConfigEntryState.LOADED:
            self._has_ended = True
            self._withdraw()

    def _withdraw(self) -> None:
        # Another object, so that a call that has begun before does not add to it.
        listeners = self._hass.data[DOMAIN].proposals.listeners
        self._hass.data[DOMAIN].proposals = Proposals(listeners)
        listeners.tell()
        unregister, self._unregister = self._unregister, None
        if unregister is not None:
            unregister()
