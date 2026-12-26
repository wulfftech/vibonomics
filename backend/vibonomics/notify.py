"""Tells the operator when an unattended preset run is blocked or fails.

The target is one URL that takes a POST with a short plain-text body, which is what ntfy takes. Nothing is sent
without ``VIBONOMICS_NOTIFY_URL``. One message per preset, and no other until the preset has run well again or
``COOLDOWN`` has passed, whatever the reason by then: a preset blocked every hour sends once a day.
"""

from __future__ import annotations

import asyncio
import logging
from contextvars import ContextVar
from datetime import UTC, datetime, timedelta

from . import presets
from .config import get_config
from .http import get_client

log = logging.getLogger(__name__)

COOLDOWN = timedelta(hours=24)
TIMEOUT = 10.0
REASON_MAX = 500

_sending: ContextVar[bool] = ContextVar("vibonomics_notify_sending", default=False)

# httpx logs every request's full URL at INFO, and the path of this one (an ntfy topic) is often its only secret.
logging.getLogger("httpx").addFilter(lambda record: not _sending.get())


def _cooling(sent: str | None) -> bool:
    try:
        return datetime.now(UTC) - datetime.fromisoformat(sent) < COOLDOWN
    except (TypeError, ValueError):
        return False


async def _post(url: str, token: str | None, text: str) -> None:
    headers = {"Content-Type": "text/plain; charset=utf-8"}
    if token:
        headers["Authorization"] = f"Bearer {token.strip()}"
    marker = _sending.set(True)
    try:
        # No redirects: a redirected POST can arrive as an empty GET and still look delivered.
        response = await get_client().post(
            url, content=text.encode(), headers=headers, timeout=TIMEOUT, follow_redirects=False
        )
    finally:
        _sending.reset(marker)
    if not response.is_success:
        log.warning("The notification target answered HTTP %s", response.status_code)
        response.raise_for_status()


async def preset_run(slug: str, trigger: str) -> None:
    """Send a message if the run just recorded for ``slug`` was blocked or failed. Never raises."""
    cfg = get_config()
    if not cfg.notify_url:
        return
    try:
        state = await asyncio.to_thread(presets.read_state)
        last = (state.get("last") or {}).get(slug) or {}
        status = last.get("status")
        if status not in ("blocked", "failed") or last.get("trigger") != trigger:
            return
        if _cooling((state.get("notified") or {}).get(slug)):
            return
        reason = str(last.get("message") or "").split(presets.WARNINGS_MARK)[0]
        if len(reason) > REASON_MAX:
            reason = reason[: REASON_MAX - 1] + "…"
        await _post(cfg.notify_url, cfg.notify_token, f"Vibonomics preset {slug}: {status}\n{reason}")
        # Recorded only once delivered, so a target that was down is tried again on the next run.
        await asyncio.to_thread(presets.mark_notified, slug)
    except Exception as exc:  # a notification must never fail the run
        # The type only: the text of an error here can quote the URL or the token.
        log.warning("Could not send the notification for preset %s (%s)", slug, type(exc).__name__)
