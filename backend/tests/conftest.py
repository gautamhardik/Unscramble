import os
import sys
from pathlib import Path

import pytest

# Avoid an OpenMP abort when several runtimes are loaded (e.g. conda + pip torch).
os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

REPO_ROOT = Path(__file__).resolve().parents[2]
SAMPLE = REPO_ROOT / "test_images" / "test-10.png"  # model predicts 7DUP98


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as c:
        yield c


@pytest.fixture(autouse=True)
def _reset_rate_limit():
    from app.utils.rate_limiter import limiter

    limiter.reset()
    yield


@pytest.fixture(scope="session")
def sample_png() -> bytes:
    data = SAMPLE.read_bytes()
    if data.startswith(b"version https://git-lfs"):
        pytest.skip("test images are Git LFS pointers; run `git lfs pull`")
    return data
