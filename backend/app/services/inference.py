import threading
import time
from pathlib import Path

import torch
import torch.nn.functional as F
from loguru import logger

from ..core.config import settings
from ..models.resnet18 import ResNetCaptcha
from .decoding import decode_predictions

_LFS_POINTER_PREFIX = b"version https://git-lfs"


class ModelLoadError(RuntimeError):
    pass


class InferenceService:
    def __init__(self) -> None:
        if settings.TORCH_NUM_THREADS > 0:
            torch.set_num_threads(settings.TORCH_NUM_THREADS)
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.model = ResNetCaptcha(settings.NUM_CHARS, seq_len=settings.SEQ_LEN)
        self.num_parameters = sum(p.numel() for p in self.model.parameters())
        self.warmed_up = False
        # Bounds how many forward passes run at once, so threadpool workers do not
        # oversubscribe the CPU.
        self._slots = threading.BoundedSemaphore(max(1, settings.MAX_CONCURRENT_INFERENCE))
        self.load_model()
        self.warmup()

    @property
    def ready(self) -> bool:
        return self.warmed_up

    def load_model(self) -> None:
        path = Path(settings.MODEL_PATH)
        if not path.is_file():
            raise ModelLoadError(f"Model weights not found at {path}")
        with path.open("rb") as fh:
            if fh.read(len(_LFS_POINTER_PREFIX)) == _LFS_POINTER_PREFIX:
                raise ModelLoadError(
                    f"{path} is a Git LFS pointer, not the weights. Run `git lfs pull`."
                )
        state = torch.load(path, map_location=self.device, weights_only=True)
        self.model.load_state_dict(state)
        self.model.to(self.device)
        self.model.eval()

    def warmup(self) -> None:
        logger.info(f"Warming up model on {self.device}...")
        try:
            dummy = torch.zeros(1, 1, settings.IMAGE_HEIGHT, settings.IMAGE_WIDTH)
            self._run(dummy)
            self.warmed_up = True
            logger.info("Model warmup complete.")
        except Exception:
            logger.exception("Model warmup failed; /health will report not ready.")

    def _run(self, tensor: torch.Tensor) -> tuple[list[dict], float]:
        with self._slots:
            t0 = time.perf_counter()
            with torch.inference_mode():
                logits = self.model(tensor.to(self.device))
                probs = F.softmax(logits, dim=2)
                max_probs, preds = probs.max(dim=2)
            max_probs, preds = max_probs.cpu(), preds.cpu()
            elapsed_ms = (time.perf_counter() - t0) * 1000.0

        n = tensor.size(0)
        results = []
        for i in range(n):
            confidence = float(max_probs[i].mean().item() * 100.0)
            results.append({
                "prediction": decode_predictions(preds[i].tolist()),
                "confidence": confidence,
                "char_confs": [float(p) * 100.0 for p in max_probs[i].tolist()],
                "processing_ms": elapsed_ms / n,
                "low_confidence": confidence < settings.LOW_CONFIDENCE_THRESHOLD,
            })
        return results, elapsed_ms

    def predict_single(self, tensor: torch.Tensor) -> dict:
        return self._run(tensor)[0][0]

    def predict_batch(self, tensor: torch.Tensor) -> tuple[list[dict], float]:
        return self._run(tensor)


inference_service = InferenceService()
