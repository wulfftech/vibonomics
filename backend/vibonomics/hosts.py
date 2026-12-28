"""Host names, addresses and URL origins: how the app parses and compares them.

Kept in one place because each comparison here decides who is served or where a key is sent.
"""

from __future__ import annotations

import ipaddress
import re
from functools import lru_cache

import httpx

IPAddress = ipaddress.IPv4Address | ipaddress.IPv6Address

LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})
# Endings that public DNS does not serve, so no web page can own a name under them.
LOCAL_SUFFIXES = (".localhost", ".local", ".internal", ".home.arpa", ".lan", ".home", ".localdomain", ".test")

_HOST = re.compile(r"(?:\[([0-9a-f:.]+)\]|([a-z0-9_](?:[a-z0-9_.-]*[a-z0-9_])?)\.?)(?::\d{0,5})?", re.IGNORECASE)
_HOST_MAX = 300  # a DNS name is at most 253 characters
_DEFAULT_PORTS = {"http": 80, "https": 443}
# Written out, because Python's is_global calls Teredo and 6to4 private, and those reach the internet.
_PRIVATE_NETWORKS = tuple(
    ipaddress.ip_network(net)
    for net in (
        "10.0.0.0/8",
        "172.16.0.0/12",
        "192.168.0.0/16",
        "127.0.0.0/8",
        "169.254.0.0/16",
        "100.64.0.0/10",
        "::1/128",
        "fe80::/10",
        "fc00::/7",
    )
)


def parse_ip(value: str) -> IPAddress | None:
    """The address in ``value``, with an IPv4 address mapped into IPv6 returned as IPv4."""
    try:
        ip = ipaddress.ip_address(value.strip().split("%")[0])
    except ValueError:
        return None
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        return ip.ipv4_mapped
    return ip


def is_private(ip: IPAddress) -> bool:
    """An address of this machine or of a private network. Everything else counts as the internet."""
    return any(ip in net for net in _PRIVATE_NETWORKS)


def parse_host(value: str) -> str | None:
    """The host in a ``Host`` header: lower case, no port, no brackets, no final dot. None when it is malformed."""
    if len(value) > _HOST_MAX:
        return None
    match = _HOST.fullmatch(value.strip())
    if match is None:
        return None
    if match[1] is not None:
        try:
            return str(ipaddress.IPv6Address(match[1]))
        except ValueError:
            return None
    return str(match[2]).lower()


@lru_cache(maxsize=8)
def host_patterns(entries: tuple[str, ...]) -> tuple[str, ...]:
    """The entries of ``VIBONOMICS_ALLOWED_HOSTS`` in the form ``parse_host`` returns.

    Takes a name, ``*.example.com``, an IPv4 or IPv6 address, any of them with a port, or ``*``. Anything else raises,
    so a typing mistake stops the start instead of being skipped.
    """
    patterns = []
    for entry in entries:
        ip = parse_ip(entry)
        host = "*" if entry == "*" else str(ip) if ip else None
        if host is None and entry.startswith("*."):
            rest = parse_host(entry[2:])
            host = f"*.{rest}" if rest else None
        elif host is None:
            host = parse_host(entry)
        if host is None:
            raise ValueError(
                f"VIBONOMICS_ALLOWED_HOSTS: {entry!r} is not a host name or address. "
                "Use names such as vibonomics.example.com, without http:// or a path."
            )
        patterns.append(host)
    return tuple(patterns)


def matches(host: str, patterns: tuple[str, ...]) -> bool:
    """Whether a listed name or ``*.`` pattern covers ``host``. A bare ``*`` is the caller's to handle."""
    return any(host == p or (p.startswith("*.") and host.endswith(p[1:])) for p in patterns)


def is_local_name(host: str) -> bool:
    """A name that no web page's owner can point here: a single label, or one under a private ending.

    A few top-level domains have had an address of their own, so a single label can be public. Only the operator of
    such a domain could use it for rebinding.
    """
    return "." not in host or host.endswith(LOCAL_SUFFIXES)


def host_allowed(host: str, entries: tuple[str, ...]) -> bool:
    """Whether the app answers to this ``Host``.

    DNS rebinding needs a public name that the attacker controls. With no list the app therefore answers to any IP
    address and to names public DNS does not serve, and every public name has to be listed.
    """
    if host in LOOPBACK_HOSTS:
        return True  # the container's own healthcheck
    patterns = host_patterns(entries)
    if patterns:
        return "*" in patterns or matches(host, patterns)
    return parse_ip(host) is not None or is_local_name(host)


Origin = tuple[str, str, int | None]


def url_origin(url: str | None) -> Origin | None:
    """Scheme, host and port of ``url``, normalised; None when it is not an http or https URL.

    Parsed by httpx, which also sends the requests, so the address compared is the address contacted.
    """
    try:
        parsed = httpx.URL((url or "").strip())
        host = parsed.host.lower().rstrip(".")  # decodes an xn-- label, which can fail too
    except (httpx.InvalidURL, ValueError):
        return None
    if parsed.scheme not in _DEFAULT_PORTS or not host:
        return None
    ip = parse_ip(host)
    return parsed.scheme, str(ip) if ip else host, parsed.port or _DEFAULT_PORTS[parsed.scheme]


def show_origin(origin: Origin) -> str:
    scheme, host, port = origin
    name = f"[{host}]" if ":" in host else host
    return f"{scheme}://{name}" if port == _DEFAULT_PORTS[scheme] else f"{scheme}://{name}:{port}"
