"""Which requests are served at all: the Host check, the no-password rule, the body cap and the response headers."""

from __future__ import annotations

import base64
import hashlib
import http.client
import logging
import os
import re
import socket
import subprocess
import sys
import threading
import time

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from vibonomics import app as app_module
from vibonomics import front_door
from vibonomics.app import create_app
from vibonomics.config import get_config
from vibonomics.db import init_db
from vibonomics.front_door import MAX_BODY_BYTES
from vibonomics.hosts import host_allowed, host_patterns, parse_host, show_origin, url_origin

HTML = "<html><head><base href='__URL_BASE__/'><script>\nboot('é')\n</script></head><body></body></html>"
SETTINGS = (
    "VIBONOMICS_PASSWORD",
    "VIBONOMICS_ALLOWED_HOSTS",
    "VIBONOMICS_ALLOW_NO_PASSWORD",
    "VIBONOMICS_OPEN_READ",
    "VIBONOMICS_URL_BASE",
    "VIBONOMICS_FORWARDED_ALLOW_IPS",
)


@pytest.fixture
def start(monkeypatch, tmp_path):
    """Builds the app under the given settings, with a built UI in place."""
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text(HTML, encoding="utf-8")
    (tmp_path / "assets" / "app.js").write_text("1", encoding="utf-8")
    monkeypatch.setenv("VIBONOMICS_STATIC_DIR", str(tmp_path))
    init_db()

    def build(client: str = "192.168.1.9", **settings: str) -> TestClient:
        for name in SETTINGS:
            monkeypatch.delenv(name, raising=False)
        for name, value in settings.items():
            monkeypatch.setenv(f"VIBONOMICS_{name}", value)
        get_config.cache_clear()
        return TestClient(create_app(), client=(client, 50000))

    yield build
    get_config.cache_clear()


# -- the Host check ---------------------------------------------------------------------------------------------------

ROUTES = ["/", "/ping", "/assets/app.js", "/no/such/page", "/api/auth/status", "/api/providers", "/api/openapi.json"]


@pytest.mark.parametrize("base", ["", "/vibonomics"], ids=["root", "url-base"])
@pytest.mark.parametrize("password", ["", "a-long-password"], ids=["open", "password"])
def test_a_rebinding_page_reaches_no_route(start, base, password):
    client = start(URL_BASE=base, PASSWORD=password, OPEN_READ="1", ALLOW_NO_PASSWORD="1")
    for path in [*ROUTES, *(base + route for route in ROUTES)]:
        refused = client.get(path, headers={"Host": "rebound.example.net:2289"})
        assert refused.status_code == 400, path
        assert "VIBONOMICS_ALLOWED_HOSTS" in refused.text
    login = client.post("/api/auth/login", json={"password": password}, headers={"Host": "rebound.example.net"})
    assert login.status_code == 400


def test_a_websocket_under_a_foreign_name_is_closed(start):
    with (
        pytest.raises(WebSocketDisconnect) as closed,
        start().websocket_connect("/api/events", headers={"Host": "rebound.example.net"}),
    ):
        pass
    assert closed.value.code == 1008


@pytest.mark.parametrize("base", ["", "/vibonomics"], ids=["root", "url-base"])
@pytest.mark.parametrize("listed", ["", "vibonomics.example.com"], ids=["default", "listed"])
def test_the_container_healthcheck_gets_in(start, base, listed):
    client = start(client="127.0.0.1", URL_BASE=base, ALLOWED_HOSTS=listed)
    for host in ("127.0.0.1:2289", "localhost:2289", "[::1]:2289"):
        assert client.get("/ping", headers={"Host": host}).text == "pong"


@pytest.mark.parametrize(
    ("host", "allowed"),
    [
        ("localhost", True),
        ("127.0.0.1", True),
        ("192.168.1.20", True),
        ("203.0.113.5", True),
        ("2001:db8::5", True),
        ("nas", True),
        ("nas.local", True),
        ("nas.home.arpa", True),
        ("vibonomics.example.com", False),
        ("localhost.example.com", False),
        ("192.168.1.20.example.com", False),
        ("0x7f.1", False),
        ("notlocal", True),
        ("evil.notlocal", False),
    ],
)
def test_hosts_answered_with_no_list(host, allowed):
    assert host_allowed(host, ()) is allowed


@pytest.mark.parametrize(
    ("entry", "host", "allowed"),
    [
        ("vibonomics.example.com", "vibonomics.example.com", True),
        ("Vibonomics.Example.com:2289", "vibonomics.example.com", True),
        ("vibonomics.example.com", "www.vibonomics.example.com", False),
        ("*.example.com", "a.b.example.com", True),
        ("*.example.com", "example.com", False),
        ("*.example.com", "evilexample.com", False),
        ("192.168.1.20", "192.168.1.20", True),
        ("192.168.1.20", "192.168.1.21", False),
        ("192.168.1.20:2289", "192.168.1.20", True),
        ("2001:DB8:0::5", "2001:db8::5", True),
        ("[2001:db8::5]:2289", "2001:db8::5", True),
        ("2001:db8::5", "2001:db8::6", False),
        ("vibonomics.example.com", "nas", False),
        ("vibonomics.example.com", "localhost", True),
        ("*", "anything.example.net", True),
    ],
)
def test_hosts_answered_with_a_list(entry, host, allowed):
    assert host_allowed(host, (entry,)) is allowed


@pytest.mark.parametrize("entry", ["https://a.example.com", "a.example.com/x", "*example.com", "a b", "*.", "[::1"])
def test_a_bad_entry_stops_the_start(start, entry):
    with pytest.raises(ValueError, match="VIBONOMICS_ALLOWED_HOSTS"):
        start(ALLOWED_HOSTS=entry)
    assert host_patterns(("a.example.com",)) == ("a.example.com",)


@pytest.mark.parametrize(
    ("header", "host"),
    [
        ("A.Example.com:2289", "a.example.com"),
        ("a.example.com.", "a.example.com"),
        ("[2001:DB8::5]:80", "2001:db8::5"),
        ("2001:db8::5", None),
        ("[nonsense]", None),
        ("good.example@evil.example", None),
        ("good.example/evil", None),
        ("a.example:80:90", None),
        ("a.example, b.example", None),
        ("", None),
        ("a" * 60000 + "!", None),
    ],
)
def test_parsing_a_host_header(header, host):
    assert parse_host(header) == host


# -- no password ------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("base", ["", "/vibonomics"], ids=["root", "url-base"])
@pytest.mark.parametrize(
    ("client", "headers"),
    [
        # What the app receives when a proxy or Docker hides the visitor: nothing here says "internet".
        ("127.0.0.1", {"Host": "127.0.0.1:2289"}),  # nginx's plain proxy_pass
        ("172.18.0.5", {"Host": "vibonomics:2289"}),  # a proxy in a container beside it
        ("172.18.0.1", {"Host": "localhost"}),  # through the Docker gateway, with a Host the attacker wrote
        ("192.168.1.9", {"Host": "nas.lan"}),
        ("8.8.8.8", {"Host": "8.8.8.8:2289"}),
        ("8.8.8.8", {"Host": "vibonomics.example.com"}),
    ],
)
def test_without_a_password_nobody_is_served(start, base, client, headers):
    app = start(client=client, URL_BASE=base, ALLOWED_HOSTS="", OPEN_READ="1")
    for path in ("/", "/assets/app.js", "/api/providers", "/api/settings", "/api/auth/status", "/ping/x", "//ping"):
        refused = app.get(base + path, headers=headers)
        assert refused.status_code == 403, path
        assert "VIBONOMICS_PASSWORD" in refused.text and "VIBONOMICS_ALLOW_NO_PASSWORD" in refused.text
    for path in ("/api/refresh", "/api/auth/login", "/api/subscription/ingest/claude"):
        assert app.post(base + path, json={}, headers=headers).status_code == 403, path


def test_without_a_password_a_websocket_is_closed(start):
    with pytest.raises(WebSocketDisconnect), start().websocket_connect("/api/events"):
        pass


@pytest.mark.parametrize("base", ["", "/vibonomics"], ids=["root", "url-base"])
def test_without_a_password_the_healthcheck_still_passes(start, base):
    app = start(client="127.0.0.1", URL_BASE=base)
    for path in ("/ping", f"{base}/ping"):
        assert app.get(path, headers={"Host": "127.0.0.1:2289"}).text == "pong"


def test_the_opt_in_serves_everyone_without_a_password(start):
    for client in ("127.0.0.1", "192.168.1.9", "8.8.8.8"):
        assert start(client=client, ALLOW_NO_PASSWORD="1").get("/api/providers").status_code == 200
    app = start(ALLOW_NO_PASSWORD="1", ALLOWED_HOSTS="vibonomics.example.com")
    assert app.get("/api/providers", headers={"Host": "vibonomics.example.com"}).status_code == 200
    assert app.get("/api/providers", headers={"Host": "rebound.example.net"}).status_code == 400


def test_with_a_password_the_internet_gets_the_login(start):
    client = start(client="8.8.8.8", ALLOWED_HOSTS="vibonomics.example.com", PASSWORD="a-long-password")
    headers = {"Host": "vibonomics.example.com"}
    assert client.get("/", headers=headers).status_code == 200
    assert client.get("/api/providers", headers=headers).status_code == 401
    assert client.post("/api/auth/login", json={"password": "a-long-password"}, headers=headers).status_code == 200


@pytest.mark.parametrize(
    ("settings", "says"),
    [
        ({}, "every request is refused"),
        ({"ALLOW_NO_PASSWORD": "1"}, "anyone who can reach this port"),
        ({"PASSWORD": "short"}, "shorter than 12"),
        ({"PASSWORD": "a-long-password", "ALLOWED_HOSTS": "*"}, "Host check is off"),
        ({"PASSWORD": "a-long-password", "FORWARDED_ALLOW_IPS": "*"}, "login limit per client can be avoided"),
    ],
)
def test_the_log_names_what_is_open(start, caplog, settings, says):
    start(**settings)
    with caplog.at_level(logging.WARNING):
        app_module._warn_about_exposure()
    assert says in caplog.text
    assert "short" not in caplog.text.replace("shorter", "")


def test_a_safe_setup_logs_no_warning(start, caplog):
    start(PASSWORD="a-long-password", ALLOWED_HOSTS="vibonomics.example.com", FORWARDED_ALLOW_IPS="192.0.2.2")
    with caplog.at_level(logging.WARNING):
        app_module._warn_about_exposure()
    assert not caplog.records


def test_an_unlisted_proxy_is_named_once(start, caplog):
    client = start(client="192.168.1.2", PASSWORD="a-long-password")
    with caplog.at_level(logging.WARNING):
        for _ in range(3):
            client.get("/ping", headers={"X-Forwarded-For": "192.168.1.50"})
    assert caplog.text.count("Ignored X-Forwarded-For from 192.168.1.2,") == 1


# -- header cap -------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "headers",
    [
        {"X-Real-IP": "1," * 5000},
        {"X-Forwarded-For": "1," * 5000},
        {"X-Forwarded-Host": "a," * 5000},
        {"X-Forwarded-Proto": "a," * 5000},
        {"Forwarded": "for=1," * 1000},
        {"Host": "a" * 5000},
        {"Cookie": "a=b; " * 10000},
        {f"X-{i}": "1" for i in range(300)},
    ],
    ids=lambda h: next(iter(h)),
)
def test_oversized_headers_are_refused_before_anything_reads_them(start, monkeypatch, headers):
    client = start(PASSWORD="a-long-password", FORWARDED_ALLOW_IPS="192.168.1.9")
    monkeypatch.setattr("vibonomics.front_door.parse_ip", lambda _v: pytest.fail("parsed"))
    monkeypatch.setattr(front_door, "FrontDoor", lambda _app: pytest.fail("reached"))
    response = client.get("/ping", headers=headers)
    assert response.status_code == 431
    assert response.headers["x-content-type-options"] == "nosniff"


def test_a_long_content_length_is_refused(start):
    client = start(PASSWORD="a-long-password")
    response = client.post("/api/auth/login", headers={"Content-Length": "9" * 5000}, content=b"")
    assert response.status_code == 413


def test_only_the_last_forwarded_entries_are_parsed(start, monkeypatch):
    client = start(PASSWORD="a-long-password", FORWARDED_ALLOW_IPS="192.168.1.9")
    calls = []
    real = front_door.parse_ip
    monkeypatch.setattr(front_door, "parse_ip", lambda v: calls.append(v) or real(v))
    assert client.get("/ping", headers={"X-Real-IP": "1," * 900, "X-Forwarded-For": "8.8.8.8"}).status_code == 200
    assert len(calls) <= front_door.MAX_FORWARDED_ENTRIES


PW = "a-long-password"


class Server:
    """The app under uvicorn, started as the container starts it, with one event loop for everyone."""

    def __init__(self, tmp_path, **settings: str) -> None:
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            self.port = probe.getsockname()[1]
        env = {k: v for k, v in os.environ.items() if not k.startswith("VIBONOMICS_")}
        env |= {
            "VIBONOMICS_CONFIG_DIR": str(tmp_path),
            "VIBONOMICS_HOST": "127.0.0.1",
            "VIBONOMICS_PORT": str(self.port),
            **{f"VIBONOMICS_{name}": value for name, value in settings.items()},
        }
        # No start-up refresh: a test makes no request of its own to the network.
        code = (
            "import vibonomics.app as a\n"
            "async def none(*_a, **_k): pass\n"
            "a._startup_work = none\n"
            "from vibonomics.__main__ import main\n"
            "main()\n"
        )
        self._log = (tmp_path / "log").open("wb")
        self._process = subprocess.Popen([sys.executable, "-c", code], env=env, stdout=self._log, stderr=self._log)

    def __enter__(self) -> Server:
        deadline = time.monotonic() + 60
        while True:
            try:
                self.ping()
                return self
            except OSError:
                if time.monotonic() > deadline or self._process.poll() is not None:
                    self.__exit__()
                    raise
                time.sleep(0.2)

    def __exit__(self, *_exc: object) -> None:
        self._process.kill()
        self._process.wait()
        self._log.close()

    def ping(self) -> float:
        """How long another client waits."""
        started = time.perf_counter()
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        connection.request("GET", "/ping")
        assert connection.getresponse().read() == b"pong"
        connection.close()
        return time.perf_counter() - started

    def slowest_ping_during(self, request: bytes, times: int) -> tuple[float, list[bytes]]:
        """The longest anyone else waited while ``request`` was sent ``times`` times at once, and its answers."""
        answers: list[bytes] = []

        def send() -> None:
            with socket.create_connection(("127.0.0.1", self.port), timeout=60) as conn:
                try:
                    conn.sendall(request)
                    answers.append(conn.recv(64))
                except ConnectionError:
                    answers.append(b"")  # refused and closed while it was still sending

        threads = [threading.Thread(target=send) for _ in range(times)]
        for thread in threads:
            thread.start()
        slowest = 0.0
        while any(thread.is_alive() for thread in threads):
            slowest = max(slowest, self.ping())
        for thread in threads:
            thread.join()
        return max(slowest, self.ping()), answers


def test_a_megabyte_of_forwarded_header_does_not_hold_up_another_client(tmp_path):
    head = b"GET /ping HTTP/1.1\r\nHost: localhost\r\nX-Forwarded-For: 8.8.8.8\r\nX-Real-IP: "
    request = head + b"1," * 500_000 + b"\r\nConnection: close\r\n\r\n"
    with Server(tmp_path, PASSWORD=PW, FORWARDED_ALLOW_IPS="127.0.0.1") as server:
        slowest, answers = server.slowest_ping_during(request, 5)
    assert len(answers) == 5 and all(a.startswith(b"HTTP/1.1 431") or a == b"" for a in answers), answers
    # It was about 3 s for each of the five.
    assert slowest < 1.5


def _post(path: str, body: bytes, chunked: bool = False) -> bytes:
    length = b"Transfer-Encoding: chunked" if chunked else b"Content-Length: %d" % len(body)
    head = b"POST %s HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\n%s\r\n" % (path.encode(), length)
    if chunked:
        body = b"%x\r\n%s\r\n0\r\n\r\n" % (len(body), body)
    return head + b"Connection: close\r\n\r\n" + body


JSON_LIST = b"[" + b"1," * 499_999 + b"1]"


@pytest.mark.parametrize("chunked", [False, True], ids=["length", "chunked"])
@pytest.mark.parametrize(
    ("path", "settings"),
    [
        ("/api/auth/login", {"PASSWORD": PW}),
        ("/api/models/value", {"PASSWORD": PW, "OPEN_READ": "1"}),
        ("/api/settings", {"PASSWORD": PW}),  # refused for want of a session
        ("/api/subscription/ingest/claude", {"PASSWORD": PW}),
        # Nobody has to log in here, so no cap is small, and only the size of the answer is left to limit.
        ("/api/refresh", {"ALLOW_NO_PASSWORD": "1"}),
        ("/api/auth/login", {}),
    ],
    ids=["login", "value", "no-session", "ingest", "no-password", "no-password-login"],
)
def test_a_large_json_list_does_not_hold_up_another_client(tmp_path, path, settings, chunked):
    with Server(tmp_path, **settings) as server:
        slowest, answers = server.slowest_ping_during(_post(path, JSON_LIST, chunked), 20)
    assert len(answers) == 20
    assert not any(a.startswith((b"HTTP/1.1 2", b"HTTP/1.1 5")) for a in answers), answers
    # Twenty of these held the login for 6.6 s.
    assert slowest < 2


# -- body cap ---------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("chunked", [False, True])
def test_a_login_body_over_4_kb_is_refused_before_it_is_parsed(start, monkeypatch, chunked):
    client = start(PASSWORD=PW)
    monkeypatch.setattr("vibonomics.api.auth.limiter", None)  # never reached
    body = b'{"password": "' + b"x" * 4096 + b'"}'
    content = iter([body[:2000], body[2000:]]) if chunked else body
    response = client.post("/api/auth/login", content=content, headers={"Content-Type": "application/json"})
    assert (response.status_code, response.json()) == (413, {"detail": "Request too large"})


def test_any_body_over_the_general_cap_is_refused(start):
    body = b'{"kinds": "' + b"x" * MAX_BODY_BYTES + b'"}'
    client = start(ALLOW_NO_PASSWORD="1")
    assert client.post("/api/refresh", content=body).status_code == 413
    # With no declared length FastAPI words a body it could not finish reading as a 400.
    chunks = iter([body[i : i + 65536] for i in range(0, len(body), 65536)])
    json_type = {"Content-Type": "application/json"}
    assert client.post("/api/refresh", content=chunks, headers=json_type).status_code in (400, 413)


@pytest.mark.parametrize("path", ["/api/auth/login", "/api/refresh", "/api/models/value"])
def test_a_validation_error_does_not_repeat_what_was_sent(start, path):
    client = start(PASSWORD=PW)
    client.post("/api/auth/login", json={"password": PW})
    response = client.post(path, json=["MARKER"])
    assert response.status_code == 422
    assert "MARKER" not in response.text
    assert [set(e) for e in response.json()["detail"]] == [{"type", "loc", "msg"}]


# -- response headers -------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("base", ["", "/vibonomics"], ids=["root", "url-base"])
def test_every_response_carries_the_security_headers(start, base):
    client = start(URL_BASE=base, PASSWORD="a-long-password")
    for path in ("/", "/ping", "/assets/app.js", "/api/providers", "/api/auth/status"):
        headers = client.get(base + path).headers
        assert headers["x-content-type-options"] == "nosniff", path
        assert headers["x-frame-options"] == "SAMEORIGIN"
        assert headers["referrer-policy"] == "same-origin"
        assert "frame-ancestors 'self'" in headers["content-security-policy"]
        if path.startswith("/api/"):
            assert headers["cache-control"] == "no-store"
    assert "immutable" in client.get(f"{base}/assets/app.js").headers["cache-control"]


def test_an_unexpected_error_carries_the_security_headers_too(start, monkeypatch):
    client = start(PASSWORD="a-long-password", OPEN_READ="1")

    def broken(_session):
        raise RuntimeError("broken")

    monkeypatch.setattr("vibonomics.api.system.load_settings", broken)
    response = TestClient(client.app, raise_server_exceptions=False).get("/api/system/status")
    assert response.status_code == 500
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "frame-ancestors 'self'" in response.headers["content-security-policy"]


def test_there_is_no_api_docs_page(start):
    client = start(PASSWORD="a-long-password")
    client.post("/api/auth/login", json={"password": "a-long-password"})
    assert client.get("/api/docs").status_code == 404
    assert client.get("/api/openapi.json").status_code == 200


def test_the_page_runs_only_its_own_scripts(start):
    page = start(URL_BASE="/vibonomics", PASSWORD="a-long-password").get("/vibonomics/settings")
    policy = page.headers["content-security-policy"]
    script = re.search(r"<script>(.*?)</script>", page.text, re.DOTALL)[1]
    digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
    directives = dict(d.strip().split(" ", 1) for d in policy.split(";"))
    assert directives["script-src"] == f"'self' 'sha256-{digest}'"
    assert directives["connect-src"] == "'self'"


# -- URL origins ------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("a", "b", "same"),
    [
        ("https://llm.example.com/v1", "HTTPS://LLM.example.com:443/other?x=1", True),
        ("http://llm.example.com", "http://llm.example.com:80/v1", True),
        ("https://llm.example.com./v1", "https://llm.example.com", True),
        ("http://[2001:db8::5]:8000/v1", "http://[2001:DB8:0:0::5]:8000", True),
        ("https://user:pw@llm.example.com", "https://llm.example.com", True),
        ("https://llm.example.com", "http://llm.example.com", False),
        ("https://llm.example.com", "https://llm.example.com:8443", False),
        ("https://llm.example.com", "https://llm.example.com.evil.example", False),
        ("https://llm.example.com", "https://llm.example.com@evil.example/v1", False),
        ("https://llm.example.com", "https://llm.example.com\\@evil.example/v1", False),
        ("https://llm.example.com", "https://evil.example#@llm.example.com", False),
    ],
)
def test_comparing_origins(a, b, same):
    assert (url_origin(a) == url_origin(b)) is same


@pytest.mark.parametrize(
    "url", [None, "", "llm.example.com", "ftp://llm.example.com", "https://", "https://xn--llm-.example.com/v1"]
)
def test_what_is_not_an_origin(url):
    assert url_origin(url) is None


def test_showing_an_origin():
    assert show_origin(url_origin("https://user:pw@llm.example.com:443/v1")) == "https://llm.example.com"
    assert show_origin(url_origin("http://[2001:db8::5]:8000/v1")) == "http://[2001:db8::5]:8000"
