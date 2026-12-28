"""FastAPI application: API routers, SPA hosting, startup/shutdown."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import logging
import re
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, Response
from starlette.types import ASGIApp

from . import __version__, events, sandbox_guard, scheduler
from .api import (
    auth,
    benchmarks,
    evals,
    models,
    preset_catalog,
    presets,
    providers,
    refresh,
    settings,
    subscriptions,
    system,
    usage,
    value,
)
from .api.capped import validation_error
from .config import get_config
from .db import init_db, session_scope
from .evals import runner
from .front_door import wrap
from .hosts import host_patterns
from .http import close_client
from .jobs import KINDS, recover_interrupted_runs, run_job, spawn
from .provider_service import seed_providers, withheld_env_keys
from .settings_store import AppSettings, load_settings

log = logging.getLogger("vibonomics")


async def _startup_work(settings: AppSettings, delay: float = 2) -> None:
    await asyncio.sleep(delay)
    if settings.refresh.refresh_on_startup:
        for kind in KINDS:
            try:
                await run_job(kind, "startup")
            except Exception:  # one kind failing must not drop the rest
                log.exception("Startup refresh of %s could not run", kind)
    # After the refresh, so a catch-up run ranks fresh prices.
    await scheduler.catch_up_preset(settings)
    # last: a big account is a hundred reads, and nothing waits on this task
    await scheduler.sync_catalogue()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    events.bind_loop(asyncio.get_running_loop())
    await asyncio.to_thread(init_db)
    with session_scope() as s:
        seed_providers(s)
        app_settings = load_settings(s)
        try:
            for line in withheld_env_keys(s):
                log.warning(line)
        except Exception:  # advice only: a row it cannot read must not stop the start
            log.exception("Could not check which environment keys are withheld")
    runner.recover_interrupted()
    recover_interrupted_runs()
    if not await sandbox_guard.refresh():
        spawn(sandbox_guard.keep_trying())
    scheduler.start(app_settings)
    spawn(_startup_work(app_settings))
    _warn_about_exposure()
    log.info("Vibonomics %s started", __version__)
    try:
        yield
    finally:
        scheduler.shutdown()
        await close_client()


def _warn_about_exposure() -> None:
    """Name the settings that leave this instance open, once per start."""
    cfg = get_config()
    if not cfg.password:
        if cfg.allow_no_password:
            log.warning(
                "VIBONOMICS_ALLOW_NO_PASSWORD is on and VIBONOMICS_PASSWORD is empty: anyone who can reach this port, "
                "from the internet too, can change settings and spend through the stored keys."
            )
        else:
            log.warning(
                "No VIBONOMICS_PASSWORD: anyone who can reach this port can change settings and spend through the "
                "stored keys. Only requests that visibly come from the internet are refused, and a proxy or Docker "
                "can hide that."
            )
        if cfg.open_read:
            log.warning("VIBONOMICS_OPEN_READ does nothing without VIBONOMICS_PASSWORD.")
    elif len(cfg.password) < 12:
        log.warning("VIBONOMICS_PASSWORD is shorter than 12 characters. Use a longer one on the internet.")
    if "*" in cfg.allowed_hosts:
        log.warning("VIBONOMICS_ALLOWED_HOSTS is *: the Host check is off, and with it the DNS rebinding protection.")
    if "*" in cfg.forwarded_allow_ips.split(","):
        log.warning(
            "VIBONOMICS_FORWARDED_ALLOW_IPS is *: any client can write its own address, so the login limit per "
            "client can be avoided. Set it to your proxy's address."
        )


def _route_path(request: Request) -> str:
    """The request path below this app's mount point.

    Under ``VIBONOMICS_URL_BASE`` this app is mounted, and Starlette keeps the prefix in the path (and
    in ``request.url``) while recording it in ``root_path``. Matching on the raw path would miss every
    ``/api`` route there.
    """
    path: str = request.scope["path"]
    root: str = request.scope.get("root_path", "")
    if root and path.startswith(f"{root}/"):
        return path[len(root) :]
    return path


def _api_app() -> FastAPI:
    app = FastAPI(
        title="Vibonomics",
        version=__version__,
        lifespan=lifespan,
        docs_url=None,  # FastAPI's page runs a script from a CDN, which would hold the owner's session
        redoc_url=None,
        openapi_url="/api/openapi.json",
    )
    app.add_middleware(GZipMiddleware, minimum_size=2048)
    app.add_exception_handler(RequestValidationError, validation_error)

    @app.middleware("http")
    async def auth_guard(request: Request, call_next):  # type: ignore[no-untyped-def]
        if sandbox_guard.refuses(request.scope):
            return JSONResponse({"detail": "Requests from the sandbox network are refused"}, status_code=403)
        path = _route_path(request)
        ingest = path.startswith("/api/subscription/ingest/")
        # The ingest route is left out: its secret token is what protects it, and a page on another site has none.
        if path.startswith("/api/") and not ingest and auth.is_cross_site_write(request):
            return JSONResponse({"detail": "Cross-site requests are refused"}, status_code=403)
        open_path = path.startswith("/api/auth/") or ingest
        if (
            path.startswith("/api/")
            and not open_path
            and not auth.is_authenticated(request)
            and not (auth.open_read() and auth.anonymous_allowed(request.method, path))
        ):
            return JSONResponse({"detail": "Not authenticated"}, status_code=401)
        return await call_next(request)

    for r in (
        system.router,
        auth.router,
        models.router,
        value.router,
        preset_catalog.router,  # before presets, so a path there can never shadow /api/presets/catalog
        presets.router,
        usage.router,
        providers.router,
        settings.router,
        refresh.router,
        benchmarks.router,
        subscriptions.router,
        evals.router,
    ):
        app.include_router(r)

    _mount_spa(app)
    return app


_INLINE_SCRIPT = re.compile(r"<script>(.*?)</script>", re.DOTALL)


def page_csp(html: str) -> str:
    """The page's content policy: scripts from this app only, plus the inline ones it was built with, by hash.

    Styles stay open to inline ones, which Mantine writes on nearly every element.
    """
    hashes = "".join(
        f" 'sha256-{base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()}'"
        for script in _INLINE_SCRIPT.findall(html)
    )
    return (
        f"default-src 'self'; script-src 'self'{hashes}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
        "font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; "
        "frame-ancestors 'self'"
    )


def _mount_spa(app: FastAPI) -> None:
    cfg = get_config()
    static_dir = cfg.static_dir
    index_cache: dict[str, str] = {}

    def index_html() -> str:
        if "html" not in index_cache:
            raw = (static_dir / "index.html").read_text(encoding="utf-8") if static_dir else ""
            index_cache["html"] = raw.replace("__URL_BASE__/", f"{cfg.url_base}/")
        return index_cache["html"]

    @app.get("/{path:path}", include_in_schema=False, response_model=None)
    def spa(path: str) -> Response:
        if path.startswith("api/") or path == "api":
            return JSONResponse({"detail": "Not found"}, status_code=404)
        if static_dir is None:
            return HTMLResponse(
                "<h1>Vibonomics</h1><p>The web UI isn't built. Run <code>npm run build</code> in "
                "<code>frontend/</code> or use the Docker image.</p>"
            )
        if path:
            candidate = (static_dir / path).resolve()
            if candidate.is_file() and Path(static_dir.resolve()) in candidate.parents:
                headers = (
                    {"Cache-Control": "public, max-age=31536000, immutable"} if path.startswith("assets/") else None
                )
                return FileResponse(candidate, headers=headers)
        html = index_html()
        return HTMLResponse(html, headers={"Cache-Control": "no-cache", "Content-Security-Policy": page_csp(html)})


def create_app() -> ASGIApp:
    cfg = get_config()
    host_patterns(cfg.allowed_hosts)  # a bad entry stops the start, not the first request
    inner = _api_app()
    if not cfg.url_base:
        return wrap(inner)
    outer = FastAPI(lifespan=inner.router.lifespan_context, docs_url=None, redoc_url=None, openapi_url=None)

    @outer.get("/ping", response_class=PlainTextResponse, include_in_schema=False)
    def ping() -> str:
        # The image's healthcheck asks for /ping, which under a URL base exists only below the prefix.
        return "pong"

    outer.mount(cfg.url_base, inner)
    return wrap(outer)
