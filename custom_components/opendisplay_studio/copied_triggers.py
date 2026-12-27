"""The triggers of a rule on another display, which has buttons of its own."""

from __future__ import annotations

import json
import re
from typing import TYPE_CHECKING, Any, NamedTuple, Self

from homeassistant.core import valid_entity_id

from .display_buttons import event_entities

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    type Triggers = list[dict[str, Any]]


class ButtonPairs(NamedTuple):
    """The buttons and touch areas that two displays have in common."""

    pairs: dict[str, str]
    # Finds the first display and its buttons, but not as a part of another ID.
    source: re.Pattern[str]

    @classmethod
    def of(cls, hass: HomeAssistant, source_id: str, target_id: str) -> Self:
        """Pair them. One that is disabled never fires, so it takes no place."""
        buttons, others = [event_entities(hass, one) for one in (source_id, target_id)]
        pairs = {
            one.entity_id: others[key].entity_id
            for key, one in buttons.items()
            if key in others and not others[key].disabled
        }
        own = (name for one in buttons.values() for name in (one.entity_id, one.id))
        either = "|".join(map(re.escape, (source_id, *own)))
        return cls(pairs, re.compile(rf"\b(?:{either})\b", re.IGNORECASE))

    def copied(self, triggers: Triggers) -> tuple[Triggers, dict[str, str]]:
        """
        Put the button of the other display wherever only entity IDs stand.

        Also returns what was replaced. What a template names stays, and so does the
        display itself or the ID of a button in the registry.
        """
        replaced: dict[str, str] = {}

        def copy_ids(text: str) -> str:
            # Home Assistant takes an ID in any case, and several with commas.
            ids = [one.strip().lower() for one in text.split(",")]
            found = {one: self.pairs[one] for one in ids if one in self.pairs}
            if not found or not all(map(valid_entity_id, ids)):
                return text
            replaced.update(found)
            # The others keep their case, and all of them their spaces.
            return re.sub(
                r"[^,\s]+", lambda one: found.get(one[0].lower(), one[0]), text
            )

        def copy(value: Any) -> Any:
            if isinstance(value, dict):
                # The name of a touch area can look like the ID of an entity.
                return {
                    key: one if key == "event_type" else copy(one)
                    for key, one in value.items()
                }
            if isinstance(value, list):
                return [copy(one) for one in value]
            return copy_ids(value) if isinstance(value, str) else value

        return copy(triggers), replaced

    def names_source(self, triggers: Triggers) -> bool:
        """Return whether something names the first display or one of its buttons."""
        text = json.dumps(json.loads(json.dumps(triggers), object_hook=_without_names))
        return self.source.search(text) is not None


def _without_names(part: dict[str, Any]) -> dict[str, Any]:
    """Leave out the touch areas of a trigger, which are names and no entities."""
    return (
        {**part, "options": None} if part.get("trigger") == "event.received" else part
    )
