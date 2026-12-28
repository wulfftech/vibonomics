"""The compose file and the documented set-up behind a proxy have to agree."""

from __future__ import annotations

from pathlib import Path


def test_the_documented_proxy_set_up_does_not_publish_the_port():
    root = Path(__file__).resolve().parents[2]
    compose = (root / "docker-compose.yml").read_text(encoding="utf-8")
    assert '"${VIBONOMICS_BIND:+${VIBONOMICS_BIND}:}${VIBONOMICS_PORT:-2289}:2289"' in compose
    readme = (root / "README.md").read_text(encoding="utf-8")
    example = readme.split("### On the internet")[1].split("```sh")[1].split("```")[0]
    assert "VIBONOMICS_BIND=127.0.0.1" in example and "VIBONOMICS_PASSWORD=" in example
