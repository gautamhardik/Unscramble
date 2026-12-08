<div align="center">

<img src="assets/wordmark.png" alt="Unscramble wordmark: the letters of the name on coloured tiles, tumbled on the left and lined up on the right" width="420">

# Unscramble

### Reading distorted 6-character CAPTCHAs with a single ResNet-18 forward pass

**99.94% character accuracy · 99.70% exact-match accuracy · ~22 ms per image on a CPU**<br>
A deep-learning OCR model, shipped as a hardened FastAPI service and a Next.js web app.

[![Live Demo](https://img.shields.io/badge/demo-Hugging%20Face-FFD21E?logo=huggingface&logoColor=black)](https://huggingface.co/spaces/Hardik-25/Unscramble)
[![CI](https://github.com/gautamhardik/Unscramble/actions/workflows/ci.yml/badge.svg)](https://github.com/gautamhardik/Unscramble/actions/workflows/ci.yml)
[![Python](https://img.shields.io/badge/python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![PyTorch](https://img.shields.io/badge/PyTorch-2.14-EE4C2C?logo=pytorch&logoColor=white)](https://pytorch.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js&logoColor=white)](https://nextjs.org/)
[![Docker](https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white)](docs/DEPLOYMENT.md)

**[Live demo](https://huggingface.co/spaces/Hardik-25/Unscramble)** · **[How it works](#how-it-works)** · **[API](#use-the-api)** · **[Run it locally](#quick-start)** · **[Docs](docs)**

<img src="assets/ui-demo.jpg" alt="Unscramble landing page: the tile wordmark and headline over a three.js scene of drifting CAPTCHA glyphs, with the four accuracy figures on coloured tiles" width="860">

</div>

---

## Demo

<p align="center">
  <a href="assets/launch-video.mp4"><img src="assets/launch-preview.gif" alt="Launch video preview: scrambled CAPTCHA letters lock into the Unscramble tile wordmark, then the headline appears" width="760"></a>
  <br>
  <a href="assets/launch-video.mp4"><b>▶ Watch the 45-second launch video</b></a>: the problem, a live decode of one and five CAPTCHAs, the numbers and how it works
</p>

<p align="center"><img src="assets/ui-results.jpg" alt="Three CAPTCHAs decoded in one batch: 7DUP98, P2T5VA and PUBDCD, each with a confidence bar and per-character bars" width="860"></p>

## At a glance

| | |
|---|---|
| **Problem** | Read 6-character CAPTCHAs built to defeat OCR: overlapping glyphs, noise, blobs, warping |
| **Approach** | ResNet-18 with one classifier per character position, so all 6 characters come out of one forward pass, with no CTC or alignment |
| **Accuracy** | 99.94% of characters and 99.70% of whole strings correct on 2,000 validation images: [6 wrong strings](#results) |
| **Speed** | ~22 ms median forward pass on a CPU, batch of 1 |
| **Service** | FastAPI with streamed upload limits, decompression-bomb guard, proxy-aware rate limiting, per-file batch results, low-confidence flags |
| **Quality** | 27 automated API tests, ruff, ESLint, TypeScript checks, `pip-audit` and `npm audit` clean, CI on every push |
| **Deploy** | `docker compose up --build`, or a single non-root image for Hugging Face Spaces |

## How it works

```mermaid
flowchart LR
    A["CAPTCHA image<br/>(any size, PNG / JPEG / GIF / WebP)"] --> B["Validate<br/>size, pixels, format"]
    B --> C["Preprocess<br/>flatten alpha · grayscale · 200×100 · [0,1]"]
    C --> D["ResNet-18 backbone<br/>1-channel stem"]
    D --> E["AdaptiveAvgPool → 6 × 512<br/>one feature vector per position"]
    E --> F["Shared Linear(512 → 31)<br/>softmax per position"]
    F --> G["7DUP98<br/>+ per-character confidence"]
```

Every CAPTCHA in the dataset is exactly 6 characters long, so the model doesn't need to work out where characters start and stop (which is what CTC is for). It treats the image as **six classification problems solved at once**:

- **Backbone:** torchvision ResNet-18, initialised from ImageNet weights, with the first convolution replaced to take 1-channel (grayscale) input. That first layer is therefore trained from scratch.
- **Six positions:** `AdaptiveAvgPool2d((1, 6))` collapses the feature map into six 512-dimensional column features, left to right.
- **One shared classifier:** a single `Linear(512, 31)` labels every position. Sharing it means each character shape is learned once, wherever it appears.
- **Training:** summed cross-entropy over the 6 positions with 0.1 label smoothing, AdamW (lr 3e-4, wd 1e-4), `ReduceLROnPlateau`, gradient clipping at 5.0, batch 128, 40 epochs on a Tesla T4.

| Design choice | Alternative | Why |
|---|---|---|
| Per-position classifiers | CTC with a blank token | Length is fixed at 6, so CTC's variable-length alignment adds complexity without benefit |
| ResNet-18 | ResNet-34/50, custom CNN | Enough capacity for 100×200 inputs; smaller is safer with ~18K training images |
| Label smoothing 0.1 | None | Keeps the model from becoming over-confident within the first epochs |
| 31-symbol vocabulary | Full 36 alphanumerics | The dataset never uses `0`, `1`, `I`, `L`, `O`, which are easy to confuse |

The full data pipeline and request flow are in [ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Results

| Metric | Validation (2,000 images) |
|---|---|
| Character accuracy | **99.94%**: about 1 wrong character in 1,667 |
| Sequence (exact-match) accuracy | **99.70%**: 6 of 2,000 strings had any error |
| Character error rate | **0.06%** |

The model reached 99.83% character accuracy after the first epoch (~73 s on a T4). The best checkpoint came at epoch 4, and later epochs stayed between 99.93% and 99.94%.

| Input | Prediction | Confidence |
|:---:|:---:|:---:|
| <img src="assets/sample-7DUP98.png" width="200" alt="CAPTCHA 7DUP98"> | `7DUP98` | 87.5% |
| <img src="assets/sample-6CUKRD.png" width="200" alt="CAPTCHA 6CUKRD"> | `6CUKRD` | 88.2% |
| <img src="assets/sample-DX3YJ3.png" width="200" alt="CAPTCHA DX3YJ3"> | `DX3YJ3` | 77.2% |

<sub>Images from the unlabelled test set; outputs from the live API. Confidences sit near 90% rather than 100% because of label smoothing; see [Reading the confidence score](#reading-the-confidence-score).</sub>

> **How to read these numbers.** The validation split was also used to choose the checkpoint and to schedule the learning rate, so these figures are somewhat optimistic. The 2,761 test images have no labels, so no independent test score exists. The data split is random 90/10 (`random_state=42`, not stratified).

## Use the API

```bash
curl -F "file=@test_images/test-10.png" http://localhost:8000/api/v1/predict
```

```json
{
  "request_id": "9c29414a-fa7f-4ccd-add7-a5dfcdcf4400",
  "prediction": "7DUP98",
  "confidence": 87.47,
  "char_confs": [84.63, 89.46, 77.38, 88.03, 94.43, 90.89],
  "processing_ms": 21.8,
  "low_confidence": false,
  "warnings": []
}
```

| Endpoint | Purpose |
|---|---|
| `POST /api/v1/predict` | One image → prediction, overall and per-character confidence |
| `POST /api/v1/predict/batch` | Up to 5 images in one forward pass; each file gets its own result **or** error, so one bad file doesn't fail the batch |
| `GET /api/v1/health` | Readiness: `200` only after the model has loaded and warmed up |
| `GET /api/v1/model-info` | Input/output shapes, vocabulary, parameter count (11,186,143) |
| `GET /docs` | Interactive Swagger UI |

Full request/response schemas and error codes: [API.md](docs/API.md).

### Reading the confidence score

`confidence` is the mean of the six per-position softmax maxima. Because of label smoothing, a confident, correct read usually scores **85–92%**. Below `LOW_CONFIDENCE_THRESHOLD` (default 60%) the response sets `low_confidence: true`. A blank white image, for example, scores about 15%. The model has no "not a CAPTCHA" class, so this flag is the signal that an input is outside what it was trained on.

## Built for production, not just a notebook

The service has been through three internal review passes ([AUDIT.md](docs/AUDIT.md)); each issue has a fix and an automated test ([HARDENING.md](docs/HARDENING.md)).

| Concern | What Unscramble does |
|---|---|
| Huge uploads | ASGI middleware counts body bytes as they stream in and replies `413` at the limit, before the multipart parser buffers anything, including chunked uploads with no `Content-Length` |
| Decompression bombs | Pixel count is read from the image header and capped at 4 MP **before decoding**: a 140 KB PNG declaring 12000×12000 is rejected |
| Abuse | Token-bucket rate limit runs **before the body is read** and returns `Retry-After`. Behind proxies, `FORWARDED_PROXY_HOPS` picks the real client from `X-Forwarded-For` and ignores forgeable entries. LRU-bounded memory |
| Odd inputs | Transparent PNGs are flattened onto white; EXIF rotation is respected; a stretched aspect ratio produces a warning instead of a silent bad read |
| CPU contention | A semaphore caps concurrent forward passes; `TORCH_NUM_THREADS` is tunable |
| Failures | Internal errors return `Internal error (request <id>)` while the traceback goes to the log; missing or Git-LFS-pointer weights stop startup with a clear message |
| Browser access | Explicit CORS origins, no credentials |
| Supply chain | Pinned dependencies; `pip-audit` and `npm audit` clean; CPU-only torch wheels; containers run as non-root |

The web app is honest about the backend too: its status panel polls `/health` live, its progress indicator reflects the real request, and each uploaded file gets its own result card, including per-file errors.

## Quick start

Weights and sample images are stored with [Git LFS](https://git-lfs.com/); install it before cloning (or run `git lfs pull` afterwards).

**Docker (recommended)**

```bash
git clone https://github.com/gautamhardik/Unscramble.git
cd Unscramble
docker compose up --build
```

| | |
|---|---|
| Web app | http://localhost:3000 |
| API | http://localhost:8000 |
| Swagger UI | http://localhost:8000/docs |

Sample images to try are in [`test_images/`](test_images).

**Without Docker**

```bash
# backend (Python 3.12)
cd backend
pip install -r requirements.txt --extra-index-url https://download.pytorch.org/whl/cpu
uvicorn app.main:app --port 8000

# frontend (Node >= 20.9), in a second terminal
cd frontend
npm ci
npm run dev
```

All settings (limits, thresholds, CORS, proxy hops) are environment variables; see [`backend/.env.example`](backend/.env.example) and [DEPLOYMENT.md](docs/DEPLOYMENT.md). The single-image Hugging Face build is the root [`Dockerfile`](Dockerfile).

## Tests and CI

```bash
cd backend
pip install -r requirements.txt -r requirements-dev.txt --extra-index-url https://download.pytorch.org/whl/cpu
ruff check app tests
pytest -q          # 27 tests against the real model
```

The suite covers predictions on real CAPTCHAs, malformed and hostile uploads (bombs, missing types, chunked oversize bodies), transparency and EXIF handling, batch partial failure, rate limiting (deterministic, including the pre-body `429`), proxy-header parsing, CORS and error-message hygiene.

[GitHub Actions](.github/workflows/ci.yml) runs those checks plus the frontend's `npm ci`, ESLint, TypeScript check and production build on every push and pull request.

## Dataset

[Download (Google Drive)](https://drive.google.com/drive/folders/1lRUA-1uCCXfks8kpypFV-4f0UepWoLkU?usp=sharing) · 20,000 labelled grayscale 200×100 images · 2,761 unlabelled test images.

- Labels are 6 characters from 31 symbols: digits `2`–`9` and `A`–`Z` without `I`, `L`, `O`.
- Two labels were corrupted by spreadsheet auto-formatting (`5.40E+12`, `04-Mar-54`) and were removed, leaving **19,998**. One label string (`S9WJPK`) appears on two different images; both were kept.
- Split: 17,998 train / 2,000 validation.

The training and inference notebooks are in [`notebooks/`](notebooks). They read from Kaggle paths (`/kaggle/input/...`), so adjust the two paths to run them elsewhere. The training notebook's cells were not executed strictly top to bottom, so a fresh run may differ slightly from the saved outputs.

## Limitations

- **Fixed length:** exactly 6 characters, by design.
- **One CAPTCHA style:** trained on a single generator; other fonts or distortion styles are untested.
- **No rejection class:** non-CAPTCHA images still get 6 characters back. They are usually flagged `low_confidence`, but that is a heuristic.
- **Error analysis:** the 6 validation errors are not broken down by character pair in the saved notebook.
- **Single process state:** rate-limit buckets and counters live in memory per process; a multi-replica deployment would need a shared store such as Redis.

## Responsible use

Unscramble is a computer-vision and ML-engineering project. Use it on CAPTCHA datasets and systems you own or are authorised to test, and not to get around protections on services you don't control.

## Repository layout

```text
Unscramble/
├── backend/
│   ├── app/
│   │   ├── main.py              # app, body-size + rate-limit middleware, static UI mount
│   │   ├── api/v1/routes.py     # /predict, /predict/batch, /health, /model-info
│   │   ├── core/config.py       # all settings (env-driven)
│   │   ├── models/resnet18.py   # ResNetCaptcha
│   │   ├── services/            # preprocessing, inference, decoding
│   │   └── utils/rate_limiter.py
│   ├── tests/                   # pytest suite
│   └── weights/                 # final_resnet18_captcha.pth (Git LFS)
├── frontend/                    # Next.js static web app (three.js hero, Framer Motion)
├── assets/                      # logo, wordmark, screenshots, demo video
├── notebooks/                   # training + test-set prediction
├── docs/                        # architecture, API, hardening, audit, deployment
├── test_images/                 # sample CAPTCHAs
├── Dockerfile                   # single image (API + UI) for Hugging Face Spaces
├── Dockerfile.backend / Dockerfile.frontend / docker-compose.yml
└── .github/workflows/ci.yml
```

## Documentation

| | |
|---|---|
| [Architecture](docs/ARCHITECTURE.md) | Components, request lifecycle, design trade-offs |
| [API](docs/API.md) | Endpoints, schemas, error codes, rate limits |
| [Hardening](docs/HARDENING.md) | Every defensive measure and why it is built the way it is |
| [Audit](docs/AUDIT.md) | Three internal review passes and their fixes |
| [Deployment](docs/DEPLOYMENT.md) | Environment variables, Docker, local setup, Hugging Face |

## Tech stack

**Model:** PyTorch, torchvision ResNet-18 · **API:** FastAPI, Uvicorn, Pydantic, OpenCV, Pillow · **Web:** Next.js, React, TypeScript, Tailwind CSS, three.js, React Three Fiber, Framer Motion · **Ops:** Docker, nginx, GitHub Actions, Hugging Face Spaces

## Author

**Hardik Gautam**: [GitHub](https://github.com/gautamhardik) · [LinkedIn](https://www.linkedin.com/in/hardik-gautam-53646132a)
