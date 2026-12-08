from pydantic import BaseModel


class PredictionResult(BaseModel):
    request_id: str
    prediction: str
    confidence: float
    char_confs: list[float]
    processing_ms: float
    # True when mean confidence is below LOW_CONFIDENCE_THRESHOLD. The model has no
    # "not a CAPTCHA" class, so a low score is the only signal of an unusable input.
    low_confidence: bool = False
    warnings: list[str] = []


class BatchItemResult(BaseModel):
    filename: str | None = None
    # Exactly one of result / error is set.
    result: PredictionResult | None = None
    error: str | None = None


class BatchPredictionResult(BaseModel):
    request_id: str
    items: list[BatchItemResult]
    total_processing_ms: float


class ModelInfo(BaseModel):
    version: str
    parameters: int
    architecture: str
    input_shape: list[int]
    output_shape: list[int]
    vocabulary: str
