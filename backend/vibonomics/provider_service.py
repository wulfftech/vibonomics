"""Glue between stored provider configs and adapters (key resolution, env overrides, seeding)."""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import crypto
from .config import env_value
from .hosts import Origin, show_origin, url_origin
from .orm import ProviderConfig
from .providers.base import FetchContext, ProviderAdapter, ProviderSpec, ResolvedProvider
from .providers.registry import ADAPTERS, get_adapter_class


def env_key_origins(spec: ProviderSpec) -> set[Origin]:
    """Where a provider type's environment keys may be sent.

    A built-in type has its provider's own addresses. A custom endpoint has the one named in
    ``VIBONOMICS_CUSTOM_OPENAI_API_KEY_URL``, and none while that is unset.
    """
    if spec.env_key_url:
        urls: tuple[str | None, ...] = (env_value(spec.env_key_url),)
    else:
        urls = (spec.default_base_url, spec.anthropic_base_url, *spec.other_base_urls)
    return {origin for origin in map(url_origin, urls) if origin}


def env_keys_go_to(spec: ProviderSpec, base_url: str | None) -> bool:
    return url_origin((base_url or "").strip() or spec.default_base_url) in env_key_origins(spec)


def _env_keys(spec: ProviderSpec) -> list[str]:
    return [name for name in (spec.env_key, spec.env_mgmt_key, spec.env_extra_key) if env_value(name)]


def _withheld_reason(spec: ProviderSpec, base_url: str | None) -> str | None:
    """What to tell the operator when environment keys are set for this type but not for this address."""
    names = _env_keys(spec)
    if not names or env_keys_go_to(spec, base_url):
        return None
    if not spec.env_key_url:
        own = url_origin(spec.default_base_url)
        where = show_origin(own) if own else spec.default_base_url
        return f"{names[0]} is sent only to {where}. Save a key for this Base URL in Settings, Providers."
    here = url_origin(base_url)
    value = show_origin(here) if here else "its Base URL"
    return (
        f"{names[0]} was not sent to this endpoint. Set {spec.env_key_url}={value} if the key is for it, "
        "or save a key in Settings, Providers."
    )


def withheld_env_keys(session: Session) -> list[str]:
    """One line per enabled provider that an environment key is no longer, or not yet, sent to."""
    lines = []
    for cfg in session.scalars(select(ProviderConfig).where(ProviderConfig.enabled.is_(True))):
        resolved = resolve(cfg)
        if resolved.withheld and not resolved.api_key:
            lines.append(f"Provider {cfg.name}: {resolved.withheld}")
    return lines


def resolve(cfg: ProviderConfig, *, sent_to: str | None = None) -> ResolvedProvider:
    """A stored provider with its keys.

    An environment key is included only when the address the caller contacts is one it was set for. That is the row's
    Base URL, unless the caller names another in ``sent_to`` (the OpenRouter account calls ignore the row's).
    """
    adapter_cls = get_adapter_class(cfg.type)
    address = sent_to if sent_to is not None else cfg.base_url
    withheld = None
    api_key = crypto.decrypt(cfg.api_key_enc)
    mgmt_key = crypto.decrypt(cfg.mgmt_key_enc)
    extra_key = crypto.decrypt(cfg.extra_key_enc)
    if adapter_cls is not None and not (withheld := _withheld_reason(adapter_cls.spec, address)):
        api_key = env_value(adapter_cls.spec.env_key) or api_key
        mgmt_key = env_value(adapter_cls.spec.env_mgmt_key) or mgmt_key
        extra_key = env_value(adapter_cls.spec.env_extra_key) or extra_key
    return ResolvedProvider(
        id=cfg.id,
        type=cfg.type,
        name=cfg.name,
        api_key=_trimmed(api_key),
        mgmt_key=_trimmed(mgmt_key),
        base_url=cfg.base_url,
        options=dict(cfg.options or {}),
        extra_key=_trimmed(extra_key),
        withheld=withheld,
    )


def resolve_draft(
    provider_type: str,
    name: str,
    *,
    api_key: str | None,
    mgmt_key: str | None,
    extra_key: str | None,
    base_url: str | None,
    options: dict[str, Any] | None,
) -> ResolvedProvider:
    """A provider as typed into an unsaved form.

    No environment lookup, unlike ``resolve``: the base URL is the caller's, and an environment key sent to it
    would be a key the operator never agreed to send there. The test must also check the key that was typed.
    """
    return ResolvedProvider(
        id=0,
        type=provider_type,
        name=name,
        api_key=_trimmed(api_key),
        mgmt_key=_trimmed(mgmt_key),
        base_url=(base_url or "").strip() or None,
        options=dict(options or {}),
        extra_key=_trimmed(extra_key),
    )


def _trimmed(secret: str | None) -> str | None:
    """A pasted key often carries a trailing newline, which no API accepts in a header."""
    return (secret or "").strip() or None


def build_adapter(cfg: ProviderConfig, ctx: FetchContext) -> ProviderAdapter | None:
    adapter_cls = get_adapter_class(cfg.type)
    if adapter_cls is None:
        return None
    return adapter_cls(resolve(cfg), ctx)


def env_locked(cfg: ProviderConfig) -> tuple[bool, bool, bool]:
    """Which of a row's three keys come from the environment, and so cannot be edited in the app."""
    adapter_cls = get_adapter_class(cfg.type)
    if adapter_cls is None or not env_keys_go_to(adapter_cls.spec, cfg.base_url):
        return False, False, False
    return (
        bool(env_value(adapter_cls.spec.env_key)),
        bool(env_value(adapter_cls.spec.env_mgmt_key)),
        bool(env_value(adapter_cls.spec.env_extra_key)),
    )


def seed_providers(session: Session) -> None:
    """Create default providers on first run, plus any provider whose key is set via environment."""
    existing = {p.type for p in session.scalars(select(ProviderConfig))}
    first_run = not existing
    for ptype, cls in ADAPTERS.items():
        if ptype in existing or cls.spec.custom:
            continue
        if (first_run and cls.spec.default_enabled) or env_value(cls.spec.env_key):
            session.add(ProviderConfig(type=ptype, name=cls.spec.name, enabled=True, options={}))


def resolve_at_home(cfg: ProviderConfig) -> ResolvedProvider:
    """``resolve`` for a caller that contacts the provider's own address, whatever the row's Base URL says."""
    adapter_cls = get_adapter_class(cfg.type)
    return resolve(cfg, sent_to=adapter_cls.spec.default_base_url if adapter_cls else None)


def key_hint(resolved: ResolvedProvider, status: int | None) -> str:
    """A sentence to add to a refused request (401 or 403) that went out without the environment key."""
    return resolved.withheld if resolved.withheld and not resolved.api_key and status in (401, 403) else ""


def provider_api_key(providers: Iterable[ProviderConfig], provider_type: str) -> str | None:
    """The API key of the first enabled provider of this type that has one, for a benchmark source to borrow."""
    for cfg in providers:
        if cfg.enabled and cfg.type == provider_type:
            key = resolve_at_home(cfg).api_key
            if key:
                return key
    return None
