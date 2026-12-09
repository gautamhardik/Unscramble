"""Score the model on the hand-labelled images in test_images/labels.csv."""

import csv
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]

LABELS = REPO_ROOT / "test_images" / "labels.csv"


def _rows():
    with LABELS.open(newline="") as f:
        return list(csv.DictReader(f))


def test_labels_cover_every_image():
    labelled = {r["file"] for r in _rows()}
    on_disk = {p.name for p in (REPO_ROOT / "test_images").glob("*.png")}
    assert labelled == on_disk
    assert all(len(r["text"]) == 6 for r in _rows())


def test_model_reads_labelled_images(client):
    from app.utils.rate_limiter import limiter

    rows = _rows()
    first = (REPO_ROOT / "test_images" / rows[0]["file"]).read_bytes()
    if first.startswith(b"version https://git-lfs"):
        pytest.skip("test images are Git LFS pointers; run `git lfs pull`")
    wrong = []
    for r in rows:
        limiter.reset()
        data = (REPO_ROOT / "test_images" / r["file"]).read_bytes()
        res = client.post("/api/v1/predict", files={"file": (r["file"], data, "image/png")})
        assert res.status_code == 200, res.text
        if res.json()["prediction"] != r["text"]:
            wrong.append((r["file"], r["text"], res.json()["prediction"]))
    assert not wrong, f"{len(wrong)}/{len(rows)} misread: {wrong}"
