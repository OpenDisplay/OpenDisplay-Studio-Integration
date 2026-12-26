"""Add the integration without any question."""

from __future__ import annotations

from typing import Any

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult


class HelloConfigFlow(ConfigFlow, domain="hello_inklet"):
    """Ask only for a confirmation."""

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Add the integration after the user confirmed it."""
        if user_input is None:
            return self.async_show_form(step_id="user")
        return self.async_create_entry(title="Hello Inklet", data={})
