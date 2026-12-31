# Production image: one container serves the web app and the API from one origin.
# For local development use compose.yaml, which has its own Dockerfiles.
# Never declare an ARG or ENV for GEMINI_API_KEY: Render passes every environment variable
# to the build, and a declared one would be stored in the image.

FROM node:24-alpine AS web
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend ./
RUN npm run build

FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 FRONTEND_DIR=/srv/web PORT=10000
WORKDIR /srv
COPY backend/requirements.txt .
RUN pip install --no-cache-dir --disable-pip-version-check --require-hashes -r requirements.txt
COPY backend/app ./app
COPY --from=web /src/dist ./web
USER nobody
EXPOSE 10000
# No HEALTHCHECK: Render calls /api/health itself, and starting Python for each check nearly
# doubled the startup time at 0.1 CPU.
# exec makes Uvicorn receive SIGTERM. The limits are per process, so the single worker is
# explicit: otherwise WEB_CONCURRENCY could change it. A stopping server gives running
# analyses 25 s, inside Render's 30 s.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port \"$PORT\" --workers 1 --no-proxy-headers --no-access-log --no-server-header --timeout-graceful-shutdown 25"]
