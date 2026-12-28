"""Optional password protection (set ``VIBONOMICS_PASSWORD``). Off by default.

When enabled, every ``/api`` route except the auth endpoints and ``/ping`` needs a signed session
cookie. Put Vibonomics behind your reverse proxy's auth instead if you already have one.

With ``VIBONOMICS_OPEN_READ`` as well, visitors without a session can read models, prices, scores and test results:
the routes in ``VISITOR_ROUTES`` and nothing else, reads included. A new route is therefore protected until it is
listed here, and ``tests/test_visitor_view.py`` pins the list and every field a visitor gets.
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import re
import secrets
import threading
import time
from functools import lru_cache
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request, Response
from itsdangerous import BadSignature, URLSafeTimedSerializer
from pydantic import BaseModel

from ..config import get_config
from ..crypto import derive_secret
from ..db import session_scope
from ..hosts import host_patterns, parse_host
from ..login_limit import client_keys, limiter
from ..orm import Setting
from .capped import capped_route

log = logging.getLogger(__name__)

# Not the 1.x name: a cookie left over from there has another path and would hide this one.
COOKIE = "vibonomics_sid"
MAX_AGE = 30 * 24 * 3600
# Marks a browser that has logged in before. It grants nothing; it only keeps that browser out of the limit that all
# clients share (``login_limit.py``).
DEVICE_COOKIE = "vibonomics_device"
DEVICE_MAX_AGE = 365 * 24 * 3600
REVOKED_KEY = "revoked_sessions"

READ_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
# What a visitor without a session may call when ``VIBONOMICS_OPEN_READ`` is on. A route here that holds more than a
# visitor may see checks ``is_authenticated`` and builds the visitor's answer from named fields.
VISITOR_ROUTES = frozenset(
    {
        ("GET", "/api/evals/runs"),
        ("GET", "/api/evals/runs/{run_id}"),
        ("GET", "/api/evals/suites"),
        ("GET", "/api/events"),
        ("GET", "/api/models"),
        ("GET", "/api/models/{model_pk}"),
        ("GET", "/api/models/{model_pk}/snippets"),
        ("GET", "/api/presets/state"),
        ("GET", "/api/refresh/status"),
        ("GET", "/api/settings"),
        ("GET", "/api/system/status"),
        ("POST", "/api/models/value"),
    }
)
_VISITOR_PATTERNS = tuple(
    (method, re.compile(re.sub(r"\{\w+\}", "[^/]+", template))) for method, template in sorted(VISITOR_ROUTES)
)

# Anyone may post here, so the body is small enough that parsing it costs nothing.
MAX_LOGIN_BYTES = 4096

router = APIRouter(prefix="/api/auth", tags=["auth"], route_class=capped_route(MAX_LOGIN_BYTES))


@lru_cache(maxsize=2)
def _serializer(salt: str = "vibonomics-session") -> URLSafeTimedSerializer:
    # Derived from the encryption key so nothing extra needs configuring.
    return URLSafeTimedSerializer(derive_secret("session"), salt=salt)


def auth_enabled() -> bool:
    return bool(get_config().password)


def open_read() -> bool:
    """Whether visitors without a session may read; meaningless without a password."""
    return auth_enabled() and get_config().open_read


def anonymous_allowed(method: str, path: str) -> bool:
    """Whether a request with no session may go through when reading is open."""
    return any(method == m and pattern.fullmatch(path) for m, pattern in _VISITOR_PATTERNS)


def _host_key(netloc: str) -> str:
    host = netloc.strip().lower()
    for default_port in (":80", ":443"):
        if host.endswith(default_port):
            return host[: -len(default_port)]
    return host


def _origin_is_ours(origin: str, request: Request) -> bool:
    """Whether an ``Origin`` header names this app: the Host header or a proxy's X-Forwarded-Host, port included.

    A listed host counts too, for a proxy that rewrites Host and names the original nowhere. Then the ``Origin`` must
    have no port of its own and be listed by its full name: another port is another service, and ``*.example.com`` is
    everyone under it.

    A page on another site cannot set X-Forwarded-Host on a request it sends without a CORS preflight, which the API
    never answers, so trusting it here lets a proxy that rewrites Host through without opening a cross-site hole.
    """
    try:
        parts = urlsplit(origin)
    except ValueError:
        return False
    if not parts.netloc:  # "null": a sandboxed frame or a redirect that hid the page's origin
        return False
    ours = [request.headers.get("host", ""), *request.headers.getlist("x-forwarded-host")]
    names = {_host_key(name) for value in ours for name in value.split(",") if name.strip()}
    if _host_key(parts.netloc) in names:
        return True
    origin_host = parse_host(parts.netloc)
    if origin_host is None or ":" in _host_key(parts.netloc).rpartition("]")[2]:
        return False
    if origin_host == parse_host(request.headers.get("host", "")):
        return False  # Host was not rewritten, and its port differs
    return origin_host in host_patterns(get_config().allowed_hosts)


def is_cross_site_write(request: Request) -> bool:
    """Whether a request that changes something was sent by a page on another site.

    The body-less POSTs are "simple requests", so a page anywhere can fire them with a form or a no-cors fetch, and
    the browser adds the session cookie if its SameSite rules allow it (or there is no password at all). The browser
    says where the page came from, and a page cannot forge either header:

    - ``Sec-Fetch-Site`` decides when it is sent. Browsers send it only to HTTPS and localhost, so over plain HTTP
      to a LAN address it is missing and ``Origin`` has to decide. ``same-site`` is refused like ``cross-site``: it is
      another port or another name under the same domain.
    - A request with neither header is a script such as curl, which is how the status-line command posts.
    """
    if request.method in READ_METHODS:
        return False
    site = request.headers.get("sec-fetch-site", "").strip().lower()
    if site:
        return site not in {"same-origin", "none"}
    origin = request.headers.get("origin")
    return origin is not None and not _origin_is_ours(origin, request)


def _session_value() -> str:
    """What a session or device cookie is tied to: a digest of the password it was issued under.

    Changing ``VIBONOMICS_PASSWORD`` then ends every session, without rotating the secret key (which would
    make every stored provider key unreadable).
    """
    password = _bytes(get_config().password or "")
    return hmac.new(derive_secret("session-password").encode(), password, hashlib.sha256).hexdigest()[:32]


def _issue(salt: str) -> str:
    return _serializer(salt).dumps({"p": _session_value(), "id": secrets.token_urlsafe(16)})


def _cookie_id(token: str | None, salt: str, max_age: int) -> str | None:
    """The id in a cookie this app signed under the current password, or None."""
    if not token:
        return None
    try:
        value = _serializer(salt).loads(token, max_age=max_age)
    except BadSignature:
        return None
    if not isinstance(value, dict) or not isinstance(value.get("p"), str) or not isinstance(value.get("id"), str):
        return None
    return value["id"] if hmac.compare_digest(value["p"], _session_value()) else None


def _session_id(request: Request) -> str | None:
    return _cookie_id(request.cookies.get(COOKIE), "vibonomics-session", MAX_AGE)


# Logged-out session ids and when their cookies expire. The database row is the record; this is its copy.
_revoked: dict[str, float] | None = None
_revoked_lock = threading.Lock()


def _revoked_sessions() -> dict[str, float]:
    global _revoked
    if _revoked is None:
        with _revoked_lock, session_scope() as session:
            row = session.get(Setting, REVOKED_KEY)
            _revoked = dict(row.value) if row is not None else {}
    return _revoked


def _revoke(session_id: str) -> None:
    global _revoked
    _revoked_sessions()
    with _revoked_lock, session_scope() as session:
        now = time.time()
        kept = {k: until for k, until in (_revoked or {}).items() if until > now}
        kept[session_id] = now + MAX_AGE
        session.merge(Setting(key=REVOKED_KEY, value=kept))
        session.commit()
        _revoked = kept


def is_authenticated(request: Request) -> bool:
    if not auth_enabled():
        return True
    session_id = _session_id(request)
    return session_id is not None and session_id not in _revoked_sessions()


class LoginIn(BaseModel):
    password: str


class AuthStatus(BaseModel):
    enabled: bool
    authenticated: bool
    open_read: bool = False


@router.get("/status", response_model=AuthStatus)
def status(request: Request) -> AuthStatus:
    return AuthStatus(enabled=auth_enabled(), authenticated=is_authenticated(request), open_read=open_read())


def _bytes(password: str) -> bytes:
    return password.encode("utf-8", "surrogatepass")  # JSON can carry half a character, which plain UTF-8 refuses


def _same_password(given: str, expected: str) -> bool:
    # Digests, so the time taken does not depend on the length of either.
    return hmac.compare_digest(hashlib.sha256(_bytes(given)).digest(), hashlib.sha256(_bytes(expected)).digest())


def _wait_text(seconds: int) -> str:
    if seconds < 90:
        return f"{seconds} second{'' if seconds == 1 else 's'}"
    return f"{-(-seconds // 60)} minutes"


def _cookie_path() -> str:
    """The app's own path, so that other apps on the same host name are not sent the cookies."""
    return get_config().url_base or "/"


def _over_https(request: Request) -> bool:
    """Whether the browser reached the app over HTTPS.

    A proxy's X-Forwarded-Proto counts only from a listed proxy. The browser's own ``Origin`` says it too, so a
    proxy nobody listed does not leave the cookie without its Secure flag.
    """
    return request.url.scheme == "https" or request.headers.get("origin", "").lower().startswith("https://")


@router.post("/login", response_model=AuthStatus, responses={429: {"description": "Too many failed logins"}})
def login(body: LoginIn, response: Response, request: Request) -> AuthStatus:
    expected = get_config().password
    if not expected:
        return AuthStatus(enabled=False, authenticated=True)
    keys = client_keys(request.client.host if request.client else None)
    address = keys[0]
    device = _cookie_id(request.cookies.get(DEVICE_COOKIE), "vibonomics-device", DEVICE_MAX_AGE)
    passed, wait = limiter.attempt(
        [f"device {device}"] if device else keys,
        known_browser=device is not None,
        check=lambda: _same_password(body.password, expected),
    )
    if wait:
        log.warning("Login refused for %s: too many failed logins, %d s to wait", address, wait)
        raise HTTPException(
            status_code=429,
            detail=f"Too many failed logins. Try again in {_wait_text(wait)}.",
            headers={"Retry-After": str(wait)},
        )
    if not passed:
        log.warning("Failed login from %s", address)
        raise HTTPException(status_code=401, detail="Wrong password")
    secure = _over_https(request)
    response.set_cookie(
        COOKIE,
        _issue("vibonomics-session"),
        max_age=MAX_AGE,
        httponly=True,
        samesite="lax",
        secure=secure,
        path=_cookie_path(),
    )
    if device is None:
        response.set_cookie(
            DEVICE_COOKIE,
            _issue("vibonomics-device"),
            max_age=DEVICE_MAX_AGE,
            httponly=True,
            samesite="lax",
            secure=secure,
            path=_cookie_path(),
        )
    return AuthStatus(enabled=True, authenticated=True, open_read=open_read())


@router.post("/logout", response_model=AuthStatus)
def logout(request: Request, response: Response) -> AuthStatus:
    """End this session: the cookie goes, and a copy of it stops working too."""
    if auth_enabled() and (session_id := _session_id(request)):
        _revoke(session_id)
    response.delete_cookie(COOKIE, path=_cookie_path())
    return AuthStatus(enabled=auth_enabled(), authenticated=False, open_read=open_read())
