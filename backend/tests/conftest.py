import os
import tempfile

# Point the app at a throwaway config dir before any vibonomics module reads its config.
os.environ.setdefault("VIBONOMICS_CONFIG_DIR", tempfile.mkdtemp(prefix="vibonomics-test-"))
os.environ.setdefault("VIBONOMICS_SECRET_KEY", "test-secret")
# Most tests are about something else than the login. Without this an app with no password serves nobody.
os.environ.setdefault("VIBONOMICS_ALLOW_NO_PASSWORD", "1")

import pytest


@pytest.fixture(autouse=True)
def _fresh_login_limit():
    """The limit on wrong passwords counts over the whole process, so each test starts with none."""
    from vibonomics.login_limit import limiter

    limiter.reset()
    yield
    limiter.reset()
