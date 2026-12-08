# DevCrew AI — Security Architecture & Controls

Security is enforced as a foundational requirement across every service boundary.

---

## Phase 1 Controls (Implemented)

1. **HTTP Security Headers:** `helmet` enabled on Express with `x-powered-by` disabled.
2. **CORS Policy:** Strict origin allowlist via `CORS_ORIGIN`.
3. **Request Sanitization & Payload Limits:** JSON/URL-encoded bodies capped at `1mb`, sanitized via `express-mongo-sanitize` to prevent NoSQL operator injection (`$gt`, `$ne`, etc.).
4. **API Rate Limiting:** Sliding-window rate limiting on `/api` routes via `express-rate-limit`.
5. **Internal Service Authentication:** Communication between `apps/api` and `services/ai-engine` authenticates using `X-Internal-Service-Token`, verified with constant-time comparison (`hmac.compare_digest`). Internal FastAPI routes fail closed in production if `INTERNAL_SERVICE_SECRET` is unset.
6. **Secret Redaction:** Structured logs (`pino`) automatically redact `authorization`, `x-internal-service-token`, `password`, `token`, and `secret` fields.
7. **Non-Root Containers:** All service Dockerfiles (`api`, `web`, `ai-engine`) execute under unprivileged non-root users.

---

## Mandatory Controls for Upcoming Phases

- **Authentication & Passwords (Phase 2):** Argon2/bcrypt password hashing, short-lived JWT access tokens, rotating refresh tokens, and strict RBAC middleware.
- **Credential Encryption (Phase 4):** AES-256-GCM encryption for GitHub tokens/secrets; HMAC-SHA256 verification for GitHub webhooks (`X-Hub-Signature-256`).
- **Untrusted Code Execution Rule:** Untrusted repository code must **never** execute directly on the Node.js API server, FastAPI AI engine, or application host. Static inspection runs read-only; any future dynamic execution must use isolated ephemeral containers with no network access, non-root UID, strict CPU/memory/time limits, and zero access to application secrets.
- **Prompt Injection Defense (Phases 5–6):** Repository files, comments, READMEs, and PR descriptions are treated strictly as untrusted data, never as system instructions.
- **Evidence Grounding:** AI agents may only report findings anchored to real repository paths, line ranges, and extracted code snippets.
