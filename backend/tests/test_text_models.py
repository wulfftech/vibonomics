"""Media generators (music, image, video) stay off the board and out of presets."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete

from vibonomics.app import create_app
from vibonomics.catalog.modelsdev import ModelsDevCatalog
from vibonomics.config import get_config
from vibonomics.db import init_db, session_scope
from vibonomics.orm import Model, ProviderConfig

PROVIDER = "Text-only test provider"


def test_generates_media_reads_the_output_modalities():
    assert not Model(output_modalities=["text"]).generates_media
    assert not Model(output_modalities=[]).generates_media, "unknown counts as text"
    # As OpenRouter lists them: media generators name "text" among their outputs too.
    assert Model(output_modalities=["text", "audio"]).generates_media  # Lyria
    assert Model(output_modalities=["image", "text"]).generates_media  # Nano Banana
    assert Model(output_modalities=["text", "video"]).generates_media


@pytest.fixture
def client(monkeypatch) -> tuple[TestClient, dict[str, int]]:
    monkeypatch.delenv("VIBONOMICS_PASSWORD", raising=False)

    async def no_catalog(force: bool = False) -> ModelsDevCatalog:
        return ModelsDevCatalog({})

    monkeypatch.setattr("vibonomics.api.models.load_catalog", no_catalog)
    get_config.cache_clear()
    init_db()
    with session_scope() as session:
        session.execute(delete(ProviderConfig).where(ProviderConfig.name == PROVIDER))
        provider = ProviderConfig(type="openrouter", name=PROVIDER, enabled=True)
        session.add(provider)
        session.flush()
        rows = {
            "chat": Model(
                provider_config_id=provider.id,
                model_id="acme/chat",
                name="Chat",
                input_modalities=["text", "image"],
                output_modalities=["text"],
            ),
            "music": Model(
                provider_config_id=provider.id,
                model_id="google/lyria-3-pro-preview",
                name="Lyria 3 Pro Preview",
                input_modalities=["text", "image"],
                output_modalities=["text", "audio"],
            ),
        }
        session.add_all(rows.values())
        session.flush()
        ids = {name: row.id for name, row in rows.items()}
    yield TestClient(create_app()), ids
    with session_scope() as session:
        session.execute(delete(ProviderConfig).where(ProviderConfig.name == PROVIDER))
    get_config.cache_clear()


def test_the_board_leaves_out_a_model_that_only_makes_audio(client):
    http, ids = client
    listed = {row["id"] for row in http.get("/api/models").json()["models"]}
    assert ids["chat"] in listed
    assert ids["music"] not in listed
