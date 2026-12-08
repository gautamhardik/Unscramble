# Engineering Audit Report

Internal engineering reviews of Unscramble (formerly VisionSeq; written by the project, not an independent third party), covering architecture, security, inference latency, and concurrency. They drove the hardening work documented in [HARDENING.md](HARDENING.md).

- **Review 1:** BUG-001 to BUG-008 below.
- **Review 2:** found that some Review 1 fixes were incomplete, plus new issues in CI, deployment, the frontend, and the published results. See [Review 2](#review-2).
- **Review 3:** dependency vulnerabilities and smaller issues left by Review 2. See [Review 3](#review-3).

---

## Scope

The review covered:
- Backend request-handling architecture (FastAPI)
- Model serving pattern (PyTorch singleton service)
- Input validation and file-upload handling
- Concurrency behavior under load
- Dependency and deployment configuration
- Observability and health reporting

---

## Positive Findings

| Area | Finding |
|---|---|
| **Model Singleton** | Model is loaded once at startup (`InferenceService.__init__`), eliminating load latency from the request path |
| **Thread Safety** | The model runs safely in `eval()` mode across concurrent requests on a single GPU |
| **Device Selection** | Automatic `cuda` → `cpu` fallback handles heterogeneous deployment environments without config changes |
| **Request Logging** | Structured logging (`loguru`) captures request IDs, inference latency, and prediction confidence |
| **Fail-Fast Startup** | Missing model weights (or a Git LFS pointer in their place) stop the server at boot with a clear message |

---

## Findings & Remediations

### BUG-001 — Unbounded File Uploads (Denial of Service)
**Severity:** Critical
**Finding:** Endpoints had no protection against memory exhaustion from oversized payloads.
**Remediation (Review 1):** `Content-Length` middleware plus chunked reads in the endpoint. **Review 2:** the chunked reads did not bound memory, because the multipart body is fully parsed before the endpoint runs. Replaced with a streaming byte counter in ASGI middleware, and added a decoded-pixel cap.

### BUG-002 — Blocking I/O in Async Handlers
**Severity:** Critical
**Finding:** CPU-bound preprocessing and PyTorch forward passes executed synchronously on the FastAPI event loop, blocking concurrent request handling.
**Remediation:** Offloaded both stages to background threads via `run_in_threadpool()`.

### BUG-003 — Insecure MIME Type Validation
**Severity:** High
**Finding:** Validation relied on filename/content-type strings alone, allowing disguised malicious payloads to pass as images.
**Remediation:** Enforced physical structural validation via `PIL.Image.verify()`, mapping failures to `400 Bad Request`. **Review 2:** a part with no `Content-Type` still caused a `500`; fixed.

### BUG-004 — Unpinned Dependencies
**Severity:** Medium
**Finding:** Loose version bounds (e.g. `torch>=2.0.0`) risked unreproducible builds over time.
**Remediation:** All packages pinned; lock files generated. **Review 2:** `requirements.lock` was saved as UTF-16 (pip cannot read it) and `package-lock.json` was out of sync (`npm ci` failed). `package-lock.json` regenerated; `requirements.lock` later removed (Review 3) because nothing installed from it.

### BUG-005 — Missing Model Warmup
**Severity:** Low
**Finding:** First request paid the full CUDA cold-start penalty.
**Remediation:** Dummy-tensor inference executed at startup.

### BUG-006 — Hardcoded Image Specs
**Severity:** Low
**Finding:** Input dimensions and vocabulary size were hardcoded in endpoint logic.
**Remediation:** Centralized into `config.py`, referenced dynamically.

### BUG-007 — Shallow Health Checks
**Severity:** Low
**Finding:** Health endpoint returned static status regardless of actual model/hardware state.
**Remediation:** Health checks now verify model readiness and GPU availability, returning `503` when unhealthy. **Review 2:** warmup failures were ignored, so health always reported ready; health now depends on warmup succeeding.

### BUG-008 — Missing Rate Limiting
**Severity:** Low
**Finding:** No throttling exposed the GPU/CPU to resource-exhaustion abuse.
**Remediation:** Lightweight in-memory token-bucket limiter added as a route dependency. **Review 2:** behind the Hugging Face proxy all users shared one bucket, and the per-IP tables grew without bound. Fixed with trusted `X-Forwarded-For` handling and LRU-bounded buckets.

---

## Review 2

The second review ran the code, tests and builds instead of only reading them. Findings and fixes:

| Area | Finding | Fix |
|---|---|---|
| CI | Workflow triggered on `main`, but the repo uses `master`, so CI had never run. It would also have failed: `npm ci` (stale lockfile), ruff (3 errors), Node 18 (Next 16 needs >= 20.9), and the test step only echoed "No tests found." | Triggers on `master` and `main`, Node 22, Python 3.12, pinned dev tools, ruff config, real pytest suite, frontend lint, type-check and build |
| Deployment | `docker compose` frontend ran `next start` against a static export (it exits); compose volumes hid the build; Docker installed CUDA torch; ran as root; no `.dockerignore` | nginx serves the static build; volumes removed; CPU wheels; non-root user; `.dockerignore`; backend `HEALTHCHECK` |
| Backend | Missing part `Content-Type` → 500; decompression bombs decoded; transparent PNGs mis-read; internal error text returned to clients; CORS `*` with credentials; batch all-or-nothing; unbounded concurrent forward passes; paths relative to the working directory | See [HARDENING.md](HARDENING.md) |
| Frontend | Hardcoded "API Healthy / CUDA / 17ms" panel; fake progress steps plus ~2 s of artificial delay; no retry after errors; object-URL leaks; results misaligned when files were removed; lint errors | Live `/health` panel, real progress indicator, retry, per-file result cards, lint clean |
| Published results | README confidences (99.7%, 99.4%) do not match the model (87.5%, 88.2%); "trained from scratch" contradicted the ImageNet init; "stratified split" and "1 duplicate removed" were not true of the notebook; GPU latency figures had no measurement | Text corrected, latency re-measured, evaluation caveats added |

Not fixed, because it needs new data or a retraining run: there is still no labelled held-out test set, so the accuracy figures remain validation-set estimates.

## Review 3

| # | Finding | Fix |
|---|---|---|
| R1, R2, R5 | Pillow 12.3.0 (42 advisories), Next.js 16.2.10 (critical), nanoid/sharp (high), torch 2.12.1 | Pillow 13.0.0, torch 2.14.1 / torchvision 0.29.1, Next.js 16.5.1, `npm audit fix`; both audits clean |
| R4 | Rate-limit test depended on request speed and failed under CPU load | Token refill frozen in tests; verified under load |
| R6 | Throttled clients' uploads were still fully parsed before the 429 | Rate limiting moved to ASGI middleware ahead of body parsing; `Retry-After` added |
| R7 | Proxy handling assumed exactly one proxy | `FORWARDED_PROXY_HOPS` setting |
| R8 | EXIF-rotated JPEGs got a false aspect warning | Header size corrected for EXIF orientation |
| R9 | Wrong parameter count in API.md | Corrected to 11,186,143 |
| R10 | Unused `requirements.lock` pinned a vulnerable setuptools | Removed; `requirements.txt` is the single source |
| R11 | Old result cards stayed visible after a failed run; tests hid deprecation warnings | Cards cleared per run; warning filter removed, which surfaced and fixed an `httpx` deprecation |

## Status

| Category | Status |
|---|---|
| CI | ✅ Lint, tests and builds on every push and pull request |
| Dependencies | ✅ `pip-audit` and `npm audit` clean (2026-12-08) |
| Backend security | ✅ Review 1 and 2 findings fixed and covered by tests |
| Frontend | ✅ Shows live API status and real results |
| Evaluation | ⚠ Validation-set metrics only; no held-out labelled test score |
| Scalability | ⚠ Single instance; rate limiter and counters are per process (Redis needed for several replicas) |
| Observability | ⚠ Logs only; no metrics export |

## Related Documentation

- [Hardening Notes](HARDENING.md) — implementation detail behind each remediation above
- [Architecture](ARCHITECTURE.md) — the design these reviews evaluated
- [Deployment Guide](DEPLOYMENT.md) — production configuration guidance, including CORS
