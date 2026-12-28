"""What a visitor to an instance that is open to read may see of a stored test run's text.

New runs store nothing here that has to be taken out. Runs stored by an earlier version can hold a provider's error
text in the judge's assessment, and the sandbox's address or a path of this host in notes and transcripts. They are
filtered when read, so the owner keeps the text as it was.
"""

from __future__ import annotations

import re
from typing import Any

from ..orm import EvalResult

ERRORS_KEPT_FROM_JUDGE = "errors_kept_from_judge"
"""Set in the summary of a run whose judge was never given a provider's error text."""

_SANDBOX_DETAIL = re.compile(r"(Sandbox unavailable):[^\n]*")
_RUN_DIR = "vibonomics-run-"
_RUN_PATH = re.compile(r"(?:[A-Za-z]:)?[\\/][^\n'\"]{0,300}?vibonomics-run-\w+(?:[\\/]+workspace)?[\\/]*")


def clean_text(text: str) -> str:
    text = _SANDBOX_DETAIL.sub(r"\1", text)
    return _RUN_PATH.sub("", text) if _RUN_DIR in text else text


def _clean(value: Any) -> Any:
    if isinstance(value, str):
        return clean_text(value)
    if isinstance(value, list):
        return [_clean(item) for item in value]
    if isinstance(value, dict):
        return {key: _clean(item) for key, item in value.items()}
    return value


def clean_transcript(result: EvalResult) -> list[Any]:
    cleaned: list[Any] = _clean(list(result.transcript or []))
    return cleaned


def clean_notes(result: EvalResult) -> str | None:
    """The notes, or None when the judge wrote them from a transcript that had something to take out."""
    if result.judge_score is not None and clean_transcript(result) != list(result.transcript or []):
        return None
    return clean_text(result.judge_notes) if result.judge_notes else result.judge_notes


def may_read_assessment(summary: dict[str, Any], target: dict[str, Any]) -> bool:
    if summary.get(ERRORS_KEPT_FROM_JUDGE):
        return True
    return not target.get("errors") and not target.get("ungraded")
