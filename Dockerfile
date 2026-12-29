# ── Web client ───────────────────────────────────────────────────────────────
# The built client is the same on every platform: built once, natively and not under emulation.
FROM --platform=$BUILDPLATFORM node:22-alpine AS frontend
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
# The build reads the version from the parent directory.
COPY VERSION ../VERSION
COPY frontend/ ./
RUN npm run build

# ── Gateway ──────────────────────────────────────────────────────────────────
FROM python:3.12-alpine
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 STATIC_DIR=/app/static

# Dependencies only, in a layer of their own: the app runs from its source directory.
# The lockfile has exact versions and hashes; `make lock` writes it from pyproject.toml.
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir --require-hashes -r requirements.txt

COPY VERSION LICENSE THIRD_PARTY_NOTICES.md ./
COPY backend/app ./app
COPY --from=frontend /build/frontend/dist ./static

RUN adduser -D -H -u 10001 app
USER app

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:8000/api/v1/health || exit 1

# X-Forwarded-For and X-Forwarded-Proto are believed only from FORWARDED_ALLOW_IPS (see
# .env.example). No access log: its lines would contain what people search for.
CMD ["uvicorn", "--factory", "app.main:create_app", "--host", "0.0.0.0", "--port", "8000", \
     "--proxy-headers", "--no-server-header", "--no-access-log"]
