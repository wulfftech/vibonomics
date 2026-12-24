"""Benchmark source interface.

A source fetches third-party scores and returns ``ScoreRecord``s keyed by the source's own model
naming. The refresh job matches each record to a models.dev canonical model id (see
``matching.py``), computes per-metric percentiles across the source's whole leaderboard, and stores
the rows. ``scoring.py`` folds those percentiles into intelligence / coding / agentic scores.

Rules for sources:
- Only fetch at runtime from the official location; never commit fetched data to the repo.
- Fill ``spec.license`` and ``spec.attribution`` honestly; the UI shows them next to the numbers.
- Put any IDs that help matching into ``ScoreRecord.model_ids`` (OpenRouter ids, provider API ids,
  canonical ``creator/model`` ids). Put reasoning effort ("max", "high"...) in ``effort``, not in
  ``source_model``-derived ids. An id with an effort-like suffix removed goes in ``fallback_ids``,
  because the suffix may be part of the model's name ("kimi-k2-thinking", "qwen3-max").
- Raise ``vibonomics.http.FetchError`` on failure; return [] only when the source is genuinely empty.
  When some leaderboards load and others do not, return what loaded and append the reasons to
  ``self.partial_errors`` so the refresh does not delete the stored scores of the ones that failed.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, ClassVar, Literal

from ..catalog.modelsdev import ModelsDevCatalog
from ..settings_store import AppSettings

Dimension = Literal["intelligence", "coding", "agentic"]


@dataclass(frozen=True)
class MetricSpec:
    id: str
    label: str
    dimension: Dimension
    higher_is_better: bool = True
    weight: float = 1.0
    unit: str = ""
    description: str = ""


@dataclass(frozen=True)
class SourceSpec:
    id: str
    name: str
    homepage: str
    description: str
    license: str
    attribution: str
    metrics: tuple[MetricSpec, ...]
    default_enabled: bool = True
    requires_key: bool = False
    key_label: str | None = None
    key_url: str | None = None
    provider_key_type: str | None = None
    """With no key of its own, the source fetches with the API key of an enabled provider of this type."""
    terms_warning: str | None = None
    """Shown in Settings; the operator must acknowledge it before enabling the source."""


@dataclass
class ScoreRecord:
    metric: str
    source_model: str
    value: float
    effort: str = ""
    model_ids: list[str] = field(default_factory=list)
    fallback_ids: list[str] = field(default_factory=list)
    """Tried only when ``source_model`` and ``model_ids`` match nothing as given."""
    cost_per_task: float | None = None
    tokens_per_task: float | None = None
    as_of: str | None = None
    url: str | None = None
    extra: dict[str, Any] = field(default_factory=dict)


@dataclass
class BenchContext:
    catalog: ModelsDevCatalog
    settings: AppSettings
    api_key: str | None = None


class BenchmarkSource:
    spec: ClassVar[SourceSpec]

    def __init__(self, ctx: BenchContext):
        self.ctx = ctx
        # Why part of the source was left out of the last fetch (a leaderboard that failed to load). Empty
        # means the fetch was complete; otherwise the refresh keeps the stored scores for what is missing
        # instead of deleting them, and reports the run as partial.
        self.partial_errors: list[str] = []
        # Submissions (``extra["submission"]``) that could not be read, for a source that keeps one per row. The
        # refresh keeps the rows stored from them.
        self.unread_submissions: set[str] = set()

    async def fetch(self) -> list[ScoreRecord]:
        raise NotImplementedError

    def metric(self, metric_id: str) -> MetricSpec | None:
        return next((m for m in self.spec.metrics if m.id == metric_id), None)
