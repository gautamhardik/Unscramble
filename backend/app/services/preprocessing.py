import io
from dataclasses import dataclass, field

import cv2
import numpy as np
import torch
from PIL import Image, ImageOps

from ..core.config import settings

# The pixel cap is enforced by _inspect() from the header, before any decoding, and is
# stricter than Pillow's built-in bomb check. Disabling Pillow's check avoids a second,
# looser limit that only warns.
Image.MAX_IMAGE_PIXELS = None

# Training images were all 200x100 (W x H); warn when an upload's shape is far off.
_EXPECTED_ASPECT = settings.IMAGE_WIDTH / settings.IMAGE_HEIGHT
_ASPECT_TOLERANCE = 0.25


@dataclass
class Preprocessed:
    tensor: torch.Tensor  # [1, 1, H, W]
    warnings: list[str] = field(default_factory=list)


def _inspect(image_bytes: bytes) -> tuple[int, int, bool]:
    """Read the header only: returns (width, height, has_alpha). Raises ValueError."""
    try:
        # verify() must run directly after open(), so it gets its own handle.
        with Image.open(io.BytesIO(image_bytes)) as img:
            img.verify()
        with Image.open(io.BytesIO(image_bytes)) as img:
            width, height = img.size
            has_alpha = img.mode in ("RGBA", "LA", "PA") or (
                img.mode == "P" and "transparency" in img.info
            )
            # EXIF orientations 5-8 rotate by 90 degrees; decoders apply them, so the
            # displayed size has width and height swapped.
            if img.getexif().get(0x0112) in (5, 6, 7, 8):
                width, height = height, width
    except Exception as e:
        raise ValueError("Invalid or corrupted image file structure.") from e
    if width * height > settings.MAX_IMAGE_PIXELS:
        raise ValueError(
            f"Image has {width}x{height} pixels; the limit is {settings.MAX_IMAGE_PIXELS} pixels."
        )
    return width, height, has_alpha


def _decode_with_alpha(image_bytes: bytes) -> np.ndarray:
    # Flatten transparency onto white (CAPTCHA background), then convert to grayscale
    # with the same ITU-R 601 weights OpenCV uses.
    with Image.open(io.BytesIO(image_bytes)) as img:
        rgba = ImageOps.exif_transpose(img).convert("RGBA")
        bg = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
        return np.asarray(Image.alpha_composite(bg, rgba).convert("L"))


def preprocess_image(image_bytes: bytes) -> Preprocessed:
    """Convert uploaded bytes to a grayscale float32 tensor [1,1,H,W] in [0, 1]."""
    width, height, has_alpha = _inspect(image_bytes)

    if has_alpha:
        img = _decode_with_alpha(image_bytes)
    else:
        img = cv2.imdecode(np.frombuffer(image_bytes, dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
        if img is None:
            raise ValueError("Invalid image format or unable to decode image.")

    warnings: list[str] = []
    aspect = width / height
    if abs(aspect - _EXPECTED_ASPECT) / _EXPECTED_ASPECT > _ASPECT_TOLERANCE:
        warnings.append(
            f"Image aspect ratio {width}x{height} differs from the {settings.IMAGE_WIDTH}x"
            f"{settings.IMAGE_HEIGHT} training images; it was stretched, so accuracy may drop."
        )

    if img.shape != (settings.IMAGE_HEIGHT, settings.IMAGE_WIDTH):
        img = cv2.resize(img, (settings.IMAGE_WIDTH, settings.IMAGE_HEIGHT))

    arr = img.astype(np.float32) / 255.0
    tensor = torch.from_numpy(arr).unsqueeze(0).unsqueeze(0)
    return Preprocessed(tensor=tensor, warnings=warnings)
