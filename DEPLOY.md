# ZORVEXA AI Deployment Guide

Both **Option A (Free Cloud VM with Full Docker Isolation — Recommended for Interviews)** and **Option B (Vercel + Render + MongoDB Atlas + Upstash Redis)** are pre-configured in this repository.

---

## Option A: Oracle Cloud Always Free / AWS EC2 VM (`docker-compose.prod.yml`)

This setup gives you **zero cold starts**, **single-origin HTTPS via Caddy**, and **full container/network isolation** (`devcrew_sandbox internal: true`, `read_only: true`, `cap_drop: ALL`, `pids_limit: 64`, `init: true`).

### 1. Provision VM & Open Ports
- Create an Ubuntu 24.04 VM (e.g., Oracle Cloud Always Free Ampere A1 `2 OCPU / 12 GB RAM` or AWS EC2 Free Tier).
- Allow inbound TCP ports **22**, **80**, and **443** in your cloud Security List / Firewall.
- Install Docker & Compose plugin:
  ```bash
  curl -fsSL https://get.docker.com | sh
  sudo usermod -aG docker $USER
  ```

### 2. Clone Repo & Set Production `.env`
```bash
git clone <your-repo-url> zorvexa && cd zorvexa
cp .env.example .env
```
Update `.env` with production values (do **not** commit `.env`):
- `DOMAIN=zorvexa.yourdomain.com` *(leave unset / `:80` if testing via raw VM IP without HTTPS)*
- `CORS_ORIGIN=https://zorvexa.yourdomain.com` *(or `http://<VM_PUBLIC_IP>`)*
- `MONGODB_URI=<your MongoDB Atlas connection string>`
- `REDIS_PASSWORD=<strong random password>`
- `INTERNAL_SERVICE_SECRET=<32+ char random string>`
- `JWT_ACCESS_SECRET=<32+ char random string>`
- `JWT_REFRESH_SECRET=<32+ char random string>`
- `ENCRYPTION_KEY=<64 hex chars>`
- `LLM_API_KEY=<your Gemini/OpenAI key>` and `RAZORPAY_*` keys

### 3. Launch Stack
```bash
docker compose -f docker-compose.prod.yml up -d --build
```
Verify health:
```bash
curl -f https://zorvexa.yourdomain.com/api/v1/health/services
```

---

## Option B: Vercel + Render + MongoDB Atlas + Upstash Redis (`vercel.json` + `render.yaml`)

Use this if you want managed PaaS links without administering a Linux VM.

### 1. Prepare Managed Free Databases First
1. **MongoDB Atlas (Free M0):** Allow network access `0.0.0.0/0` (for Render dynamic egress IPs) and copy your `MONGODB_URI`.
2. **Upstash Redis (Free Tier):** Create a Redis database and copy its TLS URL (`rediss://default:<password>@<host>:<port>`).

### 2. Deploy Backend Services to Render (`render.yaml`)
1. Push your repo to GitHub (make sure `.env` is **not** committed).
2. In Render Dashboard: **New + -> Blueprint -> Connect your GitHub repo**.
3. Render detects `render.yaml` and creates 3 services:
   - `zorvexa-sandbox-runner`
   - `zorvexa-ai-engine`
   - `zorvexa-api`
4. Fill in the prompted `sync: false` environment variables:
   - `MONGODB_URI` (Atlas URI)
   - `REDIS_URL` (Upstash `rediss://...` URI)
   - `CORS_ORIGIN` (set temporarily to `http://localhost:5173`, then update to your `https://<app>.vercel.app` URL once Vercel deploys)
   - `LLM_API_KEY` (and optional `OPENAI_API_KEY`)
   - `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `UPI_VPA`, `UPI_PAYEE_NAME`
   - `GITHUB_OAUTH_CALLBACK_URL=https://<your-zorvexa-api>.onrender.com/api/v1/github/oauth/callback`

### 3. Deploy Frontend to Vercel (`vercel.json`)
1. In Vercel Dashboard: **Add New -> Project -> Import your GitHub repo** (keep **Root Directory** at repo root `.` and **Framework Preset** as **Other**; leave **Build Command** and **Output Directory** overrides OFF so `vercel.json` controls `apps/web/dist`).
   *(If you instead set Root Directory to `apps/web`, `apps/web/vercel.json` handles it with `outputDirectory: "dist"`.)*
2. Add Environment Variables in Vercel:
   - `VITE_API_BASE_URL=https://<your-zorvexa-api>.onrender.com/api/v1`
   - `VITE_SOCKET_URL=https://<your-zorvexa-api>.onrender.com`
   - `VITE_API_TIMEOUT_MS=60000` *(allows Render free-tier cold-start wakeups)*
3. Deploy, copy your `https://<your-app>.vercel.app` domain, and update `CORS_ORIGIN` on `zorvexa-api` in Render.

### 4. Pre-Interview Checklist (Especially on Render Free Tier)
- **3 minutes before your interview**, open `/health` on all 3 Render services (`zorvexa-sandbox-runner`, `zorvexa-ai-engine`, `zorvexa-api`) so none are asleep when you demo live.
- Update Razorpay/GitHub webhook URLs to `https://<your-zorvexa-api>.onrender.com/api/v1/webhooks/razorpay` (and `/github`).
- Note that Render Free Web Services run in 512 MB RAM and ignore `docker-compose.yml` kernel isolation flags (`internal: true`, `read_only`, `cap_drop`); for full container sandbox isolation, use **Option A**.
