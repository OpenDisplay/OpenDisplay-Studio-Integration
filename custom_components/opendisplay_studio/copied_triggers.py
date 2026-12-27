"""The triggers of a rule on another display, which has buttons of its own."""

from __future__ import annotations

import json
import re
from typing import TYPE_CHECKING, Any, NamedTuple

from homeassistant.helpers import entity_registry as er

from .devices import OPENDISPLAY_DOMAIN

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    type Triggers = list[dict[str, Any]]


class CopiedTriggers(NamedTuple):
    """The triggers for another display, and what became of the buttons in them."""

    triggers: Triggers
    # The entity ID of each button that was replaced, and the one in its place.
    replaced: dict[str, str]
    # Whether something still names the first display or one of its buttons.
    names_source: bool


def copied_triggers(
    hass: HomeAssistant, triggers: Triggers, source_id: str, target_id: str
) -> CopiedTriggers:
    """
    Put the same button of the other display wherever the entity ID of one stands alone.

    What a template names stays, and so does the display itself or the ID of a button in
    the registry. A button that is disabled never fires, so it takes no place.
    """
    buttons = _buttons(hass, source_id)
    others = _buttons(hass, target_id)
    pairs = {
        button.entity_id: others[key].entity_id
        for key, button in buttons.items()
        if key in others and not others[key].disabled
    }
    replaced: dict[str, str] = {}

    def copied(value: Any) -> Any:
        if isinstance(value, dict):
            return {key: copied(one) for key, one in value.items()}
        if isinstance(value, list):
            return [copied(one) for one in value]
        if not isinstance(value, str) or value not in pairs:
            return value
        return replaced.setdefault(value, pairs[value])

    new = copied(triggers)
    own = (name for one in buttons.values() for name in (one.entity_id, one.id))
    either = "|".join(map(re.escape, (source_id, *own)))
    # An ID can be a part of another one.
    left = re.search(rf"\b(?:{either})\b", json.dumps(new))
    return CopiedTriggers(new, replaced, left is not None)


def _buttons(hass: HomeAssistant, device_id: str) -> dict[str, er.RegistryEntry]:
    """
    Return the buttons and touch areas of a display by what tells them apart there.

    Both OpenDisplay integrations put that after the address, as in `button_0_1`.
    """
    entries = er.async_entries_for_device(
        er.async_get(hass), device_id, include_disabled_entities=True
    )
    return {
        entry.unique_id.rpartition("-")[2]: entry
        for entry in entries
        if entry.platform == OPENDISPLAY_DOMAIN and entry.domain == "event"
    }
