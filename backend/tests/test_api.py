import io

import pytest
from PIL import Image

API = "/api/v1"


def _png(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


def test_health(client):
    r = client.get(f"{API}/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok" and body["model_ready"] is True


def test_model_info(client):
    info = client.get(f"{API}/model-info").json()
    assert info["input_shape"] == [1, 1, 100, 200]
    assert info["output_shape"] == [1, 6, 31]
    assert 11_000_000 < info["parameters"] < 11_500_000
    assert len(info["vocabulary"]) == 31


def test_predict_sample(client, sample_png):
    r = client.post(f"{API}/predict", files={"file": ("s.png", sample_png, "image/png")})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["prediction"] == "7DUP98"
    assert len(body["char_confs"]) == 6
    # Label smoothing 0.1 trains each position toward ~90.3% softmax, so scores
    # near 99% (as the README once showed) do not occur in practice.
    assert 70 < body["confidence"] < 95
    assert body["low_confidence"] is False


def test_invalid_bytes_400(client):
    r = client.post(f"{API}/predict", files={"file": ("x.png", b"not-an-image", "image/png")})
    assert r.status_code == 400


def test_non_image_type_400(client, sample_png):
    r = client.post(f"{API}/predict", files={"file": ("x.txt", sample_png, "text/plain")})
    assert r.status_code == 400


def test_missing_part_content_type_is_not_500(client, sample_png):
    body = (
        b'--X\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\n\r\n'
        + sample_png
        + b"\r\n--X--\r\n"
    )
    r = client.post(
        f"{API}/predict", content=body, headers={"content-type": "multipart/form-data; boundary=X"}
    )
    assert r.status_code == 200, r.text
    assert r.json()["prediction"] == "7DUP98"


def test_decompression_bomb_rejected(client):
    bomb = _png(Image.new("L", (12000, 12000), 0))  # ~140 KB file, 144 MP canvas
    r = client.post(f"{API}/predict", files={"file": ("b.png", bomb, "image/png")})
    assert r.status_code == 400
    assert "pixels" in r.json()["detail"]


def test_transparent_png_flattened_on_white(client, sample_png):
    gray = Image.open(io.BytesIO(sample_png)).convert("L")
    rgba = Image.new("RGBA", gray.size, (0, 0, 0, 0))
    rgba.putalpha(Image.eval(gray, lambda p: 255 - p))  # dark ink on transparency
    r = client.post(f"{API}/predict", files={"file": ("t.png", _png(rgba), "image/png")})
    assert r.status_code == 200
    assert r.json()["prediction"] == "7DUP98"


def test_blank_image_flagged_low_confidence(client):
    r = client.post(
        f"{API}/predict",
        files={"file": ("w.png", _png(Image.new("L", (200, 100), 255)), "image/png")},
    )
    assert r.status_code == 200
    assert r.json()["low_confidence"] is True


def test_aspect_ratio_warning(client):
    r = client.post(
        f"{API}/predict",
        files={"file": ("sq.png", _png(Image.new("L", (300, 300), 255)), "image/png")},
    )
    assert r.status_code == 200
    assert r.json()["warnings"]


def test_batch_partial_failure(client, sample_png):
    files = [
        ("files", ("a.png", sample_png, "image/png")),
        ("files", ("bad.png", b"junk", "image/png")),
        ("files", ("c.png", sample_png, "image/png")),
    ]
    r = client.post(f"{API}/predict/batch", files=files)
    assert r.status_code == 200, r.text
    items = r.json()["items"]
    assert [i["filename"] for i in items] == ["a.png", "bad.png", "c.png"]
    assert items[0]["result"]["prediction"] == "7DUP98"
    assert items[1]["result"] is None and items[1]["error"]
    assert items[2]["result"]["prediction"] == "7DUP98"


def test_batch_limit(client, sample_png):
    files = [("files", (f"{i}.png", sample_png, "image/png")) for i in range(6)]
    assert client.post(f"{API}/predict/batch", files=files).status_code == 413


def test_content_length_limit(client):
    r = client.post(
        f"{API}/predict",
        content=b"x" * (6 * 1024 * 1024),
        headers={"content-type": "multipart/form-data; boundary=X"},
    )
    assert r.status_code == 413


def test_chunked_body_limit(client):
    # No Content-Length: the streaming byte counter must still stop it.
    def gen():
        for _ in range(7):
            yield b"x" * (1024 * 1024)

    r = client.post(
        f"{API}/predict", content=gen(), headers={"content-type": "multipart/form-data; boundary=X"}
    )
    assert r.status_code == 413


@pytest.fixture
def no_refill(monkeypatch):
    """Freeze token refill so rate-limit tests do not depend on request speed."""
    from app.utils.rate_limiter import limiter

    monkeypatch.setattr(limiter, "rate", 0.0)
    return limiter


def test_rate_limit(client, sample_png, no_refill):
    files = {"file": ("s.png", sample_png, "image/png")}
    codes = [client.post(f"{API}/predict", files=files).status_code for _ in range(7)]
    assert codes == [200] * 5 + [429] * 2


def test_rate_limit_rejects_before_reading_body(client, no_refill):
    for _ in range(5):
        no_refill.is_allowed("testclient")
    # Larger than the body-size limit: a 429 (not 413) shows the body was never read.
    r = client.post(
        f"{API}/predict",
        content=b"x" * (6 * 1024 * 1024),
        headers={"content-type": "multipart/form-data; boundary=X"},
    )
    assert r.status_code == 429
    assert "retry-after" in r.headers


def test_rate_limit_ignores_get(client, no_refill):
    for _ in range(5):
        no_refill.is_allowed("testclient")
    assert client.get(f"{API}/health").status_code == 200


def test_internal_errors_not_leaked(client, sample_png, monkeypatch):
    from app.services import inference

    def boom(_):
        raise RuntimeError("secret internal detail")

    monkeypatch.setattr(inference.inference_service, "predict_single", boom)
    r = client.post(f"{API}/predict", files={"file": ("s.png", sample_png, "image/png")})
    assert r.status_code == 500
    assert "secret" not in r.text


def test_cors_no_credentials(client):
    r = client.options(
        f"{API}/predict",
        headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "POST"},
    )
    assert r.headers.get("access-control-allow-origin") == "http://localhost:3000"
    assert "access-control-allow-credentials" not in r.headers


@pytest.mark.parametrize(
    "hops,header,expected",
    [
        (0, "6.6.6.6", "10.0.0.1"),  # header ignored without trusted proxies
        (1, "1.2.3.4", "1.2.3.4"),
        (1, "6.6.6.6, 1.2.3.4", "1.2.3.4"),  # forged left entry ignored
        (2, "6.6.6.6, 1.2.3.4, 10.1.1.1", "1.2.3.4"),
        (2, "1.2.3.4", "1.2.3.4"),  # shorter chain than configured
    ],
)
def test_proxy_client_key(monkeypatch, hops, header, expected):
    from app.utils import rate_limiter

    monkeypatch.setattr(rate_limiter.settings, "FORWARDED_PROXY_HOPS", hops)
    scope = {
        "type": "http",
        "headers": [(b"x-forwarded-for", header.encode())],
        "client": ("10.0.0.1", 1),
    }
    assert rate_limiter.client_key(scope) == expected


def test_exif_rotated_jpeg_no_false_warning(client, sample_png):
    gray = Image.open(io.BytesIO(sample_png)).convert("L")
    exif = Image.Exif()
    exif[0x0112] = 6  # stored portrait, displayed landscape
    buf = io.BytesIO()
    gray.rotate(90, expand=True).save(buf, "JPEG", quality=95, exif=exif.tobytes())
    r = client.post(f"{API}/predict", files={"file": ("r.jpg", buf.getvalue(), "image/jpeg")})
    assert r.status_code == 200
    assert r.json()["prediction"] == "7DUP98"
    assert r.json()["warnings"] == []


def test_batch_without_files_is_422(client):
    r = client.post(f"{API}/predict/batch", data={"x": "1"})
    assert r.status_code == 422


def test_limiter_evicts_idle_keys():
    from app.utils.rate_limiter import TokenBucketLimiter

    lim = TokenBucketLimiter(rate=1000.0, capacity=1.0, max_keys=10)
    for i in range(100):
        lim.is_allowed(f"ip{i}")
    assert len(lim._buckets) <= 10


def test_security_headers_on_every_response(client, sample_png, no_refill):
    ok = client.get(f"{API}/health")
    too_big = client.post(
        f"{API}/predict", content=b"x", headers={"content-length": str(50 * 1024 * 1024)}
    )
    files = {"file": ("a.png", sample_png, "image/png")}
    for _ in range(6):  # bucket holds 5; the 6th (or earlier, if the 413 used a token) is 429
        limited = client.post(f"{API}/predict", files=files)
    assert (ok.status_code, too_big.status_code, limited.status_code) == (200, 413, 429)
    for r in (ok, too_big, limited):
        assert r.headers["x-content-type-options"] == "nosniff"
        assert r.headers["referrer-policy"] == "strict-origin-when-cross-origin"
        assert "x-frame-options" not in r.headers  # the HF Space embeds the app in an iframe
