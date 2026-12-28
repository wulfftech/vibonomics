"""The password guard on /api, with and without a URL base."""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from vibonomics.app import create_app
from vibonomics.config import get_config
from vibonomics.db import init_db
from vibonomics.login_limit import limiter


@pytest.fixture(params=["", "/vibonomics"], ids=["root", "url-base"])
def client(request, monkeypatch) -> TestClient:
    monkeypatch.setenv("VIBONOMICS_PASSWORD", "hunter2")
    monkeypatch.setenv("VIBONOMICS_URL_BASE", request.param)
    get_config.cache_clear()
    init_db()
    yield TestClient(create_app(), base_url=f"http://testserver{request.param}")
    get_config.cache_clear()


def test_api_needs_a_session(client):
    for path in ("/api/providers", "/api/settings", "/api/system/status", "/api/evals/runs"):
        response = client.get(path)
        assert response.status_code == 401, path
        assert response.json() == {"detail": "Not authenticated"}


def test_login_opens_the_api(client):
    assert client.post("/api/auth/login", json={"password": "wrong"}).status_code == 401
    assert client.get("/api/auth/status").json() == {"enabled": True, "authenticated": False, "open_read": False}
    assert client.post("/api/auth/login", json={"password": "hunter2"}).status_code == 200
    assert client.get("/api/auth/status").json() == {"enabled": True, "authenticated": True, "open_read": False}
    assert client.get("/api/providers").status_code == 200


def test_ingest_is_exempt_but_checks_its_token(client):
    response = client.post("/api/subscription/ingest/claude?token=wrong", json={})
    assert response.status_code == 401
    assert response.json() == {"detail": "Bad subscription ingest token"}


def test_the_health_check_path_answers_with_and_without_a_url_base(client):
    # The image's healthcheck asks for /ping at the root, whatever the URL base is.
    root = TestClient(client.app, base_url="http://testserver")
    assert root.get("/ping").status_code == 200
    assert root.get("/ping").text == "pong"


def test_changing_the_password_ends_every_session(client, monkeypatch):
    assert client.post("/api/auth/login", json={"password": "hunter2"}).status_code == 200
    assert client.get("/api/providers").status_code == 200

    monkeypatch.setenv("VIBONOMICS_PASSWORD", "a-new-password")
    get_config.cache_clear()
    assert client.get("/api/auth/status").json() == {"enabled": True, "authenticated": False, "open_read": False}
    assert client.get("/api/providers").status_code == 401

    assert client.post("/api/auth/login", json={"password": "a-new-password"}).status_code == 200
    assert client.get("/api/providers").status_code == 200


def test_a_cookie_from_before_sessions_carried_the_password_digest_is_refused(client):
    from vibonomics.api import auth

    client.cookies.set(auth.COOKIE, auth._serializer().dumps("ok"))
    assert client.get("/api/providers").status_code == 401


def test_a_wrong_password_and_a_malformed_one_say_nothing_about_the_right_one(client):
    wrong = client.post("/api/auth/login", json={"password": "hunter"})
    longer = client.post("/api/auth/login", json={"password": "hunter2" * 50})
    assert (
        (wrong.status_code, wrong.json()) == (longer.status_code, longer.json()) == (401, {"detail": "Wrong password"})
    )
    raw = client.post(
        "/api/auth/login", content=b'{"password": "\\ud800"}', headers={"Content-Type": "application/json"}
    )
    assert raw.status_code == 401


# -- cookies and sessions ---------------------------------------------------------------------------------------------


def _set_cookies(response) -> dict[str, str]:
    return {line.split("=", 1)[0]: line for line in response.headers.get_list("set-cookie")}


@pytest.mark.parametrize(
    ("scheme", "headers", "secure"),
    [
        ("http", {}, False),
        ("https", {}, True),
        # A proxy that terminates HTTPS and is not listed: the browser's Origin still says it.
        ("http", {"Origin": "https://testserver"}, True),
        ("http", {"Origin": "http://testserver"}, False),
        # The header alone is a client's word.
        ("http", {"X-Forwarded-Proto": "https"}, False),
    ],
)
def test_cookie_flags(client, scheme, headers, secure):
    path = "Path=/vibonomics" if "/vibonomics" in str(client.base_url) else "Path=/"
    browser = TestClient(client.app, base_url=str(client.base_url).replace("http", scheme, 1))
    cookies = _set_cookies(browser.post("/api/auth/login", json={"password": "hunter2"}, headers=headers))
    assert set(cookies) == {"vibonomics_sid", "vibonomics_device"}
    for line in cookies.values():
        assert "HttpOnly" in line and "SameSite=lax" in line and line.split("; ").count(path) == 1
        assert ("Secure" in line) is secure


def test_logging_out_ends_a_copied_session_and_leaves_the_others(client):
    from vibonomics.api import auth

    thief, other = (TestClient(client.app, base_url=str(client.base_url)) for _ in range(2))
    assert client.post("/api/auth/login", json={"password": "hunter2"}).status_code == 200
    thief.cookies.set(auth.COOKIE, client.cookies[auth.COOKIE])
    assert other.post("/api/auth/login", json={"password": "hunter2"}).status_code == 200
    assert thief.get("/api/providers").status_code == 200

    assert client.post("/api/auth/logout").status_code == 200
    assert client.get("/api/providers").status_code == 401
    assert thief.get("/api/providers").status_code == 401
    assert other.get("/api/providers").status_code == 200

    auth._revoked = None  # as after a restart: the list is read back from the database
    assert thief.get("/api/providers").status_code == 401
    assert other.get("/api/providers").status_code == 200


def test_a_logout_without_a_session_stores_nothing(client):
    from vibonomics.api import auth

    before = dict(auth._revoked_sessions())
    client.cookies.set(auth.COOKIE, "forged")
    assert client.post("/api/auth/logout").status_code == 200
    assert auth._revoked_sessions() == before


def test_a_session_expires(client, monkeypatch):
    from vibonomics.api import auth

    assert client.post("/api/auth/login", json={"password": "hunter2"}).status_code == 200
    monkeypatch.setattr(auth, "MAX_AGE", -1)
    assert client.get("/api/providers").status_code == 401


def test_the_device_cookie_is_not_a_session(client):
    from vibonomics.api import auth

    assert client.post("/api/auth/login", json={"password": "hunter2"}).status_code == 200
    device = client.cookies[auth.DEVICE_COOKIE]
    visitor = TestClient(client.app, base_url=str(client.base_url))
    visitor.cookies.set(auth.DEVICE_COOKIE, device)
    assert visitor.get("/api/providers").status_code == 401
    visitor.cookies.set(auth.COOKIE, device)
    assert visitor.get("/api/providers").status_code == 401


# -- changes sent by another site -------------------------------------------------------------------------------------


@pytest.mark.parametrize("headers", [{"Sec-Fetch-Site": "cross-site"}, {"Origin": "https://evil.example.net"}])
def test_another_site_cannot_log_in_log_out_or_change_anything(client, headers):
    assert client.post("/api/auth/login", json={"password": "hunter2"}).status_code == 200
    for path in ("/api/auth/login", "/api/auth/logout", "/api/refresh"):
        assert client.post(path, json={}, headers=headers).status_code == 403, path
    assert client.get("/api/providers").status_code == 200


@pytest.mark.parametrize(
    ("host", "headers", "status"),
    [
        # Another service on the same host name. Over plain HTTP the browser sends no Sec-Fetch-Site.
        ("nas.lan:2289", {"Origin": "http://nas.lan:8080"}, 403),
        ("nas.lan:2289", {"Origin": "http://nas.lan"}, 403),
        ("nas.lan:2289", {"Origin": "http://nas.lan:8080", "Sec-Fetch-Site": "same-site"}, 403),
        ("app.example.com", {"Origin": "https://app.example.com:8443"}, 403),
        # Another site under the listed wildcard.
        ("app.example.com", {"Origin": "https://evil.example.com"}, 403),
        ("app.example.com", {"Origin": "https://evil.example.com", "Sec-Fetch-Site": "same-site"}, 403),
        # The app's own page, straight and behind a proxy that rewrites Host.
        ("nas.lan:2289", {"Origin": "http://nas.lan:2289"}, 200),
        ("app.example.com", {"Origin": "https://app.example.com", "Sec-Fetch-Site": "same-origin"}, 200),
        ("nas.lan:2289", {"Origin": "https://vibonomics.example.net"}, 200),
        ("nas.lan:2289", {"Origin": "https://vibonomics.example.net:8443"}, 403),
    ],
)
def test_only_the_apps_own_page_may_write(client, monkeypatch, host, headers, status):
    monkeypatch.setenv("VIBONOMICS_ALLOWED_HOSTS", "nas.lan,*.example.com,vibonomics.example.net")
    get_config.cache_clear()
    response = client.post("/api/auth/logout", headers={"Host": host, **headers})
    assert response.status_code == status


def test_turning_the_host_check_off_does_not_let_other_sites_write(client, monkeypatch):
    monkeypatch.setenv("VIBONOMICS_ALLOWED_HOSTS", "*")
    get_config.cache_clear()
    refused = client.post("/api/refresh", json={}, headers={"Origin": "https://evil.example.net"})
    assert refused.status_code == 403


# -- the limit on wrong passwords -------------------------------------------------------------------------------------


@pytest.fixture
def clock(monkeypatch):
    class Clock:
        now = 1000.0

    monkeypatch.setattr(limiter, "_clock", lambda: Clock.now)
    return Clock


def _from(client: TestClient, address: str, trusted: str = "") -> TestClient:
    """A new browser at ``address``, behind uvicorn's own proxy handling when ``trusted`` names a proxy."""
    app = ProxyHeadersMiddleware(client.app, trusted_hosts=trusted) if trusted else client.app
    return TestClient(app, base_url=str(client.base_url), client=(address, 50000))


def _guess(browser: TestClient, password: str = "wrong", **headers: str):
    named = {name.replace("_", "-"): value for name, value in headers.items()}
    return browser.post("/api/auth/login", json={"password": password}, headers=named)


def test_the_right_password_is_refused_like_a_wrong_one_while_waiting(client, clock):
    attacker = _from(client, "8.8.8.8")
    assert [_guess(attacker).status_code for _ in range(6)] == [401] * 5 + [429]
    wrong, right = _guess(attacker), _guess(attacker, "hunter2")
    assert (wrong.status_code, wrong.json()) == (right.status_code, right.json())
    assert right.json() == {"detail": "Too many failed logins. Try again in 30 seconds."}
    assert right.headers["retry-after"] == "30"
    assert not right.headers.get_list("set-cookie")


def test_only_the_guessing_address_waits_and_not_for_ever(client, clock):
    attacker = _from(client, "8.8.8.8")
    for _ in range(5):
        _guess(attacker)
    assert _guess(attacker).status_code == 429
    assert _guess(_from(client, "1.1.1.1"), "hunter2").status_code == 200
    clock.now += 31
    assert _guess(attacker, "hunter2").status_code == 200


def test_a_forged_forwarded_header_does_not_give_a_new_allowance(client, clock):
    attacker = _from(client, "8.8.8.8")
    codes = [_guess(attacker, X_Forwarded_For=f"9.9.9.{i}").status_code for i in range(7)]
    assert codes == [401] * 5 + [429] * 2


def test_a_forged_forwarded_header_does_not_help_when_a_proxy_is_trusted_either(client, clock):
    # Straight to the port, not through the proxy.
    direct = _from(client, "8.8.8.8", trusted="192.0.2.2")
    assert [_guess(direct, X_Forwarded_For=f"9.9.9.{i}").status_code for i in range(6)][-1] == 429
    # Through the proxy, which appends the address it saw to whatever the client sent.
    via = _from(client, "192.0.2.2", trusted="192.0.2.2")
    codes = [_guess(via, X_Forwarded_For=f"9.9.8.{i}, 8.8.4.4").status_code for i in range(6)]
    assert codes == [401] * 5 + [429]
    # Another visitor behind the same proxy is counted apart.
    assert _guess(via, "hunter2", X_Forwarded_For="1.1.1.1").status_code == 200


def test_many_addresses_together_are_limited_but_a_known_browser_still_gets_in(client, clock):
    owner = _from(client, "1.1.1.1")
    assert _guess(owner, "hunter2").status_code == 200
    assert owner.post("/api/auth/logout").status_code == 200
    for i in range(100):
        assert _guess(_from(client, f"8.8.{i}.8")).status_code == 401
    assert _guess(_from(client, "8.9.9.9"), "hunter2").status_code == 429
    assert _guess(owner, "hunter2").status_code == 200
    clock.now += 15 * 60 + 1
    assert _guess(_from(client, "8.9.9.9"), "hunter2").status_code == 200


def test_a_known_browser_has_its_own_limit_and_a_forged_device_cookie_none(client, clock):
    from vibonomics.api import auth

    owner = _from(client, "1.1.1.1")
    assert _guess(owner, "hunter2").status_code == 200
    assert [_guess(owner).status_code for _ in range(6)] == [401] * 5 + [429]
    forger = _from(client, "8.8.8.8")
    codes = []
    for i in range(6):
        forger.cookies.set(auth.DEVICE_COOKIE, f"forged-{i}")
        codes.append(_guess(forger).status_code)
    assert codes[-1] == 429


def test_a_device_cookie_from_an_old_password_is_worth_nothing(client, clock, monkeypatch):
    from vibonomics.api import auth

    before = _from(client, "8.8.8.8")
    assert _guess(before, "hunter2").status_code == 200
    monkeypatch.setenv("VIBONOMICS_PASSWORD", "a-new-password")
    get_config.cache_clear()
    request = SimpleNamespace(cookies=before.cookies)
    assert auth._cookie_id(request.cookies[auth.DEVICE_COOKIE], "vibonomics-device", 10**9) is None
