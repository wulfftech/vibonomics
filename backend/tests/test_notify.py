"""The message about a blocked or failed unattended preset run: which outcomes send one, and how often."""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import httpx
import pytest
import respx

from vibonomics import notify, presets, scheduler
from vibonomics.config import get_config
from vibonomics.db import init_db, session_scope
from vibonomics.orm import Setting

SLUG = "vibonomics-best-value"
TARGET = "https://ntfy.example.com/topic"


@pytest.fixture(autouse=True)
def configured(monkeypatch):
    monkeypatch.setenv("VIBONOMICS_NOTIFY_URL", TARGET)
    monkeypatch.delenv("VIBONOMICS_NOTIFY_TOKEN", raising=False)
    get_config.cache_clear()
    init_db()
    with session_scope() as s:
        row = s.get(Setting, presets.STATE_KEY)
        if row is not None:
            s.delete(row)
    yield
    get_config.cache_clear()


@pytest.fixture
def target():
    with respx.mock(assert_all_called=False) as router:
        yield router.post(TARGET).respond(200)


def _outcome(monkeypatch, status: str, message: str = "the reason") -> None:
    """Make the next runs end as ``status``, recorded the way ``apply`` records them; ``sync`` itself is real."""

    async def apply(slug: str, digest: str | None, trigger: str):
        presets._record_run(slug, status, message, trigger)
        if status == "failed":
            raise presets.PresetWriteError(message)
        if status == "blocked":
            raise presets.PresetInvalid([message])
        return SimpleNamespace(slug=slug, reason=message), None

    monkeypatch.setattr(presets, "apply", apply)


def _age_the_cooldown(by: timedelta) -> None:
    presets._update_state({"notified": {SLUG: (datetime.now(UTC) - by).isoformat()}})


@pytest.mark.parametrize("trigger", ["schedule", "startup"])
@pytest.mark.parametrize("status", ["blocked", "failed"])
async def test_a_blocked_or_failed_run_sends_the_preset_the_outcome_and_the_reason(
    monkeypatch, target, status, trigger
):
    _outcome(monkeypatch, status, "No model passes the filters.")

    await scheduler._sync_preset(SLUG, trigger)

    assert target.call_count == 1
    request = target.calls.last.request
    assert request.content.decode() == f"Vibonomics preset {SLUG}: {status}\nNo model passes the filters."
    assert "authorization" not in request.headers


@pytest.mark.parametrize("status", ["applied", "unchanged"])
async def test_a_run_that_went_well_sends_nothing(monkeypatch, target, status):
    _outcome(monkeypatch, status, "Already up to date.")

    await scheduler._sync_preset(SLUG)

    assert target.call_count == 0


@pytest.mark.parametrize("error", [presets.PresetDisabled("off"), presets.PresetNotConfigured("gone")])
async def test_a_run_the_settings_no_longer_allow_does_not_report_an_old_failure(monkeypatch, target, error):
    presets._record_run(SLUG, "failed", "old", "schedule")

    async def apply(*args: object):
        raise error

    monkeypatch.setattr(presets, "apply", apply)

    await scheduler._sync_preset(SLUG)

    assert target.call_count == 0


async def test_an_unexpected_error_in_a_run_is_reported_as_failed(monkeypatch, target):
    async def apply(*args: object):
        raise RuntimeError("database is locked")

    monkeypatch.setattr(presets, "apply", apply)

    await scheduler._sync_preset(SLUG)

    assert target.calls.last.request.content.decode().endswith(": failed\nRuntimeError: database is locked")


async def test_the_token_is_sent_as_a_bearer(monkeypatch, target):
    monkeypatch.setenv("VIBONOMICS_NOTIFY_TOKEN", "example-token")
    get_config.cache_clear()
    _outcome(monkeypatch, "failed")

    await scheduler._sync_preset(SLUG)

    assert target.calls.last.request.headers["authorization"] == "Bearer example-token"


async def test_nothing_is_sent_without_a_target(monkeypatch, target):
    monkeypatch.delenv("VIBONOMICS_NOTIFY_URL")
    get_config.cache_clear()
    _outcome(monkeypatch, "failed")

    await scheduler._sync_preset(SLUG)

    assert target.call_count == 0


async def test_warnings_are_left_out_and_a_long_reason_is_cut(monkeypatch, target):
    _outcome(monkeypatch, "blocked", "x" * 900 + presets.WARNINGS_MARK + "something else")

    await scheduler._sync_preset(SLUG)

    reason = target.calls.last.request.content.decode().split("\n", 1)[1]
    assert len(reason) == notify.REASON_MAX and reason.endswith("x…")


async def test_a_preset_blocked_every_hour_sends_once_until_a_day_has_passed(monkeypatch, target):
    _outcome(monkeypatch, "blocked")

    for _ in range(3):
        await scheduler._sync_preset(SLUG)
    assert target.call_count == 1

    _outcome(monkeypatch, "failed", "another reason")
    _age_the_cooldown(timedelta(hours=23))
    await scheduler._sync_preset(SLUG)
    assert target.call_count == 1

    _age_the_cooldown(timedelta(hours=25))
    await scheduler._sync_preset(SLUG)
    assert target.call_count == 2


@pytest.mark.parametrize("status", ["applied", "unchanged"])
async def test_a_run_that_goes_well_ends_the_cooldown(monkeypatch, target, status):
    _outcome(monkeypatch, "blocked")
    await scheduler._sync_preset(SLUG)
    presets._record_run(SLUG, status, "fine", "manual")

    await scheduler._sync_preset(SLUG)

    assert target.call_count == 2


async def test_each_preset_has_its_own_cooldown(monkeypatch, target):
    _outcome(monkeypatch, "blocked")

    await scheduler._sync_preset(SLUG)
    await scheduler._sync_preset("vibonomics-second")

    assert target.call_count == 2


@pytest.mark.parametrize(
    "down",
    [httpx.ConnectError("refused"), httpx.ReadTimeout("slow"), httpx.Response(500), httpx.Response(301)],
    ids=["refused", "timeout", "500", "redirect"],
)
async def test_a_target_that_is_down_does_not_fail_the_run_and_is_tried_again(monkeypatch, caplog, down):
    _outcome(monkeypatch, "failed")
    with respx.mock as router:
        route = router.post(TARGET)
        route.side_effect = [down, httpx.Response(200)]

        await scheduler._sync_preset(SLUG)  # raises nothing
        await scheduler._sync_preset(SLUG)
        await scheduler._sync_preset(SLUG)

        assert route.call_count == 2  # the failed send started no cooldown, the delivered one did
    assert "Could not send the notification" in caplog.text
    assert TARGET not in caplog.text


@pytest.mark.parametrize("url", ["not a url", "https://[broken"])
async def test_a_target_that_is_not_a_url_does_not_fail_the_run(monkeypatch, url):
    monkeypatch.setenv("VIBONOMICS_NOTIFY_URL", url)
    get_config.cache_clear()
    _outcome(monkeypatch, "failed")

    await scheduler._sync_preset(SLUG)


async def test_the_target_is_not_written_to_the_log(monkeypatch, target, caplog):
    caplog.set_level(logging.DEBUG)
    _outcome(monkeypatch, "failed")

    await scheduler._sync_preset(SLUG)

    assert target.call_count == 1 and TARGET not in caplog.text
