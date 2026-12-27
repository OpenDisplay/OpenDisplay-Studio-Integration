"""What assistants propose waits in memory, and only as much as a user can review."""

from __future__ import annotations

from datetime import timedelta
from typing import TYPE_CHECKING

import pytest

from custom_components.opendisplay_studio.assistant_proposals import (
    Change,
    Draft,
    Proposals,
)
from custom_components.opendisplay_studio.validation import RefusedError

if TYPE_CHECKING:
    from freezegun.api import FrozenDateTimeFactory


def draft(name: str, dashboard_id: str | None = None) -> Draft:
    change = Change({"id": dashboard_id}, [], set()) if dashboard_id else None
    return Draft("anthropic", "", {"name": name}, change)


def names(proposals: Proposals) -> list[str]:
    return [one.draft.content["name"] for one in proposals.waiting()]


@pytest.mark.parametrize(
    ("dashboard_id", "most"), [(None, 10), ("kitchen", 3)], ids=["in all", "for one"]
)
def test_a_new_proposal_never_pushes_out_one_that_waits(
    dashboard_id: str | None, most: int
) -> None:
    proposals = Proposals()
    kept = [proposals.keep(draft(str(number), dashboard_id)) for number in range(most)]

    with pytest.raises(RefusedError) as error:
        proposals.keep(draft("one more", dashboard_id))
    corrected = proposals.keep(draft("corrected", dashboard_id), kept[1].proposal_id)

    assert error.value.code == "proposals_full"
    assert corrected.proposal_id == kept[1].proposal_id
    assert [kept[1].revision, corrected.revision] == [1, 2]
    assert names(proposals) == [
        "0",
        "corrected",
        *(str(number) for number in range(2, most)),
    ]


def test_a_proposal_is_gone_after_7_days_and_makes_room(
    freezer: FrozenDateTimeFactory,
) -> None:
    proposals = Proposals()
    old = [proposals.keep(draft("old")) for _ in range(10)]
    freezer.tick(timedelta(days=6))
    proposals.keep(draft("corrected"), old[0].proposal_id)
    freezer.tick(timedelta(days=1))

    with pytest.raises(RefusedError) as error:
        proposals.keep(draft("too late"), old[1].proposal_id)
    proposals.keep(draft("new"))

    assert error.value.code == "proposal_unknown"
    assert names(proposals) == ["corrected", "new"]


@pytest.mark.parametrize("dashboard_id", [None, "hall"])
def test_a_correction_for_another_dashboard_leaves_the_proposal(
    dashboard_id: str | None,
) -> None:
    proposals = Proposals()
    kept = proposals.keep(draft("kept", "kitchen"))

    with pytest.raises(RefusedError) as error:
        proposals.keep(draft("other", dashboard_id), kept.proposal_id)

    assert error.value.code == "proposal_unknown"
    assert proposals.waiting() == [kept]
