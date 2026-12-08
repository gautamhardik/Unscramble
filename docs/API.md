# API Specification

REST API exposed by the Unscramble backend. Interactive Swagger documentation is auto-generated at `/docs` on any running instance.

**Live instance:** [huggingface.co/spaces/Hardik-25/Unscramble](https://huggingface.co/spaces/Hardik-25/Unscramble)

---

## Base Path

All routes are prefixed with:

```
/api/v1
```

## Authentication

None. All endpoints are public and protected only by rate limiting (see [HARDENING.md](HARDENING.md)). If deploying beyond a portfolio/demo context, place this API behind an auth layer or API gateway.

---

## Endpoints

### `GET /`

Root endpoint. Returns a welcome message and links to further documentation.

**Response `200 OK`**
```json
{
  "message": "Welcome to Unscramble API",
  "docs_url": "/docs",
  "health_check": "/api/v1/health"
}
```

---

### `GET /api/v1/health`

Liveness/readiness probe. Reports model status, hardware capabilities, and service uptime — suitable for Kubernetes/cloud health checks.

**Response `200 OK`**
```json
{
  "status": "ok",
  "version": "1.0.0",
  "model_version": "1.0.0",
  "device": "cpu",
  "cuda_available": false,
  "model_ready": true,
  "uptime": "145.20s",
  "requests_served": 12
}
```

**Errors**

| Status | Cause |
|---|---|
| `503 Service Unavailable` | Model warmup did not succeed |

---

### `GET /api/v1/model-info`

Returns metadata describing the loaded model.

**Response `200 OK`**
```json
{
  "version": "1.0.0",
  "parameters": 11186143,
  "architecture": "ResNet-18 (grayscale input, 6 per-position classifiers)",
  "input_shape": [1, 1, 100, 200],
  "output_shape": [1, 6, 31],
  "vocabulary": "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
}
```

---

### `POST /api/v1/predict`

Predicts the character sequence for a single CAPTCHA image.

**Headers**
```
Content-Type: multipart/form-data
```

**Body**

| Field | Type | Constraints |
|---|---|---|
| `file` | binary | Any image format PIL and OpenCV can decode (PNG, JPEG, ...), max **5MB**, max **4 MP** decoded |

**Response `200 OK`**
```json
{
  "request_id": "c092e7dc-0740-4c8d-9ed5-f9aeab5f3b39",
  "prediction": "7DUP98",
  "confidence": 87.47,
  "char_confs": [84.63, 89.46, 77.37, 88.03, 94.42, 90.89],
  "processing_ms": 21.8,
  "low_confidence": false,
  "warnings": []
}
```

**Errors**

| Status | Cause |
|---|---|
| `400 Bad Request` | Not a valid image, non-image `Content-Type`, or more than `MAX_IMAGE_PIXELS` pixels |
| `413 Payload Too Large` | File or request body exceeds the size limit |
| `429 Too Many Requests` | Rate limit exceeded |
| `503 Service Unavailable` | Model not ready |

---

### `POST /api/v1/predict/batch`

Predicts character sequences for up to 5 CAPTCHA images in a single batched run. Each file gets its own result or error: one bad file does not fail the batch.

**Headers**
```
Content-Type: multipart/form-data
```

**Body**

| Field | Type | Constraints |
|---|---|---|
| `files` | binary[] | up to **5** images, each ≤ **5MB** |

**Response `200 OK`**
```json
{
  "request_id": "c092e7dc-0740-4c8d-9ed5-f9aeab5f3b39",
  "items": [
    {
      "filename": "a.png",
      "result": {
        "request_id": "c092e7dc-0740-4c8d-9ed5-f9aeab5f3b39",
        "prediction": "7DUP98",
        "confidence": 87.47,
        "char_confs": [84.63, 89.46, 77.37, 88.03, 94.42, 90.89],
        "processing_ms": 17.2,
        "low_confidence": false,
        "warnings": []
      },
      "error": null
    },
    {
      "filename": "broken.png",
      "result": null,
      "error": "Invalid or corrupted image file structure."
    }
  ],
  "total_processing_ms": 34.4
}
```

**Errors**

| Status | Cause |
|---|---|
| `400 Bad Request` | No files uploaded |
| `413 Payload Too Large` | More than 5 files, or a file exceeds the size limit |
| `429 Too Many Requests` | Rate limit exceeded |

---

## Response Field Reference

| Field | Type | Description |
|---|---|---|
| `request_id` | string (UUID) | Unique identifier for tracing this request through logs |
| `prediction` | string | Decoded 6-character sequence |
| `confidence` | float | Overall confidence (%), averaged across the 6 positions |
| `char_confs` | float[6] | Per-position confidence (%), in sequence order |
| `processing_ms` | float | Forward-pass time for this image (in a batch: batch time divided by images) |
| `low_confidence` | bool | `confidence` below `LOW_CONFIDENCE_THRESHOLD` (default 60). Label smoothing during training means a confident read is ~85-92%, not ~100% |
| `warnings` | string[] | Non-fatal issues, e.g. an aspect ratio far from 200×100 |

## Rate Limiting

Requests are limited per client via a token-bucket algorithm: **2 requests/second**, burst capacity of **5** (configurable). Behind reverse proxies you control, set `FORWARDED_PROXY_HOPS` to their number so clients are told apart by `X-Forwarded-For`. A `429` carries a `Retry-After` header, and it is returned before the request body is read. Exceeding this returns `429 Too Many Requests`. See [HARDENING.md](HARDENING.md#4-rate-limiting) for implementation details.

## Related Documentation

- [Architecture](ARCHITECTURE.md) — how requests flow through the system
- [Hardening Notes](HARDENING.md) — validation, limits, and defensive measures behind these endpoints
