# PlainClue web app

The web front end for PlainClue: describe the businesses you want in plain
language, watch the search run, then search, sort and download the leads.

Design and API notes are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Requirements

- Node.js 22.22 or newer
- The PlainClue backend. It isn't on `main` yet; it lives on the
  `arena/71f72291-plainclue` branch (this app was built and tested against
  commit `7101433`).

## Run it locally

**1. Backend** (from a checkout of the backend branch; needs Python 3.11+ and Redis):

```bash
pip install -e ".[dev]"
export DATABASE_URL=sqlite+aiosqlite:///./devclue.db MOCK_LLM=1 MOCK_APIFY=1 \
       APP_SECRET=any-long-random-string-of-32-characters-or-more
alembic upgrade head
uvicorn app.main:app --port 8000          # terminal 1
arq app.worker.settings.WorkerSettings    # terminal 2, same directory
```

`MOCK_*=1` needs no third-party keys and returns **made-up businesses**. For
real results set both to `0` and give the backend `LLM_API_KEY` and
`APIFY_TOKEN`. Those keys belong to the backend only.

**2. Web app:**

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173, proxies /api to 127.0.0.1:8000
```

## Scripts

| Command                                 | What it does                                                                                                                       |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                           | Development server                                                                                                                 |
| `npm run build`                         | Type-check and build to `dist/`                                                                                                    |
| `npm run preview`                       | Serve the build (same proxy as dev)                                                                                                |
| `npm test`                              | Unit and component tests (no backend needed)                                                                                       |
| `npm run test:e2e`                      | Browser tests of the core journey, desktop and phone. Needs the backend running in mock mode and `npx playwright install chromium` |
| `npm run lint` / `typecheck` / `format` | Code quality                                                                                                                       |
| `npm run gen:api`                       | Regenerate API types from `openapi.json`                                                                                           |

After a backend schema change, refresh the snapshot from the backend checkout
and regenerate:

```bash
python -c "import json; from app.main import create_app; print(json.dumps(create_app().openapi(), indent=2, sort_keys=True))" > ../frontend/openapi.json
cd ../frontend && npm run gen:api && npm run typecheck
```

## Configuration

See [`.env.example`](.env.example). Nothing there is secret; every `VITE_*`
value is public.

## Deploying

`npm run build` produces static files. Serve `dist/` with a fallback to
`index.html`, and route `/api` to the backend on the same origin, so no CORS
setup is needed. For example, with nginx:

```nginx
root /srv/plainclue/dist;

location /api/ {
    proxy_pass http://127.0.0.1:8000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 300s;  # creating a search waits for the planner
}

location / {
    try_files $uri /index.html;
    add_header Content-Security-Policy "frame-ancestors 'none'";
    add_header X-Content-Type-Options nosniff;
}
```

The build already includes a Content-Security-Policy for scripts and
connections; `frame-ancestors` only works as a response header. If the API is on
another origin instead, build with `VITE_API_BASE_URL=https://api.example.com`
and add the web origin to the backend's `CORS_ORIGINS`.

## Limits that come from the backend

The app shows only what the API provides:

- **Credits:** no estimate, ledger or payment endpoints. The estimate is
  computed in the browser, usage is rebuilt from your searches, and buying
  credits is shown as unavailable.
- **Settings:** no profile or password update. Preferences are stored on the
  device.
- **Searches:** no cancel, retry or delete; progress is polled.
- **Sessions:** 24-hour bearer tokens with no refresh. The token is kept in
  `localStorage`, because the API doesn't issue cookies.

## Backend issues found while testing (`7101433`)

1. **Phone numbers in CSV/XLSX start with an apostrophe** (`'+92300…`). The
   formula-injection guard in `app/services/deliver.py` treats a leading `+` as
   a formula. Phone-shaped values should be exempt.
2. **The "Verify" stage is never reported.** `app/worker/tasks.py` sets
   `verifying` but only commits after verification, so the API says
   `processing` during the slowest step. A commit after `_set_stage` fixes it.
3. **The email download link returns 401.** It points at the API route, which
   needs a bearer token. Linking to `{PUBLIC_BASE_URL}/jobs/{id}` would work.
4. **Credits aren't adjusted when fewer leads are delivered** than requested.
   The UI says so; confirm it's intended.
