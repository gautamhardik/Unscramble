# Operational Hardening

Security, reliability, and performance measures in the FastAPI backend. The issues behind them are listed in [AUDIT.md](AUDIT.md). Every measure below has a test in `backend/tests/test_api.py`.

---

## 1. Request size limits

**`BodySizeLimitMiddleware` (`app/main.py`)**, a pure ASGI middleware that runs before the multipart parser:

- Rejects a declared `Content-Length` over the limit with `413` before reading anything.
- Counts body bytes as they arrive. Once the count passes the limit, it replies `413` and the app sees a client disconnect. Chunked uploads, or a wrong `Content-Length`, cannot get past it.
- Limits: `MAX_FILE_SIZE_BYTES` + 16 KB multipart overhead for `/predict`, and that size × `MAX_BATCH_SIZE` for `/predict/batch`.

An earlier version checked file size by reading `UploadFile` in chunks inside the endpoint. That never protected memory: Starlette has already parsed and spooled the whole body by the time the endpoint runs. The streaming counter has to sit in front of the parser.

Within an accepted request, each file is still checked against `MAX_FILE_SIZE_BYTES`.

## 2. Image validation

`app/services/preprocessing.py`:

- **Structure:** `PIL.Image.verify()` must succeed, otherwise `400`.
- **Decompression bombs:** the decoded pixel count (from the header, before decoding) must be ≤ `MAX_IMAGE_PIXELS` (default 4 MP). A 140 KB PNG that declares 12000×12000 is rejected with `400` and never decoded. Pillow's own, looser bomb check is disabled so there is exactly one limit.
- **Declared type:** a part with an explicit non-image `Content-Type` is rejected. A part with no `Content-Type` is accepted and validated by its bytes (it used to cause a `500`).
- **Transparency:** images with an alpha channel are flattened onto white before grayscale conversion. OpenCV's grayscale decode drops alpha, which turned dark-on-transparent CAPTCHAs into garbage.
- **Shape:** inputs whose aspect ratio differs from 200×100 by more than 25% are still processed, but the response carries a warning. EXIF orientation is taken into account, so a phone photo stored rotated is measured as it is displayed.

## 3. Event loop isolation and bounded concurrency

Preprocessing and the forward pass run in `run_in_threadpool()`, so the event loop keeps accepting requests. The threadpool has about 40 workers, and each forward pass can use every torch thread. `InferenceService` therefore holds a semaphore of `MAX_CONCURRENT_INFERENCE` (default 2) slots, so the CPU is not oversubscribed. `TORCH_NUM_THREADS` can cap torch's intra-op threads.

## 4. Rate limiting

`app/utils/rate_limiter.py`, a token bucket per client (`RATE_LIMIT_PER_SEC`=2, `RATE_LIMIT_BURST`=5) on `POST /api/v1/predict*`:

- **Runs before the body is read.** It is ASGI middleware, not a FastAPI dependency. FastAPI parses form bodies before running dependencies, so the earlier dependency-based limiter still accepted and parsed a throttled client's whole upload. A `429` now goes out at once with a `Retry-After` header.
- **Proxy awareness:** with `FORWARDED_PROXY_HOPS=N` (the root `Dockerfile` sets 1 for Hugging Face Spaces), the client is the N-th `X-Forwarded-For` entry from the right: the address your outermost trusted proxy saw. Entries further left are supplied by the client and ignored. `0` (default) ignores the header entirely.
- **Bounded memory:** at most 10,000 keys, evicted least-recently-used.
- **Thread-safe:** guarded by a lock.
- **Limitation:** state is per process. Several workers or replicas each have their own buckets; use a shared store (e.g. Redis) if you need one global limit.

## 5. Error handling

- Validation errors → `400` with a specific message.
- Unexpected errors → `500` with `Internal error (request <id>)` only. The exception text goes to the server log, never to the client.
- Batch requests return one entry per file: a bad file gets an `error` and the others still get results.

## 6. CORS

Default origins are `["http://localhost:3000"]` and `allow_credentials=False` (the API uses no cookies). Wildcard origins are never combined with credentials. The bundled single-image deployment serves the UI from the same origin and needs no CORS at all.

Every response, including 413/429 rejections, carries `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin` (outermost middleware). `X-Frame-Options` is deliberately not set: Hugging Face Spaces shows the app inside an iframe on huggingface.co.

## 7. Dependencies

`pip-audit` and `npm audit` were clean on 2026-12-08 after upgrading Pillow 12.3.0 → 13.0.0 (42 advisories), torch 2.12.1 → 2.14.1, and Next.js 16.2.10 → 16.5.1. On 2026-12-09 `npm audit` flagged dev-only tooling (`cross-spawn`, `brace-expansion`, `browserslist`), fixed with a lockfile-only `npm audit fix`; production dependencies were unaffected. Re-run both before each release.

## 8. Startup and health

- Missing weights, or a Git LFS pointer file in place of the weights, stop startup with a clear message (fail fast).
- `/health` returns `200` only after the warmup forward pass succeeds, and `503` otherwise.
- `Dockerfile.backend` defines a Docker `HEALTHCHECK` on `/health`.

## Related Documentation

- [Engineering Audit](AUDIT.md): the reviews that identified each issue
- [Architecture](ARCHITECTURE.md): where these measures sit in the request lifecycle
- [API Specification](API.md): the error codes these protections return
