# Skylark BI Agent

A conversational business-intelligence agent for founders/execs, reading live,
read-only from two monday.com boards: **Work Orders** (project execution) and
**Deals** (sales pipeline). No data is hardcoded — every answer is backed by
a fresh (cached ≤5 min) query to monday.com's GraphQL API.

## Architecture

```
Browser (public/index.html, app.js)
        │  POST /api/chat { message }
        ▼
Express server (server.js)
        │
        ▼
BiAgent (src/agent.js)  ── Claude (tool-use loop) ──► decides which tool to call
        │
        ├─ get_data_overview   ┐
        ├─ query_records       ├─► src/tools.js ──► BoardService (src/boardService.js)
        └─ aggregate_data      ┘                          │
                                                            ▼
                                              MondayClient (src/mondayClient.js)
                                                            │  GraphQL
                                                            ▼
                                                       monday.com API
```

**Data flow per request:** BoardService fetches raw items+columns from
monday.com → `dataNormalizer.js` cleans each item (dates, currency, sector/status
aliasing, missing-value detection) into a typed record, tagging any issues it
had to fix or couldn't parse → Claude calls `aggregate_data` / `query_records`
tools (never raw math in its head) → replies with a founder-readable answer
that surfaces material data-quality caveats.

### Why this shape
- **Tool-use over "read a CSV dump and reason about it"**: boards can be
  hundreds of rows; making Claude call a deterministic JS aggregator means
  sums/averages are exact, not estimated from a truncated context window.
- **Fuzzy column matching** (`boardSchemas.js`): monday.com columns get
  renamed/reordered by users constantly. Matching on title substrings instead
  of column IDs means the agent doesn't break the first time someone edits a
  board.
- **5-minute cache**: keeps the agent responsive across a multi-turn
  conversation without hammering the monday.com API on every message, while
  still being "dynamic" per the assignment (no baked-in CSV).

## Setup

### 1. Import your CSVs into monday.com
Create two boards (any names containing "work order" and "deal" — matching is
fuzzy). Import each CSV via monday.com's built-in importer (Board → ⋯ → Import
data). Set date columns to the **Date** column type and currency/value columns
to **Numbers** or **Text** — the agent's normalizer handles either.

### 2. Get credentials
- **Anthropic API key**: https://console.anthropic.com/settings/keys
- **monday.com API token**: monday.com → your avatar → **Administration →
  Connections → API**, or **Profile → Developers → My Access Tokens**. A
  read-only/viewer token is sufficient — this app never writes.

### 3. Configure
```bash
cp .env.example .env
# fill in ANTHROPIC_API_KEY, MONDAY_API_TOKEN, and confirm the board-name hints
```

### 4. Run locally
```bash
npm install
npm start
# open http://localhost:3000
```

### 5. Deploy (for the hosted-prototype deliverable)
This repo includes `render.yaml` for one-click deploy on Render:
1. Push this folder to a GitHub repo.
2. Render → New → Blueprint → point at the repo → it reads `render.yaml`.
3. Set the two secret env vars (`ANTHROPIC_API_KEY`, `MONDAY_API_TOKEN`) in the
   Render dashboard.
4. Deploy — you get a public `https://skylark-bi-agent.onrender.com` URL.

(Any Node host works the same way — Railway, Fly.io, a VM with `npm start`
behind a reverse proxy, etc. There's nothing Render-specific in the code.)

## Verifying it's really talking to monday.com
- `GET /api/health` lists the board names your token can see — if your boards
  don't show up, the token/permissions are wrong, not the agent.
- Every agent reply includes a collapsible "Queried monday.com — ..." log in
  the UI showing the exact tool calls and raw results used to build that
  answer.

## Project layout
```
server.js                  Express app, /api/chat, /api/health, /api/leadership-data
src/mondayClient.js         Read-only GraphQL wrapper (boards, items, pagination)
src/dataNormalizer.js       Date/currency/category cleaning + issue tracking
src/boardSchemas.js         Canonical-field ↔ column-title fuzzy mapping
src/boardService.js         Fetch + normalize + cache + filter/aggregate helpers
src/tools.js                Claude tool definitions + handlers
src/agent.js                Claude tool-use conversation loop + system prompt
src/leadershipSummary.js    Deterministic data pack backing "leadership update" asks
public/                     Chat UI (vanilla HTML/CSS/JS, no build step)
test/mock-integration.test.js   Offline pipeline test (no network needed): `node test/mock-integration.test.js`
```

## Known limitations (see DECISION_LOG.md for full rationale)
- Sector/status alias lists are seeded with common terms; real data may
  surface variants not yet in `SECTOR_ALIASES` / `STATUS_ALIASES` — these are
  simple objects to extend.
- Ambiguous `DD/MM` vs `MM/DD` dates default to `DD/MM` (India-based
  business); genuinely ambiguous cases (day ≤ 12) are not flagged individually.
- Session/conversation history is in-memory — restarts clear it. Fine for a
  prototype; swap for Redis/DB for production use.
