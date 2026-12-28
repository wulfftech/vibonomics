"""A limit on wrong passwords, per client and over all clients.

Two rules, each with a way out for the owner:

- One client gets ``FREE_FAILURES`` wrong passwords, then waits ``FIRST_WAIT`` seconds, doubling with each further
  one up to ``MAX_WAIT``. A refused attempt does not lengthen the wait.
- All clients together get ``TOTAL_FAILURES`` per ``TOTAL_WINDOW``, which bounds a guesser with many addresses. A
  browser that has logged in before (it holds a signed device cookie) is outside this rule and is counted on its own,
  so a flood of guesses from elsewhere cannot keep the owner out of it.

The counts are in memory. A restart clears them, which is also how an operator lifts a wait.
"""

from __future__ import annotations

import threading
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass

from .hosts import parse_ip

FREE_FAILURES = 5
FIRST_WAIT = 30
MAX_WAIT = 15 * 60
FORGET_AFTER = 60 * 60
TOTAL_FAILURES = 100
TOTAL_WINDOW = 15 * 60


def client_key(host: str | None) -> str:
    """What a client is counted under: its IPv4 address, or its IPv6 /64, which one subscriber owns whole."""
    ip = parse_ip(host or "")
    if ip is None:
        return "unknown"
    if ip.version == 6:
        return f"{ip.exploded[:19]}::/64"
    return str(ip)


@dataclass
class _Client:
    failures: int = 0
    last: float = 0
    until: float = 0


class LoginLimiter:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._lock = threading.Lock()
        self._clients: dict[str, _Client] = {}
        self._total: deque[float] = deque()

    def attempt(self, key: str, known_browser: bool, check: Callable[[], bool]) -> tuple[bool, int]:
        """Run ``check`` unless this client has to wait. Returns whether it passed, and the seconds to wait if refused.

        One lock covers the look, the check and the count, so parallel requests cannot share one free attempt. A
        refused attempt never runs ``check``: the answer to a right password and a wrong one is the same.
        """
        with self._lock:
            now = self._clock()
            self._drop_old(now)
            client = self._clients.get(key)
            until = client.until if client else 0
            if not known_browser and len(self._total) >= TOTAL_FAILURES:
                until = max(until, self._total[0] + TOTAL_WINDOW)
            if until > now:
                return False, max(1, round(until - now))
            if check():
                self._clients.pop(key, None)
                return True, 0
            if client is None:
                client = self._clients[key] = _Client()
            client.failures += 1
            client.last = now
            if (over := client.failures - FREE_FAILURES) >= 0:
                client.until = now + min(FIRST_WAIT * 2 ** min(over, 10), MAX_WAIT)
            if not known_browser:
                self._total.append(now)
            return False, 0

    def reset(self) -> None:
        with self._lock:
            self._clients.clear()
            self._total.clear()

    def _drop_old(self, now: float) -> None:
        while self._total and self._total[0] <= now - TOTAL_WINDOW:
            self._total.popleft()
        for key in [k for k, c in self._clients.items() if c.last <= now - FORGET_AFTER]:
            del self._clients[key]


limiter = LoginLimiter()
