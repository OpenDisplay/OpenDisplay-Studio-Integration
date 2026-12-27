"""A migration that a test holds up, and the time that it gets."""

from __future__ import annotations

import asyncio
import threading
from contextlib import asynccontextmanager
from types import SimpleNamespace
from typing import TYPE_CHECKING, Any

from custom_components.opendisplay_studio import widget_conversions

if TYPE_CHECKING:
    from collections.abc import AsyncIterator

    import pytest
    from homeassistant.core import HomeAssistant

SAFETY_SECONDS = 20
# The name by which the code of a package finds the gate.
GATE_MODULE = "gate_of_a_test"
# A `migrations.py` whose only migration stops at the gate and changes nothing.
GATED = """
import sys


def convert(config):
    sys.modules["gate_of_a_test"].go_through()
    return config


MIGRATIONS = {{"{version}": convert}}
"""


class Gate:
    """A migration waits here until the test opens it."""

    def __init__(self) -> None:
        self.came = 0
        self.most_at_once = 0
        self.reached = asyncio.Event()
        self._inside = 0
        self._loop = asyncio.get_running_loop()
        self._is_open = threading.Event()

    def go_through(self) -> None:
        self.came += 1
        self._inside += 1
        self.most_at_once = max(self.most_at_once, self._inside)
        self._loop.call_soon_threadsafe(self.reached.set)
        if not self._is_open.wait(SAFETY_SECONDS):
            raise RuntimeError("Nobody opened the gate of a test")
        self._inside -= 1

    def open(self) -> None:
        self._is_open.set()

    async def lets_nobody_in[Answer](self, work: asyncio.Task[Answer]) -> Answer:
        """Return the answer of `work`, during which no migration may begin."""
        came = self.came
        self.reached.clear()
        another = asyncio.create_task(self.reached.wait())
        await asyncio.wait({work, another}, return_when=asyncio.FIRST_COMPLETED)
        another.cancel()
        assert self.came == came, "a second migration began"
        return await work


class Limits:
    """The times that conversions get, which the test ends."""

    def __init__(self, hass: HomeAssistant, monkeypatch: pytest.MonkeyPatch) -> None:
        self._hass = hass
        self._waiting: set[asyncio.Timeout] = set()
        # Only this module gets the other `timeout`.
        changed = SimpleNamespace(**{**vars(asyncio), "timeout": self._timeout})
        monkeypatch.setattr(widget_conversions, "asyncio", changed)

    @asynccontextmanager
    async def _timeout(self, seconds: float) -> AsyncIterator[None]:
        assert seconds <= 30
        async with asyncio.timeout(seconds) as limit:
            self._waiting.add(limit)
            try:
                yield
            finally:
                self._waiting.discard(limit)

    def run(self, folder: str) -> Any:
        """Return what converts for the package in a folder."""
        runs = self._hass.data[widget_conversions._RUNS]
        [run] = [run for code, run in runs.items() if code.startswith(f"{folder}:")]
        return run

    async def end(self, folder: str) -> None:
        """Let the time of one package be over, once the others are done."""
        hangs = self.run(folder)
        for run in self._hass.data[widget_conversions._RUNS].values():
            if run is not hangs:
                await run.thread
        hangs.deadline = 0
        for limit in self._waiting:
            limit.reschedule(0)
