"""Bring a short message to one display, and try again if that fails."""

from __future__ import annotations

from typing import TYPE_CHECKING, override

from homeassistant.util import dt as dt_util

from .devices import display_size
from .display_refresher import DisplayRefresher
from .message_picture import async_draw_message
from .send_checks import known_name, refusal
from .sending import async_send_picture

if TYPE_CHECKING:
    from collections.abc import Callable

    from homeassistant.core import HomeAssistant

    from .kept_pictures import KeptPicture
    from .send_history import Cause
    from .sending import Outcome, SendRequest
    from .what_runs import Message


class MessageRefresher(DisplayRefresher):
    """
    Sends a message when `RunningRules` asks for it, and never again by itself.

    It differs from a dashboard only in what is drawn: nothing in it can change.
    """

    def __init__(
        self,
        hass: HomeAssistant,
        device_id: str,
        message: Message,
        cause: Cause,
        tell: Callable[[], None],
    ) -> None:
        """Take a message that still has its text."""
        if message.text is None:
            raise ValueError("a message without its text")
        super().__init__(hass, device_id, message.id, cause, tell)
        self._text = message.text

    @override
    def _current_version(self) -> tuple[object, object]:
        return (None, None)

    @override
    def draw_anew(self, cause: Cause) -> None:
        """Leave a message as it is. The next attempt has the settings of then."""

    @override
    def _check(self) -> None:
        if display_size(self._hass, self._device_id) is None:
            name = known_name(self._hass, self._device_id)
            raise refusal("display_unavailable", display=name)

    @override
    async def _async_outcome(self, request: SendRequest) -> Outcome:
        begun_at = dt_util.utcnow()

        async def draw() -> KeptPicture:
            return await async_draw_message(self._hass, self._device_id, self._text)

        sent = await async_send_picture(
            self._hass,
            self._device_id,
            draw,
            request,
            {"id": self._dashboard_id, "name": ""},
            target_id=self._dashboard_id,
        )
        outcome = sent.outcomes[self._device_id]
        if self._is_shown(outcome):
            self._state.note_sent(begun_at, None)
            self._note_shown(outcome)
        return outcome
