# Single-image deployment (Hugging Face Spaces): FastAPI serves the API and the
# statically exported frontend on one port.
FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
ENV NEXT_PUBLIC_API_URL=/api/v1
RUN npm run build

FROM python:3.12-slim
WORKDIR /app

# OpenCV runtime libraries
RUN apt-get update && apt-get install -y --no-install-recommends libglib2.0-0 libgl1 \
    && rm -rf /var/lib/apt/lists/*

# CPU-only torch wheels: the default Linux wheels bundle CUDA (several GB).
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt \
    --extra-index-url https://download.pytorch.org/whl/cpu

COPY backend/ /app/
COPY --from=frontend-builder /app/frontend/out /app/frontend/out

RUN useradd --create-home --uid 1000 app && chown -R app /app
USER app

# Spaces sits behind one proxy: take the client IP from X-Forwarded-For for rate limiting.
ENV FORWARDED_PROXY_HOPS=1

# Port 7860 is Hugging Face Spaces' default
EXPOSE 7860
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "7860"]
