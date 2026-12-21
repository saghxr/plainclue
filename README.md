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
cp .env.example .env      # fill in APP_SECRET, LLM_API_KEY, APIFY_TOKEN (or leave + use MOCK flags)
docker compose up --build
```

Zero-key end-to-end run (no LLM/Apify needed):

```bash
# in .env: MOCK_LLM=1 and MOCK_APIFY=1
docker compose up --build
curl -X POST localhost:8000/api/v1/auth/register -H 'content-type: application/json' \
  -d '{"email":"you@example.com","password":"supersecret"}'   # grab access_token
curl -X POST localhost:8000/api/v1/jobs -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"query":"10 real estate businesses in Lahore without website"}'
```

## Local dev (no Docker)

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -e ".[dev]"
export DATABASE_URL=sqlite+aiosqlite:///./devclue.db MOCK_LLM=1 MOCK_APIFY=1 APP_SECRET=dev
# run postgres+redis (or use the sqlite + fake-redis path for tests)
uvicorn app.main:app --port 8000
pytest
```

## Configuration

Every variable is documented in [`.env.example`](.env.example). Highlights:
`APP_SECRET`, `DATABASE_URL`, `REDIS_URL`, `APIFY_TOKEN`, `APIFY_MAX_CHARGE_USD`,
`LLM_BASE_URL/KEY/MODEL`, `RESEND_API_KEY`, `FROM_EMAIL`, `CORS_ORIGINS`,
`MOCK_LLM`, `MOCK_APIFY`. Secrets are read only from the environment.

## API (all under `/api/v1`, JWT Bearer except `auth` + `health`)

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/auth/register` | – | Register → `{access_token, user}` |
| POST | `/auth/login` | – | Login → `{access_token, user}` |
| GET | `/me` | ✓ | Current user (email, credits) |
| GET | `/healthz` | – | `{ok, db, redis}` |
| POST | `/jobs` | ✓ | Create job from query text → 202 `{id, status}` |
| GET | `/jobs` | ✓ | Own jobs (id, status, progress, stats) |
| GET | `/jobs/{id}` | ✓ | Full job incl. stage/error/stats |
| GET | `/jobs/{id}/leads` | ✓ | Leads ordered by score DESC |
| GET | `/jobs/{id}/download?format=csv\|xlsx` | ✓ | File attachment (only when succeeded) |

### curl examples

```bash
# register
curl -s -X POST localhost:8000/api/v1/auth/register -H 'content-type: application/json' \
  -d '{"email":"a@b.com","password":"supersecret","name":"A"}' | tee /tmp/reg.json
TOKEN=$(python3 -c "import sys,json;print(json.load(open('/tmp/reg.json'))['access_token'])")

# create job
curl -s -X POST localhost:8000/api/v1/jobs -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"query":"20 electricians in Dallas TX with 4.3+ rating and 25+ reviews"}'

# poll + download
curl -s localhost:8000/api/v1/jobs/$JOBID | python3 -m json.tool
curl -s localhost:8000/api/v1/jobs/$JOBID/leads | python3 -m json.tool
curl -s -o leads.xlsx "localhost:8000/api/v1/jobs/$JOBID/download?format=xlsx"
```

## Project layout

```
app/
  config.py  db.py  models.py  schemas.py  auth.py  main.py
  api/        auth.py  jobs.py
  services/   planner, apify, filters, verifier, normalizers, scorer, deliver, credits
  worker/     settings.py (ARQ)  tasks.py (run_lead_job)
alembic/      migrations
tests/        pytest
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
  subpage parsing, city fill; 102 tests total.)
- **M5** — credits + Resend email + ruff + README (quickstart, curl, env docs).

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
  `stage` mirrors it while a job runs.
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
