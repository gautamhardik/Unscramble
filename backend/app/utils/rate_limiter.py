import threading
import time
from collections import OrderedDict

from starlette.types import ASGIApp, Receive, Scope, Send

from ..core.config import settings


class TokenBucketLimiter:
    """Per-key token bucket with a bounded, least-recently-used key table."""

    def __init__(self, rate: float, capacity: float, max_keys: int = 10_000):
        self.rate = rate
        self.capacity = capacity
        self.max_keys = max_keys
        # key -> (tokens, last_seen); ordered oldest-first for LRU eviction.
        self._buckets: OrderedDict[str, tuple[float, float]] = OrderedDict()
        self._lock = threading.Lock()

    def is_allowed(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            tokens, last = self._buckets.pop(key, (self.capacity, now))
            tokens = min(self.capacity, tokens + (now - last) * self.rate)
            allowed = tokens >= 1.0
            if allowed:
                tokens -= 1.0
            self._buckets[key] = (tokens, now)
            while len(self._buckets) > self.max_keys:
                # Evicting the least recently seen key at worst gives it a fresh bucket.
                self._buckets.popitem(last=False)
            return allowed

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


limiter = TokenBucketLimiter(rate=settings.RATE_LIMIT_PER_SEC, capacity=settings.RATE_LIMIT_BURST)


def client_key(scope: Scope) -> str:
    """Client identity for rate limiting.

    With FORWARDED_PROXY_HOPS = N > 0, the app sits behind N proxies you control,
    each appending the address it saw to X-Forwarded-For. The N-th entry from the
    right is then the real client; anything further left is client-supplied and
    can be forged, so it is ignored.
    """
    hops = settings.FORWARDED_PROXY_HOPS
    if hops > 0:
        for name, value in scope.get("headers", []):
            if name == b"x-forwarded-for":
                entries = [e.strip() for e in value.decode("latin-1").split(",") if e.strip()]
                if entries:
                    return entries[-hops] if len(entries) >= hops else entries[0]
    client = scope.get("client")
    return client[0] if client else "unknown"


class RateLimitMiddleware:
    """Apply the token bucket to prediction endpoints before the request body is read.

    Running as ASGI middleware (rather than a FastAPI dependency) matters: FastAPI
    parses form bodies before it runs dependencies, so a throttled client would
    otherwise still upload and have its whole body parsed before getting a 429.
    """

    def __init__(self, app: ASGIApp, path_prefix: str) -> None:
        self.app = app
        self.path_prefix = path_prefix

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            scope["type"] == "http"
            and scope["method"] == "POST"
            and scope["path"].startswith(self.path_prefix)
            and not limiter.is_allowed(client_key(scope))
        ):
            body = b'{"detail":"Rate limit exceeded. Please try again later."}'
            rate = settings.RATE_LIMIT_PER_SEC
            retry_after = max(1, round(1 / rate)) if rate > 0 else 60
            await send({
                "type": "http.response.start",
                "status": 429,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(body)).encode()),
                    (b"retry-after", str(retry_after).encode()),
                ],
            })
            await send({"type": "http.response.body", "body": body})
            return
        await self.app(scope, receive, send)
