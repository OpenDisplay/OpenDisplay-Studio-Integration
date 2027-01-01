"""
The dashboards that AI assistants propose, until the user looks at them.

They are only in memory, apart from the dashboards of the user. Nothing here saves,
sends or applies one.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Any, Final
from uuid import uuid4

from homeassistant.util.dt import utcnow

from .listeners import Listeners
from .validation import RefusedError

if TYPE_CHECKING:
    from .dashboards import Dashboard

MAX_PROPOSALS: Final = 10
MAX_FOR_ONE_DASHBOARD: Final = 3
KEPT_FOR: Final = timedelta(days=7)
_FULL: Final = "Too many proposals wait. Ask the user to review them in Studio."


@dataclass(frozen=True, slots=True)
class Change:
    """What an assistant would change in a saved dashboard."""

    # As it was saved when the assistant read it.
    base: Dashboard
    operations: list[Any]
    # The ids of the elements that they are about.
    affected: set[str]


@dataclass(frozen=True, slots=True)
class Draft:
    """What an assistant proposes."""

    # Which integration of Home Assistant the assistant came through.
    client: str
    note: str
    # A validated dashboard.
    content: Dashboard
    # None for a new dashboard.
    change: Change | None = None

    @property
    def dashboard_id(self) -> str | None:
        """Return the id of the dashboard that it would change."""
        return self.change.base["id"] if self.change else None


@dataclass(frozen=True, slots=True)
class Proposal:
    """A draft that waits for the user."""

    proposal_id: str
    # Another one after each correction, so the user applies only what was reviewed.
    revision: int
    created_at: datetime
    draft: Draft


class Proposals:
    """The proposals that wait. One leaves when it is old, never for another one."""

    def __init__(self, listeners: Listeners[()] | None = None) -> None:
        """Begin without any, with the listeners of the proposals before."""
        self.listeners = listeners or Listeners[()]("Could not tell of the proposals")
        self._waiting: dict[str, Proposal] = {}

    def waiting(self) -> list[Proposal]:
        """Return the proposals that are not too old, the oldest first."""
        earliest = utcnow() - KEPT_FOR
        self._waiting = {
            proposal_id: proposal
            for proposal_id, proposal in self._waiting.items()
            if proposal.created_at > earliest
        }
        return list(self._waiting.values())

    def keep(self, draft: Draft, replaced_id: str | None = None) -> Proposal:
        """Add a proposal, or put a corrected one in the place of an earlier one."""
        others = [one for one in self.waiting() if one.proposal_id != replaced_id]
        replaced = self._waiting.get(replaced_id) if replaced_id else None
        is_same = replaced and replaced.draft.dashboard_id == draft.dashboard_id
        if replaced_id is not None and not is_same:
            message = (
                "No such proposal waits for this dashboard. Leave out proposal_id."
            )
            raise RefusedError("proposal_unknown", message)
        dashboard_ids = [one.draft.dashboard_id for one in others]
        is_full = len(others) >= MAX_PROPOSALS or (
            draft.dashboard_id is not None
            and dashboard_ids.count(draft.dashboard_id) >= MAX_FOR_ONE_DASHBOARD
        )
        if is_full:
            raise RefusedError("proposals_full", _FULL)
        proposal = Proposal(
            replaced.proposal_id if replaced else str(uuid4()),
            replaced.revision + 1 if replaced else 1,
            utcnow(),
            draft,
        )
        self._waiting[proposal.proposal_id] = proposal
        self.listeners.tell()
        return proposal

    def get(self, proposal_id: str) -> Proposal:
        """Return a proposal that waits."""
        for proposal in self.waiting():
            if proposal.proposal_id == proposal_id:
                return proposal
        raise RefusedError("proposal_unknown", "This proposal does not wait any more")

    def discard(self, proposal_id: str, revision: int) -> None:
        """Forget a proposal, unless it was corrected after this revision."""
        proposal = self._waiting.get(proposal_id)
        if proposal is not None and proposal.revision == revision:
            del self._waiting[proposal_id]
            self.listeners.tell()
