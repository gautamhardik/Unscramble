# Deployment Guide

How to configure and deploy Unscramble in development and production environments.

**Live reference deployment:** [huggingface.co/spaces/Hardik-25/Unscramble](https://huggingface.co/spaces/Hardik-25/Unscramble)

---

## 1. Environment Variables

Backend config (`backend/.env`):

| Variable | Default | Description |
|---|---|---|
| `MODEL_PATH` | `weights/final_resnet18_captcha.pth` | Path to PyTorch model weights |
| `NUM_CHARS` | `31` | Output vocabulary size |
| `MAX_FILE_SIZE_BYTES` | `5242880` (5MB) | Max single-file upload size |
| `MAX_BATCH_SIZE` | `5` | Max files per batch request |
| `MAX_IMAGE_PIXELS` | `4000000` | Max decoded pixels per image (decompression-bomb guard) |
| `LOW_CONFIDENCE_THRESHOLD` | `60` | Mean confidence (%) below which `low_confidence` is set |
| `MAX_CONCURRENT_INFERENCE` | `2` | Forward passes allowed at once |
| `TORCH_NUM_THREADS` | `0` | torch intra-op threads (`0` = torch default) |
| `RATE_LIMIT_PER_SEC` / `RATE_LIMIT_BURST` | `2` / `5` | Token-bucket rate limit per client |
| `FORWARDED_PROXY_HOPS` | `0` | Number of reverse proxies you control in front of the app; the client IP is the N-th `X-Forwarded-For` entry from the right. `0` ignores the header (clients can forge it) |
| `IMAGE_HEIGHT` | `100` | Preprocessed image height |
| `IMAGE_WIDTH` | `200` | Preprocessed image width |
| `CORS_ORIGINS` | `["http://localhost:3000"]` | Browser origins allowed to call the API (not needed when the API serves the UI itself) |

Relative paths (e.g. `MODEL_PATH`) and `.env` are resolved against `backend/`, so the server can be started from any directory.

Frontend config (`frontend/.env.local`):

| Variable | Description |
|---|---|
| `NEXT_PUBLIC_API_URL` | Backend API base URL, e.g. `http://localhost:8000/api/v1`. Inlined at **build** time (the frontend is a static export) |

Model weights are stored in Git LFS. Without `git lfs pull`, the weights file is a small pointer and the backend refuses to start with a message saying so.

---

## 2. Docker Compose (Recommended)

```bash
# Build and run all services
docker compose up --build -d

# Tail logs
docker compose logs -f

# Stop
docker compose down
```

| Service | URL |
|---|---|
| Frontend (static build served by nginx) | `http://localhost:3000` |
| Backend API | `http://localhost:8000` |
| Swagger Docs | `http://localhost:8000/docs` |

---

## 3. Local Virtual Environment

### Backend

```bash
cd backend
python -m venv venv
source venv/bin/activate       # Windows: venv\Scripts\activate
pip install -r requirements.txt --extra-index-url https://download.pytorch.org/whl/cpu   # drop the index for CUDA builds
pip install -r requirements-dev.txt   # tests and lint
uvicorn app.main:app --port 8000 --reload
```

### Frontend

```bash
cd frontend
npm ci          # Node >= 20.9
npm run dev
```

---

## 4. Cloud Deployment

Unscramble's decoupled architecture supports independent deployment of frontend and backend.

### Reference deployment (this project)

The live demo runs the full stack as a single Docker image (root `Dockerfile`) on **Hugging Face Spaces**: FastAPI serves both the API and the static frontend on port 7860, runs as a non-root user, and sets `FORWARDED_PROXY_HOPS=1` because Spaces sits behind a proxy. See [`huggingface.co/spaces/Hardik-25/Unscramble`](https://huggingface.co/spaces/Hardik-25/Unscramble).

**Updating the Space.** The Space is a separate repository holding a copy of this one. Two things differ from a plain `git push`:

- The Space's `README.md` must start with its YAML config block (`sdk: docker`, `app_port: 7860`, title, emoji). This repository's README does not have it, so add it to the copy you upload.
- Hugging Face now requires a paid plan to *create* Docker Spaces on free accounts. Existing Spaces still update and rebuild on the free CPU tier, but `hf upload` fails with `402 Payment Required` because it calls the create endpoint first. `huggingface_hub.upload_folder` does not, and works.

```bash
hf auth login                                        # once, with a write token
git -c core.autocrlf=false worktree add --detach ../space-export master   # LF line endings, real LFS files
# prepend the YAML block to ../space-export/README.md, then:
python -c "from huggingface_hub import upload_folder; upload_folder(repo_id='Hardik-25/Unscramble', repo_type='space', folder_path='../space-export', ignore_patterns=['.git/*', '.git'], delete_patterns=['*'])"
git worktree remove --force ../space-export
```

### Alternative topologies

| Component | Recommended | Alternative |
|---|---|---|
| Frontend | Any static host (Vercel, Netlify, nginx) | It is a static export (`frontend/out`) |
| Backend | Render | Hugging Face Spaces, Railway, self-managed container host |

### Production hardening checklist

- **Reverse proxy:** place Nginx or a cloud load balancer in front of FastAPI for SSL termination, HTTP→HTTPS redirects, and request timeouts.
- **CORS:** set the actual frontend origin:
  ```env
  CORS_ORIGINS=["https://my-ocr-app.com"]
  ```
- **Compute sizing:** the forward pass took ~22 ms median on a 16-thread desktop CPU (batch of 1); full request time adds upload, decoding and framework overhead. Measure throughput on your target hardware, and tune `MAX_CONCURRENT_INFERENCE` / `TORCH_NUM_THREADS` together. The default rate limit (2 req/s per client) also caps per-user throughput.
- **Shared state:** the current rate limiter and request counters are in-process — if scaling to multiple backend instances, back them with Redis (or equivalent) instead of local memory.

## Related Documentation

- [Architecture](ARCHITECTURE.md) — what's being deployed
- [Hardening Notes](HARDENING.md) — security posture to configure per environment
- [Engineering Audit](AUDIT.md) — known scale-out caveats for multi-instance deployment
