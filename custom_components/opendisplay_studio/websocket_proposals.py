"""
The WebSocket commands with which the user reviews what AI assistants propose.

None of them saves. The panel puts the result of a review in the open dashboard, where
it is unsaved work like any other.
"""

from __future__ import annotations

from functools import partial
from typing import TYPE_CHECKING, Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

from .const import DOMAIN
from .proposal_review import review
from .validation import DashboardValidationError
from .websocket_files import async_checked_file

if TYPE_CHECKING:
    from .assistant_proposals import Proposal, Proposals


def _proposals(hass: HomeAssistant) -> Proposals:
    proposals: Proposals = hass.data[DOMAIN].proposals
    return proposals


def _listed(proposal: Proposal) -> dict[str, Any]:
    """Return what tells a proposal from others, without its content."""
    draft = proposal.draft
    return {
        "id": proposal.proposal_id,
        "revision": proposal.revision,
        "createdAt": proposal.created_at.isoformat(),
        "client": draft.client,
        "dashboardId": draft.dashboard_id,
        "name": (draft.change.base if draft.change else draft.content)["name"],
    }


@websocket_api.websocket_command(
    {vol.Required("type"): "opendisplay_studio/subscribe_proposals"}
)
@websocket_api.require_admin
@callback
def websocket_subscribe_proposals(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Tell which proposals wait, now and after each change."""

    @callback
    def tell() -> None:
        listed = [_listed(proposal) for proposal in _proposals(hass).waiting()]
        event = websocket_api.event_message(msg["id"], {"proposals": listed})
        connection.send_message(event)

    connection.subscriptions[msg["id"]] = _proposals(hass).listeners.add(tell)
    connection.send_result(msg["id"])
    tell()


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/review_proposal",
        vol.Required("proposal_id"): str,
        # The dashboard as it is open in the editor. Without it the saved one counts.
        vol.Optional("dashboard"): dict,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_review_proposal(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return what a proposal would change in the newest work of the user."""
    try:
        proposal = _proposals(hass).get(msg["proposal_id"])
        draft = proposal.draft
        saved = hass.data[DOMAIN].dashboards.get(draft.dashboard_id)
        # Work on a dashboard that is gone or broken cannot be saved.
        newest = saved and msg.get("dashboard", saved)
        reviewed = await async_checked_file(
            hass, [newest, draft.content], partial(review, draft, newest)
        )
    except DashboardValidationError as err:
        connection.send_error(msg["id"], err.code, str(err))
        return
    about = {
        "revision": proposal.revision,
        "note": draft.note,
        # A later review has another one if somebody saved or deleted the dashboard.
        "savedAt": saved and saved["updatedAt"],
    }
    connection.send_result(msg["id"], {**about, **reviewed})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "opendisplay_studio/discard_proposal",
        vol.Required("proposal_id"): str,
        # The one that the user saw. A corrected one is another, and still waits.
        vol.Required("revision"): int,
    }
)
@websocket_api.require_admin
@callback
def websocket_discard_proposal(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Forget a proposal that the user applied or does not want."""
    _proposals(hass).discard(msg["proposal_id"], msg["revision"])
    connection.send_result(msg["id"])


def async_register_proposal_commands(hass: HomeAssistant) -> None:
    """Register the commands for the proposals of AI assistants."""
    websocket_api.async_register_command(hass, websocket_subscribe_proposals)
    websocket_api.async_register_command(hass, websocket_review_proposal)
    websocket_api.async_register_command(hass, websocket_discard_proposal)
