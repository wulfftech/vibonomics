"""The process entry point: what it hands to uvicorn, and what uvicorn's access log may record."""

from __future__ import annotations

import logging
import sys

import pytest

from vibonomics import __main__ as entry
from vibonomics.config import get_config


@pytest.fixture(autouse=True)
def _fresh_config():
    get_config.cache_clear()
    yield
    get_config.cache_clear()


def _run(monkeypatch) -> dict:
    get_config.cache_clear()
    seen: dict = {}
    monkeypatch.setattr(entry.uvicorn, "run", lambda *args, **kwargs: seen.update(kwargs))
    monkeypatch.setattr(sys, "argv", ["vibonomics"])
    entry.main()
    return seen


def test_uvicorn_reads_no_forwarded_header_itself(monkeypatch):
    # It would do so before the size of one is checked; ``front_door.wrap`` does it after.
    monkeypatch.setenv("FORWARDED_ALLOW_IPS", "*")
    monkeypatch.setenv("VIBONOMICS_FORWARDED_ALLOW_IPS", "192.0.2.2")
    assert _run(monkeypatch)["proxy_headers"] is False


def _access_record(path: str) -> logging.LogRecord:
    # The shape uvicorn gives its access log: client, method, full path with the query string, HTTP version, status.
    return logging.LogRecord(
        "uvicorn.access",
        logging.INFO,
        __file__,
        1,
        '%s - "%s %s HTTP/%s" %d',
        ("10.0.0.5:5123", "POST", path, "1.1", 202),
        None,
    )


@pytest.mark.parametrize(
    "path",
    [
        "/api/subscription/ingest/claude?token=sk-test-abc123",
        "/api/subscription/ingest/claude?x=1&token=sk-test-abc123&y=2",
        "/vibonomics/api/subscription/ingest/claude?TOKEN=sk-test-abc123",
    ],
)
def test_the_access_log_does_not_record_a_token_in_the_query_string(path):
    record = _access_record(path)
    assert entry.RedactIngestToken().filter(record) is True
    line = record.getMessage()
    assert "sk-test-abc123" not in line
    assert "/api/subscription/ingest/claude?" in line
    assert line.startswith('10.0.0.5:5123 - "POST ')
    assert line.endswith('HTTP/1.1" 202')


def test_other_query_strings_are_logged_as_they_are():
    record = _access_record("/api/models?provider=openrouter&limit=5")
    entry.RedactIngestToken().filter(record)
    assert "/api/models?provider=openrouter&limit=5" in record.getMessage()


def test_main_puts_the_redaction_on_uvicorns_access_log_once(monkeypatch):
    logger = logging.getLogger("uvicorn.access")
    before = list(logger.filters)
    try:
        _run(monkeypatch)
        _run(monkeypatch)
        installed = [f for f in logger.filters if isinstance(f, entry.RedactIngestToken)]
        assert len(installed) == 1
    finally:
        logger.filters[:] = before
