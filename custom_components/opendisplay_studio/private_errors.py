"""What the user and the log are told of an error, without the addresses in it."""

from __future__ import annotations

import re
from typing import Final

from .const import DOMAIN
from .item_failures import kind_of, text_of, type_name, written_out

# A web address, or the signed path of a picture without its server.
ADDRESS_SIGN: Final = rf"(?:://|/api/{DOMAIN}/|authSig)"
ADDRESS: Final = re.compile(rf"\S*{ADDRESS_SIGN}\S*")
# The Bluetooth address of a display, also as a part of a longer name such as
# `dev_C4_DE_E2_01_02_AF`. A longer row of hexadecimal numbers, such as a digest or a
# time, is found as a whole, so that no part of it is taken for an address.
BLUETOOTH_ADDRESS: Final = re.compile(
    r"""
    (?<![0-9A-F])
    (?P<address> [0-9A-F]{2} ([:_-]) (?:[0-9A-F]{2}\2){4} [0-9A-F]{2} )
    (?! [0-9A-F] | \2[0-9A-F]+(?![^\W_]) )
    |
    (?<![^\W_]) [0-9A-F]+ ([:_-]) (?:[0-9A-F]+\3){4,} [0-9A-F]+
    """,
    re.IGNORECASE | re.VERBOSE,
)


def hide_addresses(text: str) -> str:
    """Return a text without web addresses and Bluetooth addresses."""
    return BLUETOOTH_ADDRESS.sub(
        lambda found: "<address>" if found["address"] else found[0],
        ADDRESS.sub("<address>", text),
    )


def without_addresses(error: Exception) -> str:
    """Return the text of an error without web addresses and Bluetooth addresses."""
    text = text_of(error)
    return hide_addresses(type_name(error) if text is None else text)


def traceback_without_addresses(error: Exception) -> str:
    """Return the details of an error for the log, without addresses."""
    details = written_out(error)
    if details is None:
        kind, file, line = kind_of(error)
        details = f"{kind} in {file}, line {line}"
    return hide_addresses(details)
