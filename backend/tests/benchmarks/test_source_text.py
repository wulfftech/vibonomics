"""The text each benchmark source shows in Settings stays short: a hint, not a paragraph."""

from __future__ import annotations

import pytest

from vibonomics.benchmarks.registry import SOURCES

MAX_WORDS = 20


@pytest.mark.parametrize("source_id", sorted(SOURCES))
def test_a_source_description_fits_the_word_budget(source_id):
    spec = SOURCES[source_id].spec
    words = len(spec.description.split())
    assert words <= MAX_WORDS, f"{source_id}: {words} words in its description"
    for metric in spec.metrics:
        words = len((metric.description or "").split())
        assert words <= MAX_WORDS, f"{source_id}/{metric.id}: {words} words in its description"
