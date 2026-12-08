# DevCrew AI — Database Architecture

DevCrew AI uses **MongoDB** with **Mongoose** (`apps/api`) as the primary transactional/document store, paired with **Redis** for BullMQ queues, caching, and pub/sub events.

> **Phase 1 Status:** Database connectivity and health checks (`apps/api/src/config/database.js`) plus container initialization (`infrastructure/scripts/mongo-init.js`) are active. Collection schemas will be implemented incrementally starting in Phase 2 (`users`, `organizations`, `memberships`) and Phase 3 (`projects`, `repositories`, etc.).

---

## Planned Collections (11 Core Collections)

| # | Collection | Phase | Key Purpose & References |
| :--- | :--- | :--- | :--- |
| 1 | `users` | Phase 2 | User credentials (hashed), profile, global role, refresh token metadata |
| 2 | `organizations` | Phase 3 | Tenant workspace, plan settings, owner reference |
| 3 | `memberships` | Phase 3 | User-to-Organization mapping (`userId`, `organizationId`, `role`) |
| 4 | `projects` | Phase 3 | Engineering projects scoped to `organizationId` |
| 5 | `repositories` | Phase 3–4 | Connected GitHub repos linked to `projectId`, encrypted credential refs |
| 6 | `reviews` | Phase 5–8 | Code review requests (`repositoryId`, `branch`, `commitSha`, `reviewType`, `status`) |
| 7 | `agent_runs` | Phase 7–8 | Individual agent execution telemetry (`reviewId`, `agentName`, tokens, latency, status) |
| 8 | `agent_messages` | Phase 7–8 | Bounded orchestration transition logs and supervisor dispatches |
| 9 | `findings` | Phase 6–9 | Evidence-backed code issues (`reviewId`, `filePath`, `startLine`, `endLine`, `severity`, `confidence`) |
| 10 | `artifacts` | Phase 9 | Metadata pointers to object-stored PDF/JSON reports and repo snapshots |
| 11 | `audit_logs` | Phase 2–10 | Immutable security and administrative action trail |

---

## Storage & Indexing Guidelines

- **Oversized Documents:** Large repository snapshots and exported PDF/JSON reports are stored in object storage, with MongoDB `artifacts` holding metadata and storage keys.
- **Compound Indexes:** All tenant-scoped collections include compound indexes on `(organizationId, createdAt)` or `(reviewId, severity)` for paginated queries.
- **No Plaintext Secrets:** GitHub installation tokens and webhook secrets are encrypted at rest before persistence.
