import time
import uuid

import torch
from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from loguru import logger

from ...core.config import settings
from ...schemas.predict import (
    BatchItemResult,
    BatchPredictionResult,
    ModelInfo,
    PredictionResult,
)
from ...services.decoding import VOCAB
from ...services.inference import inference_service
from ...services.preprocessing import Preprocessed, preprocess_image

START_TIME = time.time()
# Per-process counter, only touched from the event loop thread.
_served_total = 0

router = APIRouter()


def _count(n: int) -> None:
    global _served_total
    _served_total += n


def _check_type(file: UploadFile) -> None:
    # The declared type is only a hint (the real check is decoding the bytes), but
    # an explicit non-image type is rejected early. A missing type is allowed.
    if file.content_type and not file.content_type.startswith("image/"):
        raise ValueError(f"File '{file.filename}' is not an image")


async def _read_limited(file: UploadFile) -> bytes:
    # The request body size is already capped by BodySizeLimitMiddleware; this is the
    # per-file limit inside a multipart request.
    data = await file.read(settings.MAX_FILE_SIZE_BYTES + 1)
    if len(data) > settings.MAX_FILE_SIZE_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File {file.filename or ''} exceeds the "
            f"{settings.MAX_FILE_SIZE_BYTES // (1024 * 1024)}MB limit",
        )
    return data


def _require_ready() -> None:
    if not inference_service.ready:
        raise HTTPException(status_code=503, detail="Model is not ready")


@router.get("/health", summary="Check API health")
async def health_check():
    cuda_available = torch.cuda.is_available()
    if not inference_service.ready:
        raise HTTPException(status_code=503, detail="Model is not ready")
    return {
        "status": "ok",
        "version": settings.VERSION,
        "model_version": settings.MODEL_VERSION,
        "device": str(inference_service.device),
        "cuda_available": cuda_available,
        "model_ready": True,
        "uptime": f"{time.time() - START_TIME:.2f}s",
        "requests_served": _served_total,
    }


@router.get("/model-info", response_model=ModelInfo, summary="Get model metadata")
async def get_model_info():
    return ModelInfo(
        version=settings.MODEL_VERSION,
        parameters=inference_service.num_parameters,
        architecture="ResNet-18 (grayscale input, 6 per-position classifiers)",
        input_shape=[1, 1, settings.IMAGE_HEIGHT, settings.IMAGE_WIDTH],
        output_shape=[1, settings.SEQ_LEN, settings.NUM_CHARS],
        vocabulary="".join(VOCAB),
    )


@router.post(
    "/predict",
    response_model=PredictionResult,
    summary="Predict single CAPTCHA",
)
async def predict_single(file: UploadFile = File(...)):
    _require_ready()
    req_id = str(uuid.uuid4())
    start = time.perf_counter()
    logger.info(f"[{req_id}] Single prediction request: {file.filename}")
    try:
        _check_type(file)
        contents = await _read_limited(file)

        def _process() -> tuple[dict, Preprocessed]:
            pre = preprocess_image(contents)
            return inference_service.predict_single(pre.tensor), pre

        result, pre = await run_in_threadpool(_process)
    except HTTPException:
        raise
    except ValueError as e:
        logger.warning(f"[{req_id}] 400 | {e}")
        raise HTTPException(status_code=400, detail=str(e)) from e
    except Exception as e:
        logger.exception(f"[{req_id}] 500 | error processing image")
        raise HTTPException(status_code=500, detail=f"Internal error (request {req_id})") from e

    _count(1)
    latency = (time.perf_counter() - start) * 1000.0
    logger.info(
        f"[{req_id}] 200 | {latency:.1f}ms (inference {result['processing_ms']:.1f}ms) | "
        f"{result['prediction']} ({result['confidence']:.1f}%)"
    )
    return PredictionResult(request_id=req_id, warnings=pre.warnings, **result)


@router.post(
    "/predict/batch",
    response_model=BatchPredictionResult,
    summary="Predict a batch of CAPTCHAs (per-file results and errors)",
)
async def predict_batch(files: list[UploadFile] = File(...)):
    _require_ready()
    req_id = str(uuid.uuid4())
    start = time.perf_counter()
    if len(files) > settings.MAX_BATCH_SIZE:
        raise HTTPException(
            status_code=413, detail=f"Maximum batch size is {settings.MAX_BATCH_SIZE}"
        )
    logger.info(f"[{req_id}] Batch prediction request for {len(files)} files")

    raw: list[bytes | None] = []
    errors: list[str | None] = []
    for f in files:
        try:
            _check_type(f)
            raw.append(await _read_limited(f))
            errors.append(None)
        except (ValueError, HTTPException) as e:
            raw.append(None)
            errors.append(e.detail if isinstance(e, HTTPException) else str(e))

    def _process():
        pres: list[Preprocessed | None] = []
        for i, data in enumerate(raw):
            if data is None:
                pres.append(None)
                continue
            try:
                pres.append(preprocess_image(data))
            except ValueError as e:
                pres.append(None)
                errors[i] = str(e)
        valid = [p for p in pres if p is not None]
        if not valid:
            return pres, [], 0.0
        results, total = inference_service.predict_batch(
            torch.cat([p.tensor for p in valid], dim=0)
        )
        return pres, results, total

    try:
        pres, results, total_ms = await run_in_threadpool(_process)
    except Exception as e:
        logger.exception(f"[{req_id}] 500 | error processing batch")
        raise HTTPException(status_code=500, detail=f"Internal error (request {req_id})") from e

    items: list[BatchItemResult] = []
    it = iter(results)
    for f, pre, err in zip(files, pres, errors, strict=True):
        if pre is None:
            items.append(BatchItemResult(filename=f.filename, error=err))
        else:
            res = next(it)
            items.append(BatchItemResult(
                filename=f.filename,
                result=PredictionResult(request_id=req_id, warnings=pre.warnings, **res),
            ))

    _count(len(results))
    latency = (time.perf_counter() - start) * 1000.0
    logger.info(
        f"[{req_id}] 200 | {latency:.1f}ms (batch inference {total_ms:.1f}ms) | "
        f"{len(results)} ok, {len(items) - len(results)} failed"
    )
    return BatchPredictionResult(request_id=req_id, items=items, total_processing_ms=total_ms)
