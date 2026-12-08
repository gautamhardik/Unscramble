import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .api.v1.routes import router
from .core.config import BACKEND_DIR, settings
from .utils.rate_limiter import RateLimitMiddleware

# Multipart framing (boundaries, part headers) per file.
_MULTIPART_OVERHEAD = 16 * 1024


class BodySizeLimitMiddleware:
    """Reject request bodies over a size limit.

    Checks Content-Length up front, and also counts bytes as they arrive, so chunked
    uploads or a wrong Content-Length cannot get past the limit. This runs before
    the multipart parser buffers the body, which is what actually bounds memory.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    @staticmethod
    def _limit(path: str) -> int:
        n = settings.MAX_BATCH_SIZE if path.endswith("/predict/batch") else 1
        return n * (settings.MAX_FILE_SIZE_BYTES + _MULTIPART_OVERHEAD)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] not in ("POST", "PUT", "PATCH"):
            await self.app(scope, receive, send)
            return

        limit = self._limit(scope["path"])
        headers = dict(scope["headers"])
        declared = headers.get(b"content-length")
        if declared is not None:
            try:
                too_big = int(declared) > limit
            except ValueError:
                await _send_json(send, 400, b'{"detail":"Invalid Content-Length header"}')
                return
            if too_big:
                await _send_413(send, limit)
                return

        received = 0
        rejected = False

        async def limited_receive() -> Message:
            nonlocal received, rejected
            if rejected:
                return {"type": "http.disconnect"}
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    # Answer 413 now and make the app see a disconnect; whatever
                    # the app sends afterwards is dropped.
                    rejected = True
                    await _send_413(send, limit)
                    return {"type": "http.disconnect"}
            return message

        async def guarded_send(message: Message) -> None:
            if not rejected:
                await send(message)

        try:
            await self.app(scope, limited_receive, guarded_send)
        except Exception:
            if not rejected:
                raise


class SecurityHeadersMiddleware:
    """Add baseline security headers to every HTTP response.

    No X-Frame-Options / frame-ancestors: Hugging Face Spaces shows the app inside
    an iframe on huggingface.co, so blocking framing would break the live demo.
    """

    HEADERS = [
        (b"x-content-type-options", b"nosniff"),
        (b"referrer-policy", b"strict-origin-when-cross-origin"),
    ]

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                existing = {k.lower() for k, _ in message.get("headers", [])}
                extra = [(k, v) for k, v in self.HEADERS if k not in existing]
                message = {**message, "headers": [*message.get("headers", []), *extra]}
            await send(message)

        await self.app(scope, receive, send_with_headers)


async def _send_json(send: Send, status: int, body: bytes) -> None:
    await send({
        "type": "http.response.start",
        "status": status,
        "headers": [(b"content-type", b"application/json"),
                    (b"content-length", str(len(body)).encode())],
    })
    await send({"type": "http.response.body", "body": body})


async def _send_413(send: Send, limit: int) -> None:
    mb = limit / (1024 * 1024)
    await _send_json(send, 413, f'{{"detail":"Request body exceeds {mb:.1f}MB limit"}}'.encode())


app = FastAPI(
    title=settings.PROJECT_NAME,
    description="REST API for 6-character CAPTCHA recognition with a ResNet-18 classifier",
    version=settings.VERSION,
    contact={"url": "https://github.com/gautamhardik/Unscramble"},
)

# Middleware order, outermost first:
#   security headers -> CORS -> rate limit -> body-size limit -> app.
# Both limits sit inside CORS so their 429/413 responses still carry CORS headers,
# and the rate limit runs before any of the body is read.
app.add_middleware(BodySizeLimitMiddleware)
app.add_middleware(RateLimitMiddleware, path_prefix=f"{settings.API_V1_STR}/predict")

# Wildcard origins and credentials must never be combined; the API uses no cookies,
# so credentials stay off.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)
# Outermost, so even 413/429 rejections and CORS preflights carry the headers.
app.add_middleware(SecurityHeadersMiddleware)

app.include_router(router, prefix=settings.API_V1_STR)

# Serve the static frontend build if present (single-image deployment).
_frontend_dirs = [BACKEND_DIR.parent / "frontend" / "out", BACKEND_DIR / "frontend" / "out"]
_frontend_out = next((str(p) for p in _frontend_dirs if os.path.isdir(p)), None)

if _frontend_out:
    app.mount("/", StaticFiles(directory=_frontend_out, html=True), name="frontend")
else:
    @app.get("/", summary="Root endpoint")
    async def root():
        return {
            "message": f"Welcome to {settings.PROJECT_NAME}",
            "docs_url": "/docs",
            "health_check": f"{settings.API_V1_STR}/health",
        }
