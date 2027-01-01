"""The provider that chooses the picture of a folder for a photo frame."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from itertools import pairwise
from typing import TYPE_CHECKING, Any
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest

from custom_components.opendisplay_studio.data_providers import (
    built_in_providers,
    media_folder,
)
from custom_components.opendisplay_studio.data_providers.last_data import LastData
from custom_components.opendisplay_studio.data_providers.media_folder import (
    HOURS_BY_CHANGE,
    period,
    picture_in_turn,
)
from custom_components.opendisplay_studio.data_providers.resolver import DataResolver
from custom_components.opendisplay_studio.item_failures import FailureLog

if TYPE_CHECKING:
    from pathlib import Path

    from freezegun.api import FrozenDateTimeFactory
    from homeassistant.core import HomeAssistant

WARSAW = ZoneInfo("Europe/Warsaw")
CHOSEN = "/media/local/Family/gone.jpg"
FAMILY = "/media/local/Family"


@pytest.fixture
async def folder(hass: HomeAssistant, tmp_path: Path) -> Path:
    """Return an empty folder of the media of Home Assistant."""
    await hass.config.async_set_time_zone(WARSAW.key)
    media = tmp_path / "media"
    hass.config.media_dirs = {"local": str(media)}
    hass.config.allowlist_external_dirs = {str(media)}
    family = media / "Family"
    family.mkdir(parents=True)
    return family


def fill(folder: Path, *names: str) -> None:
    for name in names:
        (folder / name).write_bytes(b"")


async def read(
    hass: HomeAssistant, source: str = CHOSEN, change: str = "day", order: str = "name"
) -> dict[str, Any]:
    provider = built_in_providers()["media_folder"]
    params = {"change": change, "order": order}
    found: dict[str, Any] = await provider.async_fetch(hass, source, params, "en")
    return found


async def test_only_pictures_of_the_folder_itself_are_shown(
    hass: HomeAssistant, folder: Path, freezer: FrozenDateTimeFactory
) -> None:
    fill(folder, "b.JPG", "a.png", ".hidden.jpg", "notes.txt")
    (folder / "more.jpg").mkdir()
    fill(folder.parent.parent, "outside.jpg")
    (folder / "link.jpg").symlink_to(folder.parent.parent / "outside.jpg")

    shown = set()
    for day in range(1, 7):
        freezer.move_to(datetime(2026, 12, day, 12, tzinfo=UTC))
        shown.add((await read(hass))["picture"])

    assert shown == {f"{FAMILY}/a.png", f"{FAMILY}/b.JPG"}


@pytest.mark.parametrize(
    "source",
    [
        "/media/local/../secret/a.jpg",
        "/media/local/link/a.jpg",
        "/media/local/none/a.jpg",
        "/media/other/a.jpg",
        "/local/a.jpg",
        "media-source://media_source/local/a.jpg",
        "a.jpg",
        "",
    ],
)
async def test_no_other_folder_can_be_read(
    hass: HomeAssistant, folder: Path, source: str
) -> None:
    secret = folder.parent.parent / "secret"
    secret.mkdir()
    fill(secret, "a.jpg")
    (folder.parent / "link").symlink_to(secret)

    found = await read(hass, source)

    assert found == {"id": source, "missing": True, "picture": None, "until": None}


async def test_the_pictures_come_by_name_and_begin_again(
    hass: HomeAssistant, folder: Path, freezer: FrozenDateTimeFactory
) -> None:
    fill(folder, "c.jpg", "A.jpg", "b.jpg")
    shown = []
    for day in range(1, 7):
        freezer.move_to(datetime(2026, 12, day, 12, tzinfo=UTC))
        shown.append((await read(hass))["picture"])

    order = [f"{FAMILY}/{name}.jpg" for name in "AbcAbcAbc"]
    first = order.index(shown[0])
    assert shown == order[first : first + 6]


async def test_one_picture_stays(hass: HomeAssistant, folder: Path) -> None:
    fill(folder, "a.jpg")

    found = await read(hass)

    assert (found["picture"], found["until"]) == (f"{FAMILY}/a.jpg", None)


async def test_a_very_large_folder_is_cut_off_by_name(
    hass: HomeAssistant, folder: Path
) -> None:
    fill(folder, "c.jpg", "a.jpg", "b.jpg")

    with patch.object(media_folder, "MAX_PICTURES", 1):
        found = await read(hass)

    assert (found["picture"], found["until"]) == (f"{FAMILY}/a.jpg", None)


@pytest.mark.parametrize("count", [2, 3, 4, 7])
def test_mixed_pictures_come_once_in_a_round_and_never_twice_in_a_row(
    count: int,
) -> None:
    names = [str(number) for number in range(count)]
    shown = [picture_in_turn(names, n, is_mixed=True) for n in range(100 * count)]

    rounds = [shown[index : index + count] for index in range(0, len(shown), count)]
    assert all(set(one) == set(names) for one in rounds)
    assert all(one != other for one, other in pairwise(shown))
    # Two pictures can only take turns.
    assert len({tuple(one) for one in rounds}) > 1 or count == 2


@pytest.mark.usefixtures("folder")
async def test_an_empty_folder_has_no_picture(hass: HomeAssistant) -> None:
    found = await read(hass)

    assert (found["missing"], found["picture"]) == (False, None)


# The clock was changed on the 29th of March and is changed on the 25th of October.
@pytest.mark.parametrize("day", [(3, 28), (3, 29), (10, 25), (12, 31)])
@pytest.mark.parametrize("change", HOURS_BY_CHANGE)
def test_the_next_picture_comes_when_it_is_told(
    day: tuple[int, int], change: str
) -> None:
    hours = HOURS_BY_CHANGE[change]
    now = datetime(2026, *day, 0, 30, tzinfo=WARSAW)
    for _ in range(5):
        number, end = period(now, hours)
        last = (end - timedelta(microseconds=1)).astimezone(WARSAW)
        local = end.astimezone(WARSAW)

        assert end > now.astimezone(UTC)
        assert period(last, hours)[0] == number
        assert period(local, hours)[0] > number
        if hours >= 24:
            assert (local.hour, local.minute) == (0, 0)
        if hours > 24:
            assert local.weekday() == 0
        now = local


async def test_the_picture_is_asked_for_again_when_it_is_over(
    hass: HomeAssistant, folder: Path, freezer: FrozenDateTimeFactory
) -> None:
    freezer.move_to(datetime(2026, 12, 27, 12, tzinfo=UTC))
    fill(folder, "a.jpg", "b.jpg")
    resolver = DataResolver(built_in_providers(), LastData(), FailureLog())
    key = resolver.request("media_folder", CHOSEN, {"change": "day", "order": "name"})

    await resolver.async_resolve(hass, "en")

    assert resolver.next_change(key) == datetime(2026, 12, 27, 23, tzinfo=UTC)
    assert resolver.source_ids == set()


async def test_the_log_does_not_tell_the_folder(
    hass: HomeAssistant, folder: Path, caplog: pytest.LogCaptureFixture
) -> None:
    fill(folder, "a.jpg", "b.jpg")
    resolver = DataResolver(built_in_providers(), LastData(), FailureLog())
    resolver.request("media_folder", CHOSEN, {"change": "day", "order": "name"})

    with patch.object(media_folder, "picture_in_turn", side_effect=TypeError("bug")):
        await resolver.async_resolve(hass, "en")

    assert "read a file with media_folder" in caplog.text
    assert "Family" not in caplog.text
