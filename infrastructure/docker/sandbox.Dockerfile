FROM python:3.12-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /sandbox

COPY services/sandbox-runner/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY services/sandbox-runner/app ./app

# Install node binary only if lightweight static syntax check needed? Keep image minimal: Python 3.12 + pytest only, non-root UID 10001
RUN groupadd --system --gid 10001 sandbox && useradd --system --uid 10001 --gid 10001 sandbox \
    && chown -R root:root /sandbox && chmod -R 0755 /sandbox

USER 10001:10001

EXPOSE 8090
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8090}"]
