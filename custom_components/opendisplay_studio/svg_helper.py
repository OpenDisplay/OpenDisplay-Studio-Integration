"""
Draw one SVG as a PNG, in a process of its own.

`svg_drawings.py` starts this file as a program. It is never imported: `resvg_py` would
hold up all of Home Assistant while it draws, and a fault in it would end that.

    python -I -S -B svg_helper.py <width> <height> <folder with resvg_py>

It writes an empty line when it can begin, reads the drawing and writes the PNG. The
drawing is the work of a stranger. So the program limits itself first, and gives up when
a limit cannot be set.
"""

import resource
import sys
from importlib import import_module

MAX_MEMORY = 256 * 1024 * 1024
# Studio ends this program much sooner. This is for when Home Assistant was killed.
MAX_PROCESSOR_SECONDS = 12


def limit(kind: int, most: int) -> None:
    """Allow `most` of something, or what the system allows if that is less."""
    _, allowed = resource.getrlimit(kind)
    if allowed != resource.RLIM_INFINITY:
        most = min(most, allowed)
    resource.setrlimit(kind, (most, most))


def main() -> None:
    """Draw what comes in."""
    width, height, folder = sys.argv[1:]
    limit(resource.RLIMIT_AS, MAX_MEMORY)
    limit(resource.RLIMIT_CPU, MAX_PROCESSOR_SECONDS)
    limit(resource.RLIMIT_CORE, 0)
    limit(resource.RLIMIT_FSIZE, 0)
    # Last, so that no other package there takes the place of a module of Python.
    sys.path.append(folder)
    library = import_module("resvg_py")
    # From here on nothing can be opened, neither a file nor a connection.
    limit(resource.RLIMIT_NOFILE, 0)
    print(flush=True)  # noqa: T201
    png = library.svg_to_bytes(
        svg_string=sys.stdin.buffer.read().decode(),
        width=int(width),
        height=int(height),
        # Without it a size in millimeters counts as 0.
        dpi=96,
        skip_system_fonts=True,
    )
    sys.stdout.buffer.write(png)


if __name__ == "__main__":
    main()
