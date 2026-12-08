# DevCrew AI

**DevCrew AI** is an industry-grade, multi-agent software development and code review platform built with a modular monorepo architecture spanning React + Vite, Node.js + Express + MongoDB + Redis, and Python + FastAPI + LangGraph.

> **Current Stage:** Phase 1 — Foundation (Monorepo, Service Skeletons, Health Telemetry, Docker Compose, and Documentation).

---

## Architecture Summary

```text
Browser (React / Vite)
   │  HTTPS / REST (/api/v1) + Socket.IO
   ▼
Node.js Express API (apps/api)
   ├── MongoDB (Persistence)
   ├── Redis (BullMQ Queues & Pub/Sub)
   └── Authenticated Internal Client (X-Internal-Service-Token)
          ▼
Python FastAPI AI Engine (services/ai-engine)
   └── LangGraph Multi-Agent Orchestration (Phases 5–7)
```

- **Strict Service Boundaries:** Node.js owns product APIs, authentication, RBAC, projects, review job queues, and Socket.IO updates. Python owns AI orchestration and agent execution.
- **No Direct Browser-to-AI Access:** Internal FastAPI `/internal/*` routes are never exposed directly to the browser and require `X-Internal-Service-Token`.

---

## Prerequisites

- **Node.js** >= 20.x (`v22.x` recommended)
- **pnpm** >= 9.x (`corepack enable && corepack prepare pnpm@9.15.9 --activate`)
- **Python** >= 3.11 (`3.12` recommended; managed locally via `uv`)
- **Docker** & **Docker Compose** (for MongoDB, Redis, and containerized full-stack runs)

---

## Environment Setup

1. Copy the root environment template:

   ```bash
   cp .env.example .env
   ```

2. Update `.env` with strong local secrets (at minimum `INTERNAL_SERVICE_SECRET`, `MONGO_INITDB_ROOT_PASSWORD`, and `REDIS_PASSWORD`). Never commit `.env`.

---

## Running Services Locally

### 1. Start Infrastructure (MongoDB & Redis via Docker Compose)

```bash
docker compose up -d mongodb redis
```

### 2. Install JavaScript Workspace Dependencies

```bash
pnpm install
```

### 3. Set Up & Run Python FastAPI AI Engine (`services/ai-engine`)

```bash
cd services/ai-engine
uv venv --python 3.12 .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate
uv pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

### 4. Run Node.js Express API (`apps/api`)

```bash
pnpm dev:api
```

### 5. Run React + Vite Frontend (`apps/web`)

```bash
pnpm dev:web
```

---

## Running Full Stack via Docker Compose

```bash
docker compose up --build -d
```

- **Web UI:** `http://localhost:5173`
- **Express API:** `http://localhost:5000/api/v1/health`
- **FastAPI AI Engine:** Internal-only (`http://ai-engine:8000/internal/health` inside Docker network)

---

## Health Endpoints

| Service | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| Express API | `GET /api/v1/health` | Public | API process liveness |
| Express API | `GET /api/v1/health/ready` | Public | Readiness check (`200` if MongoDB, Redis, and AI Engine are healthy; `503` otherwise) |
| Express API | `GET /api/v1/health/services` | Public | Structured dependency telemetry for the web dashboard |
| FastAPI AI Engine | `GET /internal/health` | `X-Internal-Service-Token` | Internal AI engine health & configuration status |

---

## Verification & Tests

```bash
# JavaScript tests (Express API + React Web)
pnpm test

# Production frontend build
pnpm build

# Python AI Engine tests
cd services/ai-engine
pytest
```

---

## Development Roadmap

1. **Phase 1 – Foundation** *(Completed)*: Monorepo, React/Vite, Express, FastAPI, MongoDB/Redis Compose, health endpoints, docs.
2. **Phase 2 – Authentication**: JWT access/refresh tokens, Argon2/bcrypt password hashing, RBAC, auth tests.
3. **Phase 3 – Project Management**: Organization, membership, project, and repository CRUD with pagination and indexes.
4. **Phase 4 – GitHub Integration**: GitHub App installation tokens, branch/commit metadata, webhook signature verification.
5. **Phase 5 – AI Engine**: OpenAI integration, LangGraph typed state, Supervisor agent, Pydantic structured outputs.
6. **Phase 6 – Specialized Agents**: Bug, Security, Performance, Code Quality, and Reviewer/Aggregator agents.
7. **Phase 7 – Orchestration**: Parallel execution, checkpointing, retries, timeouts, cancellation.
8. **Phase 8 – Real-Time System**: BullMQ workers, Redis pub/sub, Socket.IO live monitoring.
9. **Phase 9 – Review Dashboard**: Code viewer, line-level findings, filters, PDF/JSON reports.
10. **Phase 10 – Production Readiness**: Hardening, isolated sandbox execution, CI/CD, observability.
