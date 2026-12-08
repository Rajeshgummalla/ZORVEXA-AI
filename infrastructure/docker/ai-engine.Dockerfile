FROM python:3.12-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /workspace/services/ai-engine

COPY services/ai-engine/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY services/ai-engine/app ./app

RUN addgroup --system devcrew && adduser --system --ingroup devcrew devcrew \
    && chown -R devcrew:devcrew /workspace
USER devcrew

EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
