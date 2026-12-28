"""A limit on wrong passwords, per client and over all clients.

Two rules, each with a way out for the owner:

- One client gets ``FREE_FAILURES`` wrong passwords, then waits ``FIRST_WAIT`` seconds, doubling with each further
  one up to ``MAX_WAIT``. A refused attempt does not lengthen the wait. An IPv6 /48, which one customer often
  holds, is counted the same way after ``FREE_FAILURES_WIDE``.
- All clients together get ``TOTAL_FAILURES`` per ``TOTAL_WINDOW``, which bounds a guesser with many addresses. A
  browser that has logged in before (it holds a signed device cookie) is outside this rule and is counted on its own,
  so guesses from elsewhere cannot keep the owner out of it. The price is that a browser new to the app can be kept
  waiting by about 7 guesses a minute, as long as they come from many networks. A higher total would only move that
  number, and would let through that many more guesses at a weak password.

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
FREE_FAILURES_WIDE = 20
FIRST_WAIT = 30
MAX_WAIT = 15 * 60
FORGET_AFTER = 60 * 60
TOTAL_FAILURES = 100
TOTAL_WINDOW = 15 * 60


_WIDE = "::/48"


def client_keys(host: str | None) -> list[str]:
    """What a client is counted under: its IPv4 address, or its IPv6 /64, which one subscriber owns whole, and /48."""
    ip = parse_ip(host or "")
    if ip is None:
        return ["unknown"]
    if ip.version == 6:
        return [f"{ip.exploded[:19]}::/64", f"{ip.exploded[:14]}{_WIDE}"]
    return [str(ip)]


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

    def attempt(self, keys: list[str], known_browser: bool, check: Callable[[], bool]) -> tuple[bool, int]:
        """Run ``check`` unless this client has to wait. Returns whether it passed, and the seconds to wait if refused.

        One lock covers the look, the check and the count, so parallel requests cannot share one free attempt. A
        refused attempt never runs ``check``: the answer to a right password and a wrong one is the same.
        """
        with self._lock:
            now = self._clock()
            self._drop_old(now)
            until = max((self._clients[key].until for key in keys if key in self._clients), default=0)
            if not known_browser and len(self._total) >= TOTAL_FAILURES:
                until = max(until, self._total[0] + TOTAL_WINDOW)
            if until > now:
                return False, max(1, round(until - now))
            if check():
                self._clients.pop(keys[0], None)  # not the wider network, which holds more than this client
                return True, 0
            for key in keys:
                client = self._clients.setdefault(key, _Client())
                client.failures += 1
                client.last = now
                free = FREE_FAILURES_WIDE if key.endswith(_WIDE) else FREE_FAILURES
                if (over := client.failures - free) >= 0:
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
