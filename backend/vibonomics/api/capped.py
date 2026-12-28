"""Small bodies and small error answers, for the routes that anyone can call.

A body is parsed, checked and, when it is wrong, answered on the one event loop. A route that needs no session reads
its body under a cap of its own, and no answer repeats what was sent: FastAPI's own 422 converts every offending
``input`` item by item, which for a 2 MB list took over a second.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from typing import Any

from fastapi import HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute

MAX_ERRORS = 20


async def read_capped(request: Request, limit: int) -> bytes:
    """The request body, refused with 413 as soon as it passes ``limit`` instead of after it is all in memory."""
    declared = request.headers.get("content-length")
    if declared and declared.isdecimal() and int(declared) > limit:
        raise HTTPException(status_code=413, detail="Request too large")
    chunks: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > limit:
            raise HTTPException(status_code=413, detail="Request too large")
        chunks.append(chunk)
    return b"".join(chunks)


def _replay(raw: bytes) -> Callable[[], Awaitable[dict[str, Any]]]:
    sent = False

    async def receive() -> dict[str, Any]:
        nonlocal sent
        if sent:
            return {"type": "http.disconnect"}
        sent = True
        return {"type": "http.request", "body": raw, "more_body": False}

    return receive


def capped_route(limit: int) -> type[APIRoute]:
    """A route class that reads the body under ``limit`` bytes, before anything parses it.

    A route class rather than a ``Request`` parameter keeps the typed body, and so the request schema in the API
    document, as it was.
    """

    class CappedRoute(APIRoute):
        def get_route_handler(self) -> Callable[[Request], Awaitable[Response]]:
            handler = super().get_route_handler()

            async def capped(request: Request) -> Response:
                raw = await read_capped(request, limit)
                return await handler(Request(request.scope, _replay(raw)))

            return capped

    return CappedRoute


async def validation_error(_request: Request, exc: Exception) -> JSONResponse:
    """The 422 for every route: what is wrong and where, without the ``input``."""
    errors = exc.errors() if isinstance(exc, RequestValidationError) else []
    detail = [{"type": e["type"], "loc": list(e["loc"]), "msg": e["msg"]} for e in errors[:MAX_ERRORS]]
    return JSONResponse({"detail": detail}, status_code=422)
