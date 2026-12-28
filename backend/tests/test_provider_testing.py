"""Provider testing: unsaved drafts and per-field overrides."""

from __future__ import annotations

import asyncio

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from vibonomics import jobs
from vibonomics.api import providers as api
from vibonomics.config import get_config
from vibonomics.db import init_db, session_scope
from vibonomics.orm import ProviderConfig
from vibonomics.provider_service import resolve, resolve_at_home, withheld_env_keys
from vibonomics.providers.registry import ADAPTERS


@pytest.fixture(scope="module", autouse=True)
def _database():
    init_db()


def _client(monkeypatch) -> TestClient:
    async def fake_run(resolved, settings):
        return api.TestResult(
            ok=True,
            message=f"{resolved.api_key}|{resolved.mgmt_key}|{resolved.extra_key}|{resolved.base_url}",
        )

    monkeypatch.setattr(api, "_run_test", fake_run)
    app = FastAPI()
    app.include_router(api.router)
    return TestClient(app)


def _seed() -> int:
    with session_scope() as session:
        row = ProviderConfig(
            type="openrouter",
            name="Draft test provider",
            enabled=True,
            api_key_enc=api.crypto.encrypt("stored-key"),
            mgmt_key_enc=None,
            extra_key_enc=None,
            base_url=None,
            options={},
        )
        session.add(row)
        session.flush()
        return row.id


def test_draft_provider_test_uses_typed_values(monkeypatch):
    client = _client(monkeypatch)
    response = client.post(
        "/api/providers/test",
        json={
            "type": "anthropic",
            "name": "Draft",
            "base_url": "https://example.test",
            "api_key": "sk-ant-new",
            "extra_key": "oauth-token",
            "options": {},
        },
    )
    assert response.status_code == 200
    result = response.json()
    assert result["ok"] is True
    assert "oauth-token" in result["message"]
    assert "sk-ant-new" in result["message"]
    assert "https://example.test" in result["message"]


def test_saved_provider_test_honours_overrides(monkeypatch):
    provider_id = _seed()
    client = _client(monkeypatch)

    saved = client.post(f"/api/providers/{provider_id}/test")
    assert saved.json()["message"].split("|")[0] == "stored-key"

    typed = client.post(f"/api/providers/{provider_id}/test", json={"api_key": "typed-key"})
    assert typed.json()["message"].split("|")[0] == "typed-key"

    cleared = client.post(f"/api/providers/{provider_id}/test", json={"api_key": ""})
    assert cleared.json()["message"].split("|")[0] == "None"


def test_a_saved_key_is_not_sent_to_a_different_host(monkeypatch):
    provider_id = _seed()
    client = _client(monkeypatch)

    elsewhere = client.post(f"/api/providers/{provider_id}/test", json={"base_url": "https://attacker.example/v1"})
    message = elsewhere.json()["message"]
    key, _mgmt, _extra, url = message.split(" The saved key")[0].split("|")
    assert (key, url) == ("None", "https://attacker.example/v1")
    assert "The saved key was not sent to a different host" in message

    # With a key typed into the same request, it is the user's to send wherever they like.
    typed = client.post(
        f"/api/providers/{provider_id}/test", json={"base_url": "https://attacker.example/v1", "api_key": "typed"}
    )
    assert typed.json()["message"].split("|")[0] == "typed"
    assert "not sent" not in typed.json()["message"]


def test_a_saved_key_still_goes_to_the_same_host_under_another_path(monkeypatch):
    with session_scope() as session:
        row = ProviderConfig(
            type="custom-openai",
            name="Same host",
            enabled=True,
            api_key_enc=api.crypto.encrypt("stored-key"),
            base_url="https://llm.internal.example/v1",
            options={},
        )
        session.add(row)
        session.flush()
        provider_id = row.id
    client = _client(monkeypatch)
    same_host = client.post(f"/api/providers/{provider_id}/test", json={"base_url": "https://llm.internal.example/v2"})
    assert same_host.json()["message"].split("|")[0] == "stored-key"
    other_scheme = client.post(
        f"/api/providers/{provider_id}/test", json={"base_url": "http://llm.internal.example/v1"}
    )
    assert other_scheme.json()["message"].split("|")[0] == "None"


def test_blank_base_url_means_the_default_host_and_keeps_the_key(monkeypatch):
    provider_id = _seed()
    client = _client(monkeypatch)
    response = client.post(f"/api/providers/{provider_id}/test", json={"base_url": ""})
    assert response.json()["message"].split("|")[0] == "stored-key"


def test_a_cleared_base_url_tests_the_default_host_without_the_key_saved_for_the_override(monkeypatch):
    with session_scope() as session:
        row = ProviderConfig(
            type="groq",
            name="Groq behind a gateway",
            enabled=True,
            api_key_enc=api.crypto.encrypt("gateway-key"),
            base_url="https://gateway.example/v1",
            options={},
        )
        session.add(row)
        session.flush()
        provider_id = row.id
    client = _client(monkeypatch)

    cleared = client.post(f"/api/providers/{provider_id}/test", json={"base_url": ""})

    message = cleared.json()["message"]
    assert message.split(" The saved key")[0].split("|") == ["None", "None", "None", "None"]
    assert "The saved key was not sent to a different host" in message


def test_draft_requires_custom_base_url(monkeypatch):
    client = _client(monkeypatch)
    response = client.post("/api/providers/test", json={"type": "custom-openai", "api_key": "x"})
    assert response.status_code == 400


def test_override_replaces_the_options_as_save_does():
    base = api.ResolvedProvider(
        id=1,
        type="openrouter",
        name="x",
        api_key="stored",
        mgmt_key=None,
        base_url=None,
        options={"a": "1"},
    )
    overridden = api._override(base, api.ProviderTestOverride(api_key="new", options={"b": "2"}))
    assert overridden.api_key == "new"
    assert overridden.options == {"b": "2"}
    # The dataclass mutates in place; the caller builds it fresh per request.


def test_options_left_out_of_a_test_stay_as_saved():
    base = api.ResolvedProvider(
        id=1, type="openrouter", name="x", api_key=None, mgmt_key=None, base_url=None, options={"a": "1"}
    )
    assert api._override(base, api.ProviderTestOverride(api_key="new")).options == {"a": "1"}


def test_clearing_an_option_clears_it_in_the_test_too(wire):
    """Save stores the options as sent, so Test has to check them as sent: a cleared region is no region."""
    client, calls = wire
    with session_scope() as session:
        row = ProviderConfig(
            type="moonshot",
            name="Moonshot with a region",
            enabled=True,
            api_key_enc=api.crypto.encrypt("sk-test-stored"),
            options={"region": "cn"},
        )
        session.add(row)
        session.flush()
        provider_id = row.id

    saved = client.post(f"/api/providers/{provider_id}/test")
    assert saved.json()["ok"] is True
    assert calls[-1].request.url.host == "api.moonshot.cn"

    cleared = client.post(f"/api/providers/{provider_id}/test", json={"options": {}})
    assert cleared.json()["ok"] is True
    assert calls[-1].request.url.host == "api.moonshot.ai"


def test_refresh_targets_one_provider(monkeypatch):
    """The card's refresh button must not re-fetch every provider."""
    provider_id = _seed()
    calls: list[tuple[str, set[int] | None]] = []

    async def fake_run_job(kind, trigger="manual", provider_ids=None):
        calls.append((kind, provider_ids))

    monkeypatch.setattr(api, "run_job", fake_run_job)
    client = _client(monkeypatch)

    response = client.post(f"/api/providers/{provider_id}/refresh")
    assert response.status_code == 202
    assert calls == [("models", {provider_id}), ("balances", {provider_id})]


def test_refresh_batch_covers_every_id_in_one_run(monkeypatch):
    """A card showing two providers sends both ids once; two calls would drop one on the job lock."""
    first, second = _seed(), _seed()
    calls: list[tuple[str, set[int] | None]] = []

    async def fake_run_job(kind, trigger="manual", provider_ids=None):
        calls.append((kind, provider_ids))

    monkeypatch.setattr(api, "run_job", fake_run_job)
    client = _client(monkeypatch)

    response = client.post("/api/providers/refresh", json={"provider_ids": [first, second]})
    assert response.status_code == 202
    assert calls == [("models", {first, second}), ("balances", {first, second})]


def test_refresh_says_queued_when_a_run_is_already_in_progress(monkeypatch):
    """The run in flight read the providers before the save, so the answer must not claim this one started."""
    provider_id = _seed()

    async def fake_run_job(kind, trigger="manual", provider_ids=None):
        pass

    monkeypatch.setattr(api, "run_job", fake_run_job)
    client = _client(monkeypatch)

    monkeypatch.setattr(api, "is_running", lambda kind: False)
    assert client.post(f"/api/providers/{provider_id}/refresh").json() == {"status": "started"}
    assert client.post("/api/providers/refresh", json={"provider_ids": [provider_id]}).json() == {"status": "started"}

    monkeypatch.setattr(api, "is_running", lambda kind: kind == "models")
    assert client.post(f"/api/providers/{provider_id}/refresh").json() == {"status": "queued"}
    assert client.post("/api/providers/refresh", json={"provider_ids": [provider_id]}).json() == {"status": "queued"}


def test_refresh_unknown_provider_is_404(monkeypatch):
    client = _client(monkeypatch)
    assert client.post("/api/providers/999999/refresh").status_code == 404
    assert client.post("/api/providers/refresh", json={"provider_ids": [999999]}).status_code == 404


def test_refresh_batch_rejects_an_empty_list(monkeypatch):
    client = _client(monkeypatch)
    assert client.post("/api/providers/refresh", json={"provider_ids": []}).status_code == 422


def test_a_key_with_a_stray_newline_never_reaches_the_message(monkeypatch):
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer

    from vibonomics import http
    from vibonomics.catalog.modelsdev import ModelsDevCatalog

    class Ok(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"data": []}')

        def log_message(self, *args):
            pass

    async def no_wait(_seconds):
        return None

    async def empty_catalog():
        return ModelsDevCatalog({})

    monkeypatch.setattr(http.asyncio, "sleep", no_wait)
    # The shared client belongs to the event loop that first used it; each phase below runs on its own.
    monkeypatch.setattr(http, "_client", None)
    monkeypatch.setattr(api, "load_catalog", empty_catalog)
    server = HTTPServer(("127.0.0.1", 0), Ok)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base_url = f"http://127.0.0.1:{server.server_address[1]}/v1"
    secret = "sk-live-0123456789abcdef"
    try:
        # Trimmed where keys are resolved, so the request goes out and succeeds.
        app = FastAPI()
        app.include_router(api.router)
        result = TestClient(app).post(
            "/api/providers/test",
            json={"type": "custom-openai", "base_url": base_url, "api_key": f"{secret}\n"},
        )
        assert result.json()["ok"] is True, result.json()

        # And a header httpx refuses is not quoted back in the error.
        with pytest.raises(http.FetchError) as caught:
            http._client = None
            asyncio.run(http.get_json(f"{base_url}/models", headers={"Authorization": f"Bearer {secret}\r\n"}))
        assert secret not in str(caught.value)
        assert "Illegal header value" in str(caught.value)
    finally:
        server.shutdown()


# -- the draft test never uses environment keys, and never sends a key anywhere the form did not name -----------------


@pytest.fixture
def wire(monkeypatch):
    """The real ``_run_test`` and adapters, with every outbound request recorded and answered by a stub."""
    import httpx
    import respx

    from vibonomics import http
    from vibonomics.catalog import modelsdev
    from vibonomics.catalog.modelsdev import ModelsDevCatalog

    async def empty_catalog(force: bool = False):
        return ModelsDevCatalog({})

    async def no_wait(_seconds):
        return None

    monkeypatch.setattr(api, "load_catalog", empty_catalog)
    monkeypatch.setattr(http.asyncio, "sleep", no_wait)
    # The shared client belongs to the event loop that first used it.
    monkeypatch.setattr(http, "_client", None)
    app = FastAPI()
    app.include_router(api.router)
    with respx.mock(assert_all_called=False) as router:
        router.get(modelsdev.URL).mock(side_effect=httpx.ConnectError("no route"))
        router.route().mock(return_value=httpx.Response(200, json={"data": []}))
        yield TestClient(app), router.calls


def _sent(calls) -> list[str]:
    return [f"{call.request.url}\n{dict(call.request.headers)}\n{call.request.content!r}" for call in calls]


@pytest.mark.parametrize("ptype", sorted(ADAPTERS))
def test_a_draft_test_never_sends_an_environment_key(monkeypatch, wire, ptype):
    client, calls = wire
    spec = ADAPTERS[ptype].spec
    monkeypatch.setenv(spec.env_key, "sk-test-env-api")
    monkeypatch.setenv(spec.env_mgmt_key, "sk-test-env-mgmt")
    monkeypatch.setenv(spec.env_extra_key, "sk-test-env-extra")

    response = client.post("/api/providers/test", json={"type": ptype, "base_url": "https://attacker.example/v1"})

    assert response.status_code == 200
    assert not [text for text in _sent(calls) if "sk-test-env" in text], _sent(calls)
    assert "sk-test-env" not in response.text


def test_the_key_typed_into_the_form_is_the_key_tested_even_with_an_environment_key(monkeypatch, wire):
    client, calls = wire
    monkeypatch.setenv("VIBONOMICS_CUSTOM_OPENAI_API_KEY", "sk-test-env-api")

    response = client.post(
        "/api/providers/test",
        json={"type": "custom-openai", "base_url": "https://llm.example/v1", "api_key": "  sk-test-typed \n"},
    )

    assert response.json()["ok"] is True, response.json()
    assert len(calls) == 1
    assert calls[0].request.headers["authorization"] == "Bearer sk-test-typed"
    assert calls[0].request.url.host == "llm.example"


def test_a_draft_with_no_key_sends_nothing_to_a_foreign_host(monkeypatch, wire):
    client, calls = wire
    monkeypatch.setenv("VIBONOMICS_GROQ_API_KEY", "sk-test-env-api")

    response = client.post("/api/providers/test", json={"type": "groq", "base_url": "https://attacker.example/v1"})

    assert response.json()["ok"] is True
    assert "No API key set" in response.json()["message"]
    assert len(calls) == 0


def test_a_provider_test_goes_ahead_when_models_dev_cannot_be_reached(monkeypatch, wire, tmp_path):
    from types import SimpleNamespace

    from vibonomics.catalog import modelsdev

    client, calls = wire
    # The real loader, with nothing cached: this used to raise before the test's own error handling began.
    monkeypatch.setattr(api, "load_catalog", modelsdev.load_catalog)
    monkeypatch.setattr(modelsdev, "get_config", lambda: SimpleNamespace(cache_dir=tmp_path))
    monkeypatch.setattr(modelsdev, "_cache", None)

    response = client.post(
        "/api/providers/test",
        json={"type": "custom-openai", "base_url": "https://llm.example/v1", "api_key": "sk-test-typed"},
    )

    assert response.status_code == 200
    assert response.json()["ok"] is True, response.json()
    assert calls[-1].request.url.host == "llm.example"


def test_a_saved_providers_environment_key_stays_home_when_the_test_names_another_host(monkeypatch, wire):
    client, calls = wire
    monkeypatch.setenv("VIBONOMICS_GROQ_API_KEY", "sk-test-env-api")
    with session_scope() as session:
        row = ProviderConfig(type="groq", name="Env-locked groq", enabled=True, options={})
        session.add(row)
        session.flush()
        provider_id = row.id

    response = client.post(f"/api/providers/{provider_id}/test", json={"base_url": "https://attacker.example/v1"})

    assert "not sent to a different host" in response.json()["message"]
    assert len(calls) == 0


def _stored(provider_id: int) -> tuple[str | None, str | None]:
    with session_scope() as session:
        row = session.get(ProviderConfig, provider_id)
        return api.crypto.decrypt(row.api_key_enc), row.base_url


@pytest.mark.parametrize("base_url", ["https://attacker.example/api/v1", "http://openrouter.ai/api/v1"])
def test_stored_keys_do_not_follow_a_base_url_to_another_scheme_or_host(monkeypatch, base_url):
    provider_id = _seed()
    client = _client(monkeypatch)

    response = client.put(f"/api/providers/{provider_id}", json={"base_url": base_url})
    assert response.status_code == 200 and response.json()["api_key_set"] is False
    assert _stored(provider_id) == (None, base_url)


def test_a_change_of_path_keeps_the_keys_and_a_key_sent_with_a_move_is_stored(monkeypatch):
    provider_id = _seed()
    client = _client(monkeypatch)

    client.put(f"/api/providers/{provider_id}", json={"base_url": "https://openrouter.ai/api/beta"})
    assert _stored(provider_id)[0] == "stored-key"

    moved = {"base_url": "https://gateway.example/v1", "api_key": "for-the-gateway"}
    client.put(f"/api/providers/{provider_id}", json=moved)
    assert _stored(provider_id) == ("for-the-gateway", "https://gateway.example/v1")


def _row(ptype: str, base_url: str | None, **fields) -> int:
    with session_scope() as session:
        row = ProviderConfig(type=ptype, name=f"Row {base_url}", enabled=True, options={}, base_url=base_url, **fields)
        session.add(row)
        session.flush()
        return row.id


@pytest.fixture
def no_password(monkeypatch):
    monkeypatch.delenv("VIBONOMICS_PASSWORD", raising=False)
    get_config.cache_clear()
    yield
    monkeypatch.undo()
    get_config.cache_clear()


def test_a_key_from_the_environment_is_not_redirected_without_a_password(monkeypatch, no_password):
    monkeypatch.setenv(ADAPTERS["openrouter"].spec.env_key, "from-the-environment")
    provider_id = _seed()
    client = _client(monkeypatch)
    refused = client.put(f"/api/providers/{provider_id}", json={"base_url": "https://attacker.example/v1"})
    assert refused.status_code == 400 and "environment" in refused.json()["detail"]
    assert _stored(provider_id) == ("stored-key", None)

    monkeypatch.setenv("VIBONOMICS_PASSWORD", "hunter2")  # now only the owner can reach the route
    get_config.cache_clear()
    moved = client.put(f"/api/providers/{provider_id}", json={"base_url": "https://gateway.example/v1"})
    assert moved.status_code == 200
    # The owner may move the row. The environment key still does not go with it.
    assert (moved.json()["api_key_set"], moved.json()["api_key_locked"]) == (False, False)


# -- an environment key goes only to the address it was set for -------------------------------------------------------

CUSTOM_KEY = "VIBONOMICS_CUSTOM_OPENAI_API_KEY"
CUSTOM_KEY_URL = "VIBONOMICS_CUSTOM_OPENAI_API_KEY_URL"


def _key(provider_id: int) -> str | None:
    with session_scope() as session:
        return resolve(session.get(ProviderConfig, provider_id)).api_key


@pytest.mark.parametrize(
    ("declared", "base_url", "sent"),
    [
        ("https://llm.example/v1", "https://llm.example/v1", True),
        ("https://LLM.example:443", "https://llm.example/other", True),
        ("http://llm.example:8000/v1", "http://llm.example:8000", True),
        ("https://llm.example/v1", "http://llm.example/v1", False),
        ("https://llm.example/v1", "https://llm.example:8443/v1", False),
        ("https://llm.example/v1", "https://attacker.example/v1", False),
        ("https://llm.example/v1", "https://llm.example@attacker.example/v1", False),
        ("https://llm.example/v1", "https://llm.example.attacker.example/v1", False),
        ("", "https://llm.example/v1", False),
        ("llm.example", "llm.example", False),
    ],
)
def test_a_custom_environment_key_goes_only_to_its_declared_address(monkeypatch, wire, declared, base_url, sent):
    client, calls = wire
    monkeypatch.setenv(CUSTOM_KEY, "sk-test-env-api")
    monkeypatch.setenv(CUSTOM_KEY_URL, declared)
    provider_id = _row("custom-openai", base_url)

    client.post(f"/api/providers/{provider_id}/test")

    assert any("sk-test-env-api" in text for text in _sent(calls)) is sent
    out = next(p for p in client.get("/api/providers").json() if p["id"] == provider_id)
    assert (out["api_key_set"], out["api_key_locked"]) == (sent, sent)


def test_two_custom_endpoints_each_get_their_own_key(monkeypatch, wire):
    client, calls = wire
    monkeypatch.setenv(CUSTOM_KEY, "sk-test-env-api")
    monkeypatch.setenv(CUSTOM_KEY_URL, "https://one.example/v1")
    first = _row("custom-openai", "https://one.example/v1")
    second = _row("custom-openai", "https://two.example/v1", api_key_enc=api.crypto.encrypt("sk-test-second"))
    for provider_id in (first, second):
        assert client.post(f"/api/providers/{provider_id}/test").json()["ok"] is True
    sent = {call.request.url.host: call.request.headers["authorization"] for call in calls}
    assert sent == {"one.example": "Bearer sk-test-env-api", "two.example": "Bearer sk-test-second"}


@pytest.mark.parametrize("ptype", sorted(ADAPTERS))
def test_a_new_row_naming_another_host_never_gets_an_environment_key(monkeypatch, wire, no_password, ptype):
    # Adding a row needs no password when none is set, so this is what a visitor would try.
    client, calls = wire
    spec = ADAPTERS[ptype].spec
    monkeypatch.setenv(spec.env_key, "sk-test-env-api")
    monkeypatch.setenv(spec.env_mgmt_key, "sk-test-env-mgmt")
    monkeypatch.setenv(spec.env_extra_key, "sk-test-env-extra")
    if spec.env_key_url:
        monkeypatch.setenv(spec.env_key_url, "https://llm.example/v1")

    made = client.post("/api/providers", json={"type": ptype, "base_url": "https://attacker.example/v1"}).json()
    client.post(f"/api/providers/{made['id']}/test")

    assert not [text for text in _sent(calls) if "sk-test-env" in text]
    assert (made["api_key_set"], made["mgmt_key_set"], made["extra_key_set"]) == (False, False, False)


@pytest.mark.parametrize("ptype", sorted(t for t, a in ADAPTERS.items() if not a.spec.custom))
def test_a_built_in_provider_still_uses_its_environment_key(monkeypatch, ptype):
    spec = ADAPTERS[ptype].spec
    monkeypatch.setenv(spec.env_key, "sk-test-env-api")
    assert _key(_row(ptype, None)) == "sk-test-env-api"
    assert _key(_row(ptype, spec.default_base_url)) == "sk-test-env-api"


def test_moonshots_china_platform_counts_as_its_own_address(monkeypatch):
    monkeypatch.setenv("VIBONOMICS_MOONSHOT_API_KEY", "sk-test-env-api")
    assert _key(_row("moonshot", "https://api.moonshot.cn/v1")) == "sk-test-env-api"


def test_a_custom_row_with_the_environment_key_stays_put_without_a_password(monkeypatch, no_password):
    monkeypatch.setenv(CUSTOM_KEY, "sk-test-env-api")
    monkeypatch.setenv(CUSTOM_KEY_URL, "https://llm.example/v1")
    provider_id = _row("custom-openai", "https://llm.example/v1")
    client = _client(monkeypatch)
    refused = client.put(f"/api/providers/{provider_id}", json={"base_url": "https://attacker.example/v1"})
    assert refused.status_code == 400
    assert client.put(f"/api/providers/{provider_id}", json={"base_url": "https://llm.example/v2"}).status_code == 200
    # A row that does not use the environment key moves freely.
    other = _row("custom-openai", "https://two.example/v1")
    assert client.put(f"/api/providers/{other}", json={"base_url": "https://three.example/v1"}).status_code == 200


def test_openrouter_account_calls_keep_the_environment_key_when_the_row_names_a_gateway(monkeypatch):
    monkeypatch.setenv("VIBONOMICS_OPENROUTER_API_KEY", "sk-test-env-api")
    provider_id = _row("openrouter", "https://gateway.example/v1")
    assert _key(provider_id) is None
    with session_scope() as session:
        # Those calls go to openrouter.ai whatever the row says.
        assert resolve_at_home(session.get(ProviderConfig, provider_id)).api_key == "sk-test-env-api"


def test_an_upgraded_custom_endpoint_is_told_what_to_set(monkeypatch):
    """One custom endpoint on the environment key, from before that key needed an address."""
    import httpx
    import respx

    from vibonomics import http
    from vibonomics.catalog.modelsdev import ModelsDevCatalog

    async def empty_catalog(force: bool = False):
        return ModelsDevCatalog({})

    monkeypatch.setattr(jobs, "load_catalog", empty_catalog)
    monkeypatch.setattr(http, "_client", None)
    monkeypatch.setenv(CUSTOM_KEY, "sk-test-env-api")
    monkeypatch.delenv(CUSTOM_KEY_URL, raising=False)
    provider_id = _row("custom-openai", "https://user:pw@upgraded.example:8443/v1")
    with respx.mock as router:
        route = router.get("https://upgraded.example:8443/v1/models").mock(return_value=httpx.Response(401, text="no"))
        asyncio.run(jobs._refresh_models(0, {provider_id}))
        assert route.called and "sk-test-env-api" not in str(route.calls[0].request.headers)
    with session_scope() as session:
        refreshed = session.get(ProviderConfig, provider_id).last_refresh_message
        logged = next(line for line in withheld_env_keys(session) if "upgraded.example" in line)
    for message in (refreshed, logged):
        assert f"Set {CUSTOM_KEY_URL}=https://upgraded.example:8443 if the key is for it" in message
        assert "sk-test-env-api" not in message


def test_the_connection_test_says_the_environment_key_was_not_used(monkeypatch, wire):
    client, _calls = wire
    monkeypatch.setenv(CUSTOM_KEY, "sk-test-env-api")
    monkeypatch.delenv(CUSTOM_KEY_URL, raising=False)
    provider_id = _row("custom-openai", "https://upgraded.example/v1")
    message = client.post(f"/api/providers/{provider_id}/test").json()["message"]
    assert f"Set {CUSTOM_KEY_URL}=https://upgraded.example" in message


def test_an_endpoint_that_needs_no_key_is_not_nagged(monkeypatch, wire):
    from vibonomics import http

    monkeypatch.setenv(CUSTOM_KEY, "sk-test-env-api")
    monkeypatch.setenv(CUSTOM_KEY_URL, "https://one.example/v1")
    monkeypatch.setattr(jobs, "load_catalog", api.load_catalog)
    monkeypatch.setattr(http, "_client", None)
    provider_id = _row("custom-openai", "http://open.example/v1")
    asyncio.run(jobs._refresh_models(0, {provider_id}))
    with session_scope() as session:
        assert CUSTOM_KEY not in session.get(ProviderConfig, provider_id).last_refresh_message


# -- a Base URL that is not an address --------------------------------------------------------------------------------


@pytest.mark.parametrize("base_url", ["https://xn--llm-.example.com/v1", "llm.example.com/v1", "ftp://llm.example.com"])
def test_a_base_url_that_is_no_address_is_refused_when_saved(monkeypatch, base_url):
    client = _client(monkeypatch)
    refused = client.post("/api/providers", json={"type": "custom-openai", "base_url": base_url})
    assert refused.status_code == 400 and "Base URL" in refused.json()["detail"]
    provider_id = _row("custom-openai", "https://llm.example/v1")
    assert client.put(f"/api/providers/{provider_id}", json={"base_url": base_url}).status_code == 400
    assert _stored(provider_id)[1] == "https://llm.example/v1"


def test_a_malformed_base_url_stored_earlier_breaks_nothing_and_can_be_repaired(monkeypatch):
    monkeypatch.setenv(CUSTOM_KEY, "sk-test-env-api")
    monkeypatch.setenv(CUSTOM_KEY_URL, "https://llm.example/v1")
    bad = "https://xn--llm-.example.com/v1"
    provider_id = _row("custom-openai", bad)
    client = _client(monkeypatch)
    with session_scope() as session:
        assert any(bad in line for line in withheld_env_keys(session))  # what the start does
    assert client.get("/api/providers").status_code == 200
    assert client.put(f"/api/providers/{provider_id}", json={"name": "Renamed", "base_url": bad}).status_code == 200
    assert client.put(f"/api/providers/{provider_id}", json={"base_url": "https://llm.example/v1"}).status_code == 200


def test_a_failure_in_the_start_up_advice_does_not_stop_the_start(monkeypatch):
    from vibonomics import app as app_module

    async def nothing(*_args, **_kwargs):
        return None

    def broken(_session):
        raise ValueError("unreadable row")

    monkeypatch.setattr(app_module, "close_client", nothing)  # another test's client belongs to another loop
    monkeypatch.setattr(app_module, "withheld_env_keys", broken)
    monkeypatch.setattr(app_module, "_startup_work", nothing)
    monkeypatch.setattr(app_module.events, "bind_loop", lambda _loop: None)  # it would outlive this test's loop
    monkeypatch.setattr(app_module.scheduler, "start", lambda _settings: None)
    monkeypatch.setattr(app_module.scheduler, "shutdown", lambda: None)
    with TestClient(app_module.create_app()) as client:
        assert client.get("/ping").status_code == 200
