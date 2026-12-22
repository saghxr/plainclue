# PlainClue web app: frontend architecture

This is the plan the implementation follows. It is based on the backend at
`origin/arena/71f72291-plainclue`, which is **not merged into `main`**. It was
first written against `d102707` and updated for `7101433` (120 backend tests
pass), with response shapes checked against the live API, not only the source.

## 1. What the backend provides

FastAPI + async SQLAlchemy (Postgres, or SQLite for dev), Redis + ARQ worker, JWT.
All routes are under `/api/v1`.

| Method | Path                                   | Auth | Returns                                                          |
| ------ | -------------------------------------- | ---- | ---------------------------------------------------------------- |
| POST   | `/auth/register`                       | no   | `{access_token, token_type, user}`; 409 if email taken           |
| POST   | `/auth/login`                          | no   | same; 401 `invalid_credentials`                                  |
| GET    | `/me`                                  | yes  | `{id, email, name, credits, created_at}`                         |
| GET    | `/healthz`                             | no   | `{ok, db, redis}`                                                |
| POST   | `/jobs` `{query}` (5–500 chars)        | yes  | **202** job; 402 `insufficient_credits`; 503 `queue_unavailable` |
| GET    | `/jobs`                                | yes  | own jobs, newest first (no `error`, no `cost_credits`)           |
| GET    | `/jobs/{id}`                           | yes  | adds `error, query_plan, cost_credits, started_at, finished_at`  |
| GET    | `/jobs/{id}/leads?limit&offset`        | yes  | leads by score desc (limit ≤ 500)                                |
| GET    | `/jobs/{id}/download?format=csv\|xlsx` | yes  | file; 409 until succeeded                                        |

**Auth:** HS256 bearer token, valid 24 h. There are no cookies, refresh tokens,
logout, password-reset or profile-update endpoints.

**Job workflow**

```
POST /jobs ── plan the query (LLM, or rule-based when MOCK_LLM=1)
           ── hold min(count, 200) credits ── enqueue ── 202 "queued"
worker:  planning 5→10 · scraping 20 · processing 40 · verifying 60
         scoring 80 · delivering 90 · succeeded 100
failure: status "failed", stage = where it broke, error set, credits refunded
```

The worker commits `verifying` only after verification finishes, so the app
describes the `processing` stage as filtering and checking websites.

A planner failure at creation also returns **202**, with `status: "failed"` and no charge.

**Response details the UI has to handle**

- `rating` and `score` are **strings** (Pydantic `Decimal`).
- `address` and `google_listing_url` are lead fields since `7101433`. Older
  servers only have them inside `data`, which is used as a fallback.
- On SQLite, timestamps have **no timezone**; they are UTC and must be parsed as such.
- `detail` in errors is a string, an object (402), or a validation array (422).
- In rule-based mode the **first number in the query is the lead count**:
  "electricians with 4.5+ rating" plans **4** leads.

## 2. Requirements versus the API (no endpoints invented)

| Requirement            | What exists                                  | What the UI does                                                                                                                            |
| ---------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Estimated credit usage | no estimate endpoint                         | Estimates `min(count, 200)` and sends the count as the first number, so both planners read it. After submit, shows the real `cost_credits`. |
| Credits & billing      | balance on `/me` only; no ledger or payments | Balance, plus usage history built from jobs. Top-up is shown as unavailable. No made-up prices.                                             |
| User settings          | no profile or password update                | Read-only profile, preferences stored on the device, session and system status.                                                             |
| Progress tracking      | no websockets or SSE                         | Polling with backoff; stops at a final state.                                                                                               |
| Cancel / retry         | no endpoints                                 | "Edit and run again" pre-fills the search (a new charge).                                                                                   |

## 3. Stack

React 19 · TypeScript · Vite · React Router · TanStack Query (server state and
polling) · TanStack Table (results grid) · Tailwind CSS v4 · Radix dialog and menu
primitives · lucide icons · Vitest + Testing Library · Playwright (end to end
against the real backend).

It is a static SPA. The API only speaks bearer tokens, so server rendering would
add a server without adding security.

## 4. Structure and routes

```
frontend/
  openapi.json          snapshot of the backend schema → src/api/schema.d.ts
  src/api/              fetch client, error parsing, generated types, query hooks
  src/auth/             token store, AuthProvider, route guards
  src/lib/              query/credit estimate, formatting, safe links, preferences
  src/components/       ui/ primitives, layout/, jobs/, leads/
  src/pages/            one file per route
```

| Route               | Page                                |
| ------------------- | ----------------------------------- |
| `/login`, `/signup` | Auth                                |
| `/`                 | Dashboard                           |
| `/search`           | AI lead search with credit estimate |
| `/jobs`             | Search history                      |
| `/jobs/:id`         | Progress tracking, plan, outcome    |
| `/jobs/:id/leads`   | Results table and lead detail panel |
| `/downloads`        | CSV / XLSX exports                  |
| `/billing`          | Credits and usage                   |
| `/settings`         | Profile, preferences, status        |

## 5. Data, auth and security

- One `apiFetch` adds the bearer token and turns every error shape into a typed `ApiError`.
- Cache keys: `me`, `jobs`, `job:{id}`, `leads:{id}`, `health`. Running jobs are
  polled every 1.5 s, then every 5 s after a minute. Balance is refreshed after
  submit and after failures (refunds).
- The token is kept in `localStorage` (the API offers no cookie option). Expiry is
  checked client-side, a 401 signs out, and tabs stay in sync.
- Scraped lead data is **untrusted**: only `http(s)` links are clickable,
  `tel:`/`mailto:` values are validated, and no HTML is injected. The production
  build ships a Content-Security-Policy.
- No secrets in the bundle. The only build setting is `VITE_API_BASE_URL` (a public URL).
- Dev and preview proxy `/api` to the backend, so no CORS setup is needed.

## 6. Design direction

Light, warm canvas with white cards, one violet accent and soft status colours.

- **Clay**: warm neutrals, colourful small accents, calm data tables.
- **Oppora**: plain-language prompt as the hero, credit cost next to the run button.
- **Outscraper**: transparent per-lead cost, task list with progress and download.
- **ZoomInfo**: filterable results with a record detail panel.

## 7. Build order

1. Scaffold, tooling, types from OpenAPI
2. API client and auth
3. Design system and app shell
4. Auth → search → progress → results → downloads
5. Dashboard, billing, settings
6. Tests, then browser checks on desktop and mobile against the live backend
