"""In-process event bus feeding the ``/api/events`` server-sent-events stream.

Producers may run on worker threads (sync API handlers), so ``publish`` is thread-safe and hops
onto the event loop captured at startup.
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator, Callable
from typing import Any, Literal

_subscribers: set[asyncio.Queue[str]] = set()
_loop: asyncio.AbstractEventLoop | None = None


def bind_loop(loop: asyncio.AbstractEventLoop) -> None:
    global _loop
    _loop = loop


def _deliver(message: str) -> None:
    for queue in list(_subscribers):
        if queue.qsize() < 500:
            queue.put_nowait(message)


def publish(event: str, data: dict[str, Any] | None = None) -> None:
    message = json.dumps({"event": event, "data": data or {}}, default=str)
    if _loop is None:
        return
    try:
        running = asyncio.get_running_loop()
    except RuntimeError:
        running = None
    if running is _loop:
        _deliver(message)
    else:
        _loop.call_soon_threadsafe(_deliver, message)


Viewer = Literal["owner", "visitor"] | None


# The rest is withheld, a refresh's ``message`` above all: a provider's error text can quote the end of a key.
VISITOR_FIELDS = frozenset({"kind", "run_id", "status", "provider", "done", "total", "current"})


def _for_visitor(message: str) -> str:
    event = json.loads(message)
    event["data"] = {key: value for key, value in event["data"].items() if key in VISITOR_FIELDS}
    return json.dumps(event)


async def stream(viewer: Callable[[], Viewer] = lambda: "owner") -> AsyncIterator[str]:
    """Events as they happen. ``viewer`` is asked before each one, so the stream ends when its session does."""
    queue: asyncio.Queue[str] = asyncio.Queue()
    _subscribers.add(queue)
    try:
        yield "retry: 5000\n\n"
        while True:
            try:
                message = await asyncio.wait_for(queue.get(), timeout=20)
            except TimeoutError:
                message = None
            who = viewer()
            if who is None:
                return
            if message is None:
                yield ": keepalive\n\n"
            else:
                yield f"data: {message if who == 'owner' else _for_visitor(message)}\n\n"
    finally:
        _subscribers.discard(queue)
