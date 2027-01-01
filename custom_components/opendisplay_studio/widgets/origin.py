"""Who brings a package of an Inklet."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final


@dataclass(frozen=True, slots=True)
class Origin:
    """Studio, the user, or another integration."""

    # For an integration, its domain.
    key: str
    # The name of an integration for people. Nobody else has one.
    integration: str | None = None

    def as_dict(self) -> dict[str, str]:
        """Return the transport representation."""
        if self.integration is None:
            return {"origin": self.key}
        return {"origin": self.key, "originName": self.integration}

    def named(self, folder: str) -> str:
        """Return the folder of a package for the log, with the integration if any."""
        if self.integration is None:
            return folder
        return f"{folder} from {self.integration}"


BUILT_IN: Final = Origin("builtin")
USER: Final = Origin("user")
