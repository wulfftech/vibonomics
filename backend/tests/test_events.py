"""The live stream: what a visitor sees of it, and when it ends."""

from __future__ import annotations

import asyncio
import json

from vibonomics import events


def _run(viewer, *sent: tuple[str, dict]) -> list[dict]:
    async def go() -> list[dict]:
        events.bind_loop(asyncio.get_running_loop())
        stream = events.stream(viewer)
        assert (await anext(stream)).startswith("retry")
        for name, data in sent:
            events.publish(name, data)
        got = []
        for _ in sent:
            try:
                got.append(json.loads((await anext(stream)).removeprefix("data: ")))
            except StopAsyncIteration:
                break
        await stream.aclose()
        return got

    try:
        return asyncio.run(go())
    finally:
        events._loop = None


FAILED = ("refresh.finished", {"kind": "models", "status": "failed", "message": "HTTP 401: bad key …abcd"})


def test_the_owner_sees_a_providers_error_text_and_a_visitor_does_not():
    assert _run(lambda: "owner", FAILED)[0]["data"]["message"] == FAILED[1]["message"]
    assert _run(lambda: "visitor", FAILED) == [
        {"event": "refresh.finished", "data": {"kind": "models", "status": "failed"}}
    ]


def test_the_stream_ends_when_the_session_does():
    answers = iter(["owner", None])
    assert len(_run(lambda: next(answers), FAILED, FAILED)) == 1
    assert not events._subscribers


def test_a_visitor_gets_only_named_fields_of_an_event():
    data = {"kind": "models", "run_id": 1, "status": "ok", "provider": "Groq", "done": 1, "total": 2, "current": "x"}
    assert _run(lambda: "visitor", ("later.event", {**data, "later_field": "MARKER"})) == [
        {"event": "later.event", "data": data}
    ]
