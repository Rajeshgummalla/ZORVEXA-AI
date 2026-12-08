# DevCrew AI — API Specification

All public REST endpoints are versioned under `/api/v1`.

---

## Standard Response Envelopes

### Success Response
```json
{
  "success": true,
  "message": "OK",
  "data": {},
  "timestamp": "2026-12-07T08:00:00.000Z"
}
```

### Error Response
```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "Route GET /api/v1/unknown not found"
  },
  "timestamp": "2026-12-07T08:00:00.000Z"
}
```

---

## Phase 1 & 2 Endpoints (Implemented)

### Public Express API (`/api/v1`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Public | Process liveness check |
| `GET` | `/api/v1/health/ready` | Public | Strict readiness check (`200` when all dependencies healthy, `503` otherwise) |
| `GET` | `/api/v1/health/services` | Public | Aggregated dependency telemetry for dashboard UI |
| `POST` | `/api/v1/auth/register` | Public | Register a new developer account |
| `POST` | `/api/v1/auth/login` | Public | Authenticate and issue JWT access + rotating refresh token |
| `POST` | `/api/v1/auth/refresh` | Cookie / Body | Rotate refresh token and issue a fresh access token |
| `POST` | `/api/v1/auth/logout` | Optional | Revoke refresh session and clear cookie |
| `POST` | `/api/v1/auth/forgot-password` | Public | Issue short-lived password reset token hash |
| `POST` | `/api/v1/auth/reset-password` | Public | Reset password and revoke all active sessions |
| `GET` | `/api/v1/auth/me` | Bearer JWT | Fetch authenticated user's profile |
| `PATCH` | `/api/v1/auth/me` | Bearer JWT | Update authenticated user's profile |
| `GET` | `/api/v1/users` | Admin RBAC | List paginated user accounts |
| `GET` | `/api/v1/users/:id` | Admin RBAC | Fetch specific user account |
| `PATCH` | `/api/v1/users/:id/role` | Admin RBAC | Update user role or active status |

### Internal FastAPI AI Engine (`/internal`)

*Never exposed directly to browsers; requires `X-Internal-Service-Token`.*

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/internal/health` | AI engine health, Python version, and provider configuration state |

---

## Planned Endpoints (Phases 3–9)

- **Projects (Phase 3):** `POST /projects`, `GET /projects`, `GET /projects/:id`, `PATCH /projects/:id`, `DELETE /projects/:id`
- **Repositories (Phase 3–4):** `POST /repositories/connect`, `GET /repositories`, `GET /repositories/:id`, `DELETE /repositories/:id`
- **Reviews (Phase 5–9):** `POST /reviews`, `GET /reviews`, `GET /reviews/:id`, `POST /reviews/:id/cancel`, `GET /reviews/:id/findings`, `GET /reviews/:id/report`
- **Agents (Phase 7–8):** `GET /agents`, `GET /reviews/:id/agents`, `GET /reviews/:id/messages`
- **Internal AI Engine (Phase 5–7):** `POST /internal/reviews/execute`, `GET /internal/reviews/{id}/status`, `POST /internal/reviews/{id}/cancel`
