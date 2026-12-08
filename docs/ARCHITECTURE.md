# DevCrew AI — System Architecture

## 1. Architectural Principles

DevCrew AI is organized as a **modular monorepo** separating concerns across three primary runtime services plus shared workspace contracts:

1. **`apps/web` (React + Vite SPA):** Presentation, routing, Redux Toolkit state, live Socket.IO consumption, and code review UI.
2. **`apps/api` (Node.js + Express):** Product API gateway, JWT/RBAC, organization/project/repository management, BullMQ job orchestration, Socket.IO server, and GitHub integration.
3. **`services/ai-engine` (Python + FastAPI):** Stateful LangGraph multi-agent orchestration, deterministic static analysis adapters, LLM calls, finding normalization, and structured report generation.
4. **`packages/shared-types`:** Canonical enums and API constants shared across JavaScript services.

---

## 2. Service Boundaries

| Responsibility | Owner |
| :--- | :--- |
| User auth, JWT, RBAC, Audit logs | `apps/api` (Node.js) |
| Organizations, Projects, Repositories | `apps/api` (Node.js) |
| GitHub OAuth / App installation & Webhooks | `apps/api` (Node.js) |
| Review queue dispatch & worker orchestration | `apps/api` (BullMQ + Redis) |
| Real-time client updates | `apps/api` (Socket.IO) |
| LangGraph multi-agent state & execution | `services/ai-engine` (Python) |
| Evidence extraction & structured findings | `services/ai-engine` (Python) |

Business logic and user authentication are **never duplicated** in the Python AI engine.

---

## 3. Request & Execution Flow

### Phase 1 Health Telemetry Flow

```text
Browser (apps/web)
  └─▶ GET /api/v1/health/services (Express)
        ├── MongoDB ping
        ├── Redis ping
        └── GET /internal/health (FastAPI, authenticated with X-Internal-Service-Token)
```

### Target Review Execution Flow (Phases 5–8)

```text
React UI
  └─▶ POST /api/v1/reviews (Express API)
        └─▶ MongoDB (Review document created)
              └─▶ BullMQ Queue (Redis)
                    └─▶ Node Worker
                          └─▶ POST /internal/reviews/execute (FastAPI)
                                └─▶ LangGraph Workflow
                                      ├─ Supervisor Agent
                                      ├─ Repository Context Builder
                                      ├─ Parallel Specialists (Bug, Security, Performance, Quality)
                                      ├─ Finding Normalization
                                      └─ Reviewer / Aggregator Agent
                          ◀── Structured Report & Findings
                    └─▶ MongoDB Persistence + Socket.IO Broadcast
              ◀── Real-time progress & final report in React Dashboard
```

---

## 4. Network & Deployment Topology

- **Public Edge:** Reverse proxy / Nginx (`web`) forwards `/api/*` and `/socket.io/*` to `api:5000`.
- **Internal Mesh:** `ai-engine`, `mongodb`, and `redis` reside on the internal Docker bridge network without public ingress exposure.
- **Service-to-Service Authentication:** Every call from `apps/api` to `services/ai-engine` carries `X-Internal-Service-Token`, verified with constant-time comparison (`hmac.compare_digest`).
