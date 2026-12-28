"""The outermost layer: which requests are served at all, and the headers every response carries.

Plain ASGI, so it covers the API, the static files, ``/ping`` and any websocket alike, with or without a URL base.
"""

from __future__ import annotations

import logging

from fastapi import HTTPException
from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import PlainTextResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from .config import get_config
from .hosts import host_allowed, is_local_name, is_private, parse_host, parse_ip

log = logging.getLogger(__name__)

MAX_BODY_BYTES = 2_000_000
# Reading a header costs time on the one event loop, before any login, so each limit comes before any parsing.
MAX_HEADER_BYTES = 32_768
MAX_HEADERS = 200
MAX_PROXY_HEADER_BYTES = 2_048
MAX_FORWARDED_ENTRIES = 20
_PROXY_HEADERS = frozenset(
    {b"x-forwarded-for", b"x-forwarded-host", b"x-forwarded-proto", b"x-real-ip", b"forwarded", b"host"}
)

BAD_HOST = "This address is not allowed. Add its host name to VIBONOMICS_ALLOWED_HOSTS and restart."
NO_PASSWORD = (
    "No password is set, so only this machine and its private network are served. Set VIBONOMICS_PASSWORD, or "
    "VIBONOMICS_ALLOW_NO_PASSWORD=1 if a proxy in front asks for a login."
)

HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "same-origin",
}
# For everything but the web page, which sets its own.
DEFAULT_CSP = "default-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'"

_WARNED_PROXIES_MAX = 20


def headers_too_large(raw: list[tuple[bytes, bytes]]) -> bool:
    total = proxy = 0
    for name, value in raw:
        size = len(name) + len(value)
        total += size
        if name in _PROXY_HEADERS:
            proxy += size
    return len(raw) > MAX_HEADERS or total > MAX_HEADER_BYTES or proxy > MAX_PROXY_HEADER_BYTES


def _is_public_address(value: str) -> bool:
    ip = parse_ip(value)
    return ip is not None and not is_private(ip)


def _is_local_host(value: str) -> bool:
    """Whether a ``Host`` value names this machine or something on a private network."""
    host = parse_host(value)
    if host is None:
        return False
    ip = parse_ip(host)
    return is_private(ip) if ip else is_local_name(host)


def _forwarded_addresses(headers: Headers) -> list[str]:
    """The last addresses in ``X-Forwarded-For`` and ``X-Real-IP``, without ports. Proxies append, so the last count."""
    values = [*headers.getlist("x-forwarded-for"), *headers.getlist("x-real-ip")]
    entries = [text for entry in ",".join(values).split(",") if (text := entry.strip())]
    return [text if parse_ip(text) else parse_host(text) or text for text in entries[-MAX_FORWARDED_ENTRIES:]]


# Set by a CDN, a tunnel or a proxy that says nothing in X-Forwarded-For.
_OUTSIDE_HEADERS = ("forwarded", "via", "cf-connecting-ip", "true-client-ip")


def seen_from_outside(client: str | None, headers: Headers) -> bool:
    """Whether anything about a request says it came from the internet.

    Used only to refuse, so the forwarded headers count here whoever sent them: a client that invents one can shut
    out nobody but itself.
    """
    if client and _is_public_address(client):
        return True
    if any(name in headers for name in _OUTSIDE_HEADERS):
        return True
    if any(_is_public_address(address) for address in _forwarded_addresses(headers)):
        return True
    names = [headers.get("host", ""), *",".join(headers.getlist("x-forwarded-host")).split(",")]
    return any(not _is_local_host(name) for name in names if name.strip())


class FrontDoor:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app
        self._warned: set[str] = set()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return
        headers = Headers(scope=scope)  # already within the limits, see ``wrap``
        self._warn_about_an_unlisted_proxy(scope, headers)

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                self._add_headers(scope["path"], MutableHeaders(scope=message))
            await send(message)

        refusal = self._refusal(scope, headers)
        if refusal is None:
            await self.app(scope, _capped(receive), send_with_headers)
        elif scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 1008, "reason": ""})
        else:
            await refusal(scope, receive, send_with_headers)

    def _refusal(self, scope: Scope, headers: Headers) -> PlainTextResponse | None:
        cfg = get_config()
        sent = headers.getlist("host")
        host = parse_host(sent[0]) if len(sent) == 1 else None
        if host is None or not host_allowed(host, cfg.allowed_hosts):
            return PlainTextResponse(BAD_HOST, status_code=400)
        client = scope.get("client")
        if not cfg.password and not cfg.allow_no_password and seen_from_outside(client and client[0], headers):
            return PlainTextResponse(NO_PASSWORD, status_code=403)
        length = headers.get("content-length", "")
        if length.isdecimal() and (len(length) > 18 or int(length) > MAX_BODY_BYTES):
            return PlainTextResponse("Request body too large", status_code=413)
        return None

    def _add_headers(self, path: str, headers: MutableHeaders) -> None:
        for name, value in HEADERS.items():
            headers.setdefault(name, value)
        path = path.removeprefix(get_config().url_base)
        headers.setdefault("Content-Security-Policy", DEFAULT_CSP)
        if path.startswith("/api/"):
            headers.setdefault("Cache-Control", "no-store")

    def _warn_about_an_unlisted_proxy(self, scope: Scope, headers: Headers) -> None:
        """Say once per address that its ``X-Forwarded-For`` was ignored.

        The server swaps ``client`` for an address out of the header when it trusts the sender, so a client that is
        not in the header is a sender it does not trust.
        """
        peer = scope["client"][0] if scope.get("client") else None
        if not peer or "x-forwarded-for" not in headers or len(self._warned) >= _WARNED_PROXIES_MAX:
            return
        if peer in self._warned or peer in _forwarded_addresses(headers):
            return
        self._warned.add(peer)
        log.warning(
            "Ignored X-Forwarded-For from %s, which VIBONOMICS_FORWARDED_ALLOW_IPS does not list. If that is your "
            "reverse proxy, add it: until then every visitor behind it shares one login limit.",
            peer,
        )


def _capped(receive: Receive) -> Receive:
    """``receive``, refusing a body with no declared length once it passes the cap."""
    size = 0

    async def capped() -> Message:
        nonlocal size
        message = await receive()
        if message["type"] == "http.request":
            size += len(message.get("body", b""))
            if size > MAX_BODY_BYTES:
                raise HTTPException(status_code=413, detail="Request body too large")
        return message

    return capped


class HeaderLimit:
    """Refuses oversized headers. It is outside everything that reads one, uvicorn's proxy handling included."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] in ("http", "websocket") and headers_too_large(scope["headers"]):
            if scope["type"] == "websocket":
                await send({"type": "websocket.close", "code": 1008, "reason": ""})
            else:
                too_large = PlainTextResponse(
                    "Request headers too large",
                    status_code=431,
                    headers={**HEADERS, "Content-Security-Policy": DEFAULT_CSP},
                )
                await too_large(scope, receive, send)
            return
        await self.app(scope, receive, send)


def wrap(app: ASGIApp) -> ASGIApp:
    """``app`` behind the front door, with ``client`` and ``scheme`` taken from a listed proxy's headers.

    This stands in for uvicorn's own ``proxy_headers`` option, which would read the headers before any limit. It goes
    around the finished app rather than in as middleware, so that Starlette's own 500 answer passes through it too.
    """
    door: ASGIApp = FrontDoor(app)
    if trusted := get_config().forwarded_allow_ips:
        # A client can write these headers itself, and the login limit counts by the address they give.
        door = ProxyHeadersMiddleware(door, trusted_hosts=trusted)  # type: ignore[arg-type,assignment]
    return HeaderLimit(door)
