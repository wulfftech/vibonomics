"""The counting rules behind the login limit; ``test_auth.py`` checks them through the API."""

from __future__ import annotations

import threading

import pytest

from vibonomics import login_limit
from vibonomics.login_limit import LoginLimiter, client_keys


class Clock:
    now = 0.0

    def __call__(self) -> float:
        return self.now


def test_the_wait_doubles_to_a_ceiling_and_refused_attempts_do_not_lengthen_it():
    clock = Clock()
    limiter = LoginLimiter(clock)
    for _ in range(4):
        assert limiter.attempt(["a"], False, lambda: False) == (False, 0)
    waits = []
    for _ in range(8):
        assert limiter.attempt(["a"], False, lambda: False) == (False, 0)
        for _ in range(3):
            wait = limiter.attempt(["a"], False, lambda: False)[1]
        waits.append(wait)
        clock.now += wait
    assert waits == [30, 60, 120, 240, 480, 900, 900, 900]


def test_a_success_and_an_hour_of_quiet_both_clear_a_client():
    clock = Clock()
    limiter = LoginLimiter(clock)
    for _ in range(4):
        limiter.attempt(["a"], False, lambda: False)
    assert limiter.attempt(["a"], False, lambda: True) == (True, 0)
    for _ in range(5):
        assert limiter.attempt(["a"], False, lambda: False) == (False, 0)
    clock.now += login_limit.FORGET_AFTER
    for _ in range(5):
        assert limiter.attempt(["a"], False, lambda: False) == (False, 0)
    assert len(limiter._clients) == 1


def test_guesses_sent_at_once_do_not_share_an_allowance():
    limiter = LoginLimiter(Clock())
    checked = []
    start = threading.Barrier(20)

    def guess() -> None:
        start.wait()
        limiter.attempt(["a"], False, lambda: bool(checked.append(1)))

    threads = [threading.Thread(target=guess) for _ in range(20)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(checked) == login_limit.FREE_FAILURES


def test_a_whole_ipv6_allocation_cannot_use_up_the_total():
    limiter = LoginLimiter(Clock())
    checked = 0
    for i in range(500):  # a new /64 for each guess, all in one /48
        _passed, wait = limiter.attempt(client_keys(f"2001:db8:1:{i:x}::1"), False, lambda: False)
        checked += not wait
    assert checked == login_limit.FREE_FAILURES_WIDE
    # A browser the app has never seen, elsewhere, still gets in.
    assert limiter.attempt(client_keys("2001:db8:2::1"), False, lambda: True) == (True, 0)


def test_a_success_does_not_clear_the_wider_network():
    limiter = LoginLimiter(Clock())
    for i in range(login_limit.FREE_FAILURES_WIDE - 1):
        limiter.attempt(client_keys(f"2001:db8:1:{i:x}::1"), False, lambda: False)
    assert limiter.attempt(client_keys("2001:db8:1:ff::1"), False, lambda: True) == (True, 0)
    limiter.attempt(client_keys("2001:db8:1:fe::1"), False, lambda: False)
    assert limiter.attempt(client_keys("2001:db8:1:fd::1"), False, lambda: False)[1] == login_limit.FIRST_WAIT


def test_a_flood_of_addresses_does_not_grow_the_table():
    limiter = LoginLimiter(Clock())
    for i in range(5000):
        limiter.attempt([f"client {i}"], False, lambda: False)
    assert len(limiter._clients) == login_limit.TOTAL_FAILURES


@pytest.mark.parametrize(
    ("host", "keys"),
    [
        ("203.0.113.7", ["203.0.113.7"]),
        ("::ffff:203.0.113.7", ["203.0.113.7"]),
        ("2001:db8:1:2::1", ["2001:0db8:0001:0002::/64", "2001:0db8:0001::/48"]),
        ("2001:db8:1:2:ffff::9", ["2001:0db8:0001:0002::/64", "2001:0db8:0001::/48"]),
        ("not-an-address", ["unknown"]),
        (None, ["unknown"]),
    ],
)
def test_what_a_client_is_counted_under(host, keys):
    assert client_keys(host) == keys
