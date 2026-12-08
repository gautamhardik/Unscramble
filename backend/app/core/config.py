from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# backend/ directory; relative paths in settings are resolved against it so the
# app works no matter which directory uvicorn is started from.
BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    PROJECT_NAME: str = "Unscramble API"
    VERSION: str = "1.0.0"
    MODEL_VERSION: str = "1.0.0"
    API_V1_STR: str = "/api/v1"
    MODEL_PATH: str = "weights/final_resnet18_captcha.pth"
    NUM_CHARS: int = 31
    SEQ_LEN: int = 6
    MAX_FILE_SIZE_BYTES: int = 5 * 1024 * 1024  # 5MB per file
    MAX_BATCH_SIZE: int = 5
    # Decoded-pixel cap; protects against decompression bombs (small file, huge canvas).
    MAX_IMAGE_PIXELS: int = 4_000_000
    IMAGE_HEIGHT: int = 100
    IMAGE_WIDTH: int = 200
    # Mean confidence (%) below which a prediction is flagged as unreliable.
    LOW_CONFIDENCE_THRESHOLD: float = 60.0
    # Max inference jobs running at once (each job may use several torch threads).
    MAX_CONCURRENT_INFERENCE: int = 2
    # torch intra-op threads; 0 = leave torch default.
    TORCH_NUM_THREADS: int = 0
    # Browser origins allowed to call the API. Same-origin (the bundled UI) needs none.
    CORS_ORIGINS: list[str] = ["http://localhost:3000"]
    # Rate limiting (token bucket per client).
    RATE_LIMIT_PER_SEC: float = 2.0
    RATE_LIMIT_BURST: float = 5.0
    # Number of reverse proxies you control in front of the app (e.g. 1 for HF Spaces
    # or a single nginx). 0 ignores X-Forwarded-For, which a client could forge.
    FORWARDED_PROXY_HOPS: int = 0

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"), env_file_encoding="utf-8"
    )

    @field_validator("MODEL_PATH")
    @classmethod
    def _resolve_model_path(cls, v: str) -> str:
        p = Path(v)
        return str(p if p.is_absolute() else BACKEND_DIR / p)


settings = Settings()
