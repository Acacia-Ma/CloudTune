FROM node:24-alpine AS frontend-build

WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
COPY backend/templates/studio.css backend/templates/palettes.css /src/backend/templates/
ARG CLOUDTUNE_RELEASE
RUN npm run build

FROM python:3.13-slim-bookworm AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    COOKIE_FILE=/app/cookie.txt \
    DOWNLOADS_DIR=/app/downloads \
    FRONTEND_DIST=/app/frontend/dist

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates ffmpeg gosu \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./requirements.txt
RUN pip install --no-cache-dir --disable-pip-version-check -r requirements.txt

COPY backend/ ./backend/
COPY --from=frontend-build /src/frontend/dist/ ./frontend/dist/
COPY entrypoint.sh /usr/local/bin/entrypoint.sh

RUN mkdir -p /app/downloads \
    && groupadd --gid 10001 app \
    && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin app \
    && chown 10001:10001 /app/downloads \
    && chmod -R a-w /app/backend /app/frontend \
    && chmod 0755 /usr/local/bin/entrypoint.sh

EXPOSE 5000

HEALTHCHECK --interval=60s --timeout=10s --start-period=20s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:5000/live', timeout=5)"]

# The entrypoint fixes bind mounts, then drops Gunicorn to the app user.
USER root

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
