"""Application settings and benchmark source configuration."""

from __future__ import annotations

import hashlib
import json

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import crypto, events, presets
from ..benchmarks.registry import SOURCES
from ..config import get_config
from ..db import get_session
from ..jobs import purge_unused_benchmark_rows
from ..orm import BenchmarkScore, ProviderConfig
from ..provider_service import provider_api_key
from ..settings_store import (
    AppSettings,
    BenchmarkSourceSettings,
    PresetSettings,
    PresetsSettings,
    load_settings,
    save_settings,
    write_lock,
)
from .auth import is_authenticated

router = APIRouter(prefix="/api/settings", tags=["settings"])


class MetricOut(BaseModel):
    id: str
    label: str
    dimension: str
    unit: str
    weight: float
    description: str


class BenchmarkSourceOut(BaseModel):
    id: str
    name: str
    homepage: str
    description: str
    license: str
    attribution: str
    default_enabled: bool
    requires_key: bool
    key_label: str | None
    key_url: str | None
    terms_warning: str | None
    metrics: list[MetricOut]
    enabled: bool
    key_set: bool
    key_from_provider: bool = False
    """No key of its own, but an enabled provider's key is used instead (see SourceSpec.provider_key_type)."""
    key_hint: str | None
    records: int
    matched: int
    fetched_at: str | None


class SandboxInfo(BaseModel):
    effective_mode: str
    sidecar_url_set: bool


class SettingsOut(BaseModel):
    settings: AppSettings
    sources: list[BenchmarkSourceOut]
    sandbox: SandboxInfo
    auth_enabled: bool
    secret_key_from_env: bool
    revision: str | None = Field(
        None, description="Names these settings; send it back with a change. Null for a visitor, who cannot make one"
    )


class SettingsIn(BaseModel):
    settings: AppSettings
    revision: str | None = Field(
        None, description="The `revision` the change was made from. A change made from an old one is refused with 409"
    )
    benchmark_keys: dict[str, str | None] = Field(
        default_factory=dict, description="source id → new key; empty string clears, omitted keeps"
    )


def effective_sandbox_mode(settings: AppSettings) -> str:
    mode = settings.evals.sandbox_mode
    if mode == "auto":
        return "sidecar" if get_config().sandbox_url else "disabled"
    if mode == "sidecar" and not get_config().sandbox_url:
        return "disabled"
    return mode


STALE_SETTINGS = "Settings changed since this page loaded. Reload and try again."


def _public(settings: AppSettings) -> AppSettings:
    """A copy with every stored secret taken out."""
    public = settings.model_copy(deep=True)
    for s in public.benchmarks.sources.values():
        s.api_key_enc = None
    public.subscriptions.claude_ingest_token_enc = None
    return public


def _revision(settings: AppSettings) -> str:
    """Names the settings a PUT replaces. ``subscriptions`` is left out, since a PUT never takes it from the body."""
    data = _public(settings).model_dump(mode="json", exclude={"subscriptions"})
    return hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()[:16]


def _out(session: Session, settings: AppSettings) -> SettingsOut:
    stats = {
        src: (total, matched, fetched)
        for src, total, matched, fetched in session.execute(
            select(
                BenchmarkScore.source,
                func.count(BenchmarkScore.id),
                func.count(BenchmarkScore.canonical_id),
                func.max(BenchmarkScore.fetched_at),
            ).group_by(BenchmarkScore.source)
        )
    }
    providers = list(session.scalars(select(ProviderConfig).where(ProviderConfig.enabled.is_(True))))
    sources = []
    for sid, cls in SOURCES.items():
        spec = cls.spec
        src = settings.benchmark_source(sid, spec.default_enabled)
        key = crypto.decrypt(src.api_key_enc)
        total, matched, fetched = stats.get(sid, (0, 0, None))
        sources.append(
            BenchmarkSourceOut(
                id=sid,
                name=spec.name,
                homepage=spec.homepage,
                description=spec.description,
                license=spec.license,
                attribution=spec.attribution,
                default_enabled=spec.default_enabled,
                requires_key=spec.requires_key,
                key_label=spec.key_label,
                key_url=spec.key_url,
                terms_warning=spec.terms_warning,
                metrics=[MetricOut(**m.__dict__) for m in spec.metrics],
                enabled=src.enabled,
                key_set=bool(key),
                key_from_provider=not key
                and bool(spec.provider_key_type and provider_api_key(providers, spec.provider_key_type)),
                key_hint=crypto.mask(key),
                records=total,
                matched=matched,
                fetched_at=fetched.isoformat() if fetched else None,
            )
        )
    return SettingsOut(
        settings=_public(settings),
        revision=_revision(settings),
        sources=sources,
        sandbox=SandboxInfo(
            effective_mode=effective_sandbox_mode(settings), sidecar_url_set=bool(get_config().sandbox_url)
        ),
        auth_enabled=bool(get_config().password),
        secret_key_from_env=bool(get_config().secret_key),
    )


def _visitor_presets(presets_: PresetsSettings) -> PresetsSettings:
    """What the read-only page shows of each preset, and nothing else.

    A preset's system prompt, block lists and template are the owner's. Built from the fields to show, so a field added
    later is withheld until it is named here.
    """
    return PresetsSettings(
        items=[
            PresetSettings(slug=i.slug, adopted=i.adopted, profile=i.profile, dimension=i.dimension)
            for i in presets_.items
        ]
    )


def _for_visitor(out: SettingsOut) -> SettingsOut:
    """What the read-only pages need: how the table is scored and shown, the score sources in use, and the presets.

    Everything else holds a neutral value, not the instance's: refresh and test settings are the defaults, no key is
    said to be set, and there is no revision, which would tell when a withheld setting changes.
    """
    return SettingsOut(
        settings=AppSettings(
            general=out.settings.general,
            highlight=out.settings.highlight,
            scoring=out.settings.scoring,
            presets=_visitor_presets(out.settings.presets),
        ),
        sources=[
            source.model_copy(update={"key_set": False, "key_from_provider": False, "key_hint": None})
            for source in out.sources
            if source.enabled
        ],
        sandbox=SandboxInfo(effective_mode="", sidecar_url_set=False),
        auth_enabled=out.auth_enabled,
        secret_key_from_env=False,
        revision=None,
    )


@router.get("", response_model=SettingsOut)
def get_settings(request: Request, session: Session = Depends(get_session)) -> SettingsOut:
    out = _out(session, load_settings(session))
    return out if is_authenticated(request) else _for_visitor(out)


@router.put("", response_model=SettingsOut)
def put_settings(body: SettingsIn, session: Session = Depends(get_session)) -> SettingsOut:
    with write_lock:
        new = _save(body, session)
        # A preset taken out of the list is no longer handed over; the app made the others, and keeps them. Under the
        # lock, so a preset adopted a moment later is not released by this older list.
        presets.release_adopted(item.slug for item in new.presets.items)
    # Before the event, so a listener's refetch no longer finds the rows of a source that was just turned off.
    purge_unused_benchmark_rows(new)
    events.publish("settings.changed", {})
    from ..scheduler import reschedule

    reschedule(new)
    return _out(session, new)


def _save(body: SettingsIn, session: Session) -> AppSettings:
    """Check the change against what is stored, save it and commit. The caller holds ``write_lock``."""
    current = load_settings(session)
    if body.revision is not None and body.revision != _revision(current):
        raise HTTPException(409, STALE_SETTINGS)
    new = body.settings.model_copy(deep=True)
    # Keys never round-trip through the client; carry stored ones over unless replaced.
    for sid in SOURCES:
        old = current.benchmarks.sources.get(sid)
        incoming = new.benchmarks.sources.get(sid) or BenchmarkSourceSettings(
            enabled=old.enabled if old else SOURCES[sid].spec.default_enabled
        )
        incoming.api_key_enc = old.api_key_enc if old else None
        if sid in body.benchmark_keys:
            value = body.benchmark_keys[sid]
            incoming.api_key_enc = crypto.encrypt(value.strip()) if value and value.strip() else None
        new.benchmarks.sources[sid] = incoming
    # The ingest token belongs to the subscription endpoints. The UI never sends it back, so taking it
    # from the body would wipe it and cut off the status line already configured with it.
    new.subscriptions = current.subscriptions.model_copy(deep=True)
    if not new.scoring.profiles:
        new.scoring.profiles = AppSettings().scoring.profiles
    if new.scoring.default_profile not in {p.id for p in new.scoring.profiles}:
        new.scoring.default_profile = new.scoring.profiles[0].id
    save_settings(session, new)
    # Committed here, not when the session closes: a listener that refetches on the event must read the new
    # settings, and the schedule must not change for a save that failed.
    session.commit()
    return new
