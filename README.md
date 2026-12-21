# PlainClue — AI-powered lead generation platform (backend)

PlainClue turns a natural-language lead request (e.g. *"30 bakeries in Lahore
without a website, with phone and rating"*) into a verified, scored CSV/XLSX lead
list. The backend plans the query with an LLM, scrapes Google Places via Apify,
filters/dedupes, verifies each business website, scores the leads, and delivers
the file.

Stack: **Python 3.12** · FastAPI · Pydantic v2 · PostgreSQL 16 + SQLAlchemy 2.0
(async) + Alembic · Redis + ARQ · httpx · BeautifulSoup4 · openpyxl · JWT auth.

> Only a backend is built — there is no frontend, no Celery, and Google is never
> called directly (only via the Apify actor).

## Architecture

```
Client → FastAPI (auth, job create/status/download) → Postgres (users, jobs, leads, credits)
       → Redis/ARQ queue → Worker pipeline:
  1. PLAN    NL query  → validated LeadQuery JSON (LLM)
  2. SCRAPE  Apify actor run (async, polled) → raw places
  3. FILTER  category / closed / dedupe / min_rating / min_reviews
  4. VERIFY  fetch each website, extract emails/phones/signals, classify status
  5. SCORE   apply min_rating/min_reviews, sort, cap to count
  6. DELIVER write CSV + XLSX, mark succeeded, email link (if Resend on)
```

## Quickstart (Docker)

```bash
cp .env.example .env
# zero-key run: set MOCK_LLM=1 and MOCK_APIFY=1 in .env (everything else default)
docker compose up --build
```

Services: API on `http://localhost:8000` (docs at `/docs`), worker, Postgres 16,
Redis 7. The API runs `alembic upgrade head` on start; `./data` is mounted for
generated files.

### Full zero-key curl flow

```bash
BASE=http://localhost:8000/api/v1

# 1. register (or /auth/login) -> token
curl -s -X POST $BASE/auth/register -H 'content-type: application/json' \
  -d '{"email":"you@example.com","password":"supersecret","name":"You"}' | tee /tmp/reg.json
TOKEN=$(python3 -c "import json;print(json.load(open('/tmp/reg.json'))['access_token'])")

# 2. current user (credits start at 100)
curl -s $BASE/me -H "Authorization: Bearer $TOKEN"

# 3. create a job -> 202 {id, status:"queued"}
curl -s -X POST $BASE/jobs -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' \
  -d '{"query":"10 real estate businesses in Lahore without website"}' | tee /tmp/job.json
JOBID=$(python3 -c "import json;print(json.load(open('/tmp/job.json'))['id'])")

# 4. poll until status is "succeeded" (or "failed")
watch -n2 "curl -s $BASE/jobs/$JOBID -H 'Authorization: Bearer $TOKEN'" 2>/dev/null \
  || while true; do curl -s $BASE/jobs/$JOBID -H "Authorization: Bearer $TOKEN"; sleep 2; done

# 5. leads (score DESC, paginated)
curl -s "$BASE/jobs/$JOBID/leads?limit=50&offset=0" -H "Authorization: Bearer $TOKEN"

# 6. download
curl -s -o leads.xlsx "$BASE/jobs/$JOBID/download?format=xlsx" -H "Authorization: Bearer $TOKEN"
curl -s -o leads.csv  "$BASE/jobs/$JOBID/download?format=csv"  -H "Authorization: Bearer $TOKEN"
```

## Local dev (no Docker)

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -e ".[dev]"
export DATABASE_URL=sqlite+aiosqlite:///./devclue.db MOCK_LLM=1 MOCK_APIFY=1 APP_SECRET=dev-secret-at-least-32-bytes-long
alembic upgrade head                 # create tables
uvicorn app.main:app --port 8000     # API
arq app.worker.settings.WorkerSettings  # worker (needs REDIS_URL reachable)
ruff check . && pytest               # lint + tests (112 pass)
```

## Real Apify integration test

`scripts/test_real_apify.py` runs the **entire pipeline against a real Apify
account** — query planning → Apify discovery (`compass/crawler-google-places`)
→ normalization → filtering → website verification → scoring → CSV/XLSX
delivery — using the spec endpoint (`POST /api/v1/jobs`) end to end.

```bash
APIFY_TOKEN=apify_api_... python scripts/test_real_apify.py
# options: --json report.json   --no-attempt (config check only)
```

* **Planner:** rule-based (deterministic parsing, `MOCK_LLM` is forced on by
  the script) — clearly labelled in the report; no OpenAI key is required and
  no mock LLM responses are used.
* **Apify:** real account only — the script refuses to run with `MOCK_APIFY=1`.
  The token comes from the `APIFY_TOKEN` environment variable, is never
  printed, never written to the report, and is scrubbed from any error text.
* **Failure behavior:** if the Apify call cannot complete, the job is marked
  `failed`, the held credits are refunded (verified by the script), and the
  exact network error plus a direct connectivity probe are recorded.
* **Report:** prints the required summary (businesses discovered, qualified
  leads, leads without websites, records with phone/email, duplicates removed,
  Apify run id/dataset/status/cost, errors) and writes the full JSON to
  `data/real_apify_report.json` (git-ignored).

## Configuration

Every variable is documented in [`.env.example`](.env.example); all of them:

| Variable | Default | Purpose |
| --- | --- | --- |
| `APP_SECRET` | `change-me-in-production` | JWT signing secret — **change it** |
| `DATABASE_URL` | `sqlite+aiosqlite:///./plainclue.db` | async DB URL; compose forces `postgresql+asyncpg://…@postgres…` |
| `REDIS_URL` | `redis://localhost:6379/0` | ARQ queue (compose: `redis://redis:6379/0`) |
| `CORS_ORIGINS` | `*` | comma-separated allowed origins |
| `APIFY_TOKEN` | *(empty)* | Apify API token (required unless `MOCK_APIFY=1`) |
| `APIFY_MAX_CHARGE_USD` | `2.0` | budget guard passed to the actor |
| `LLM_BASE_URL` | `https://api.openai.com/v1` | OpenAI-compatible base URL |
| `LLM_API_KEY` | *(empty)* | LLM key (required unless `MOCK_LLM=1`) |
| `LLM_MODEL` | `gpt-4o-mini` | chat-completions model name |
| `RESEND_API_KEY` | *(empty)* | enables the "your list is ready" email when set |
| `FROM_EMAIL` | `leads@plainclue.app` | plain address; sent as `Leads <FROM_EMAIL>` |
| `MOCK_LLM` | `0` | `1` → canned planner output, no LLM calls |
| `MOCK_APIFY` | `0` | `1` → 25 generated fake places, no Apify calls |

Secrets are read only from the environment and never logged.

## API (all under `/api/v1`, JWT Bearer except `auth` + `health`)

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/auth/register` | – | Register → `{access_token, user}` |
| POST | `/auth/login` | – | Login → `{access_token, user}` |
| GET | `/me` | ✓ | Current user (email, **credits**) |
| GET | `/healthz` | – | `{ok, db, redis}` (also at `/api/v1/healthz`) |
| POST | `/jobs` | ✓ | Create job from query text → **202** `{id, status}` |
| GET | `/jobs` | ✓ | Own jobs (id, status, progress, stats, created_at) |
| GET | `/jobs/{id}` | ✓ | Full job incl. stage, error, stats, query_plan |
| GET | `/jobs/{id}/leads?limit=50&offset=0` | ✓ | Leads ordered by score DESC (owner only) |
| GET | `/jobs/{id}/download?format=csv\|xlsx` | ✓ | File attachment (only when succeeded) |

Notes:

- `POST /jobs` validates `query` length (5..500 chars) → `422` otherwise.
- Errors are always `{"detail": "..."}`. `401` invalid/missing token,
  `404` not found **or not owned** (existence is never leaked across users),
  `402 {"detail":{"error":"insufficient_credits"}}` when
  `credits < min(plan.count, 200)`, `409` when downloading a job that is not
  `succeeded`.
- Job `status` moves through
  `queued → planning → scraping → processing → verifying → scoring → delivering → succeeded|failed`.
- **Credits:** signup grants 100; creating a job holds `min(count, 200)`
  immediately (ledger `job_hold`) and refunds it in full if the job fails
  (`job_refund`). `GET /me` shows the current balance.

### curl examples

```bash
BASE=http://localhost:8000/api/v1
TOKEN=...   # from /auth/register or /auth/login

# login
curl -s -X POST $BASE/auth/login -H 'content-type: application/json' \
  -d '{"email":"you@example.com","password":"supersecret"}'

# create job
curl -s -X POST $BASE/jobs -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' \
  -d '{"query":"20 electricians in Dallas TX with 4.3+ rating and 25+ reviews"}'

# list own jobs
curl -s $BASE/jobs -H "Authorization: Bearer $TOKEN"

# job detail / leads / downloads
curl -s $BASE/jobs/$JOBID -H "Authorization: Bearer $TOKEN"
curl -s "$BASE/jobs/$JOBID/leads?limit=10&offset=0" -H "Authorization: Bearer $TOKEN"
curl -s -o leads.csv  "$BASE/jobs/$JOBID/download?format=csv"  -H "Authorization: Bearer $TOKEN"
curl -s -o leads.xlsx "$BASE/jobs/$JOBID/download?format=xlsx" -H "Authorization: Bearer $TOKEN"
```

## Project layout

```
app/
  config.py  db.py  models.py  schemas.py  auth.py  main.py
  api/        auth.py  jobs.py
  services/   planner, apify, filters, verifier, normalizers, scorer, deliver, credits
  worker/     settings.py (ARQ)  enqueue.py  tasks.py (run_lead_job)
alembic/      migrations (0001_initial: users, jobs, leads, credits_ledger)
tests/        pytest (106 tests)
data/outputs/{job_id}/   generated csv/xlsx (docker volume)
```

## Milestones

- **M1** — repo skeleton, config, db + Alembic migration, auth, `/healthz`. ✅
- **M2** — `POST /jobs` + ARQ enqueue + worker running all 6 stages (MOCK_LLM/MOCK_APIFY), status/leads/download. ✅
- **M3** — real planner (LLM) + real Apify client. ✅
  (real HTTP paths covered by `httpx.MockTransport` tests; a live run needs
  `LLM_API_KEY`/`APIFY_TOKEN` and outbound network — not available in this
  sandbox. Query used for verification:
  *"20 electricians in Dallas TX with 4.3+ rating and 25+ reviews"*.)
- **M4** — verifier + normalizers fully implemented with unit tests. ✅
  (phone/email-noise/url-variant/signal-regex units + classification,
  subpage parsing, city fill.)
- **M5** — credits + Resend email + ruff + README (quickstart, curl, env docs). ✅

## Decisions (spec ambiguities resolved)

- **Python version:** spec pins 3.12; dev/tests here run on 3.11 (Docker image uses
  `python:3.12-slim`). Code targets 3.11+.
- **SQLite for local/tests:** `DATABASE_URL` defaults to `sqlite+aiosqlite` so the
  app runs without Postgres; production uses the asyncpg Postgres URL.
- **Health endpoint:** exposed at both `/api/v1/healthz` and `/healthz`.
- **`/jobs` response:** uses 202 + `{id, status}` for the create endpoint.
- **Alembic:** hand-authored initial migration kept in sync with `Base.metadata`.
- **Job status vs stage:** `status` advances through the spec enum
  (`queued|planning|scraping|processing|verifying|scoring|delivering|succeeded|failed`);
  `stage` mirrors it, and on failure stays at the stage that broke (diagnosis).
- **Lead order:** the pipeline sorts/truncates by `plan.sort` (delivery order →
  `position`), while `GET /leads` returns `score DESC` as the API contract states.
  With the default `rating_desc` the two orders can differ; both are per spec.
- **`emails_extra`** is stored as a JSON list (max 3) rather than a `"; "`-joined
  string — friendlier for API consumers; nothing downstream parses it.
- **Retry policy:** LLM, Apify and Resend calls retry 3× with exponential backoff
  on timeouts/connection errors and 5xx only (429/401/402 fail fast). Website
  probes in VERIFY are single-shot per URL variant — the 5 variants per site are
  the bounded attempts, and retries would look unlike a real browser.
- **arq ≥ 0.26:** worker settings are a plain class whose attributes map to
  `arq.worker.Worker` kwargs (`arq app.worker.settings.WorkerSettings`).
- **Redis down at enqueue:** the job is created `queued`, a warning is logged and
  no extra endpoint is invented (spec forbids extra endpoints); ops can requeue.
- **Nominatim:** only used when an address regex yields no city; calls are
  serialized with a 1.1 s spacing (usage policy) and failures leave `city` empty.
