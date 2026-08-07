# Decision Log — Skylark BI Agent

## Honest caveat first
The sample CSVs referenced in the brief weren't actually attached when I
received this task, and my build environment can't reach monday.com's API or
any hosting platform directly (network is locked to package registries for
this exercise). So: **the code is complete, tested end-to-end against a
mocked monday.com client (see `test/mock-integration.test.js`), and ready to
deploy in ~5 minutes** — but I have not run it against your real boards or
put a live URL in front of you myself. The README's deploy section gets you
there in one `render.yaml` blueprint push. I'm flagging this rather than
pretending otherwise, per the same "surface data-quality caveats, don't hide
them" principle the agent itself follows.

## Key assumptions
1. **Board discovery is fuzzy, not hardcoded by ID.** The agent finds boards
   by substring match against env-configured name hints (default "Work
   Order" / "Deal"). This survives you renaming a board slightly, and avoids
   baking a board ID into the deliverable before I've seen your workspace.
2. **Column mapping is fuzzy too** (`boardSchemas.js`). I don't know your
   exact column headers, so I mapped canonical fields (sector, status,
   revenue, etc.) to a list of *likely* title variants per field. This is the
   single biggest thing to verify/extend once you import the real CSVs —
   run `GET /api/health` and ask the agent "give me a data overview" to see
   what it actually found.
3. **Ambiguous dates default to DD/MM/YYYY** (Skylark is India-based). Where
   a value like `03/04/2025` is genuinely ambiguous, I take the India-typical
   reading rather than flagging every single date — flagging every ambiguous
   date would drown out the real anomalies.
4. **"Pipeline" = open/active deals** (not Won/Lost/Cancelled) unless the
   user's question implies otherwise. **"This quarter" = current calendar
   quarter** by default. The agent is instructed to ask a clarifying question
   only when the ambiguity would materially change the answer — not on every
   fuzzy term, which would make it annoying to use.
5. **Currency shorthand** (₹, L for lakh, Cr for crore, k, m) is parsed
   into a plain number for aggregation. If your export mixes currencies
   without a symbol, that's a real ambiguity — I didn't invent a resolution
   for it because guessing here could silently produce a wrong number.

## Trade-offs and why
- **Deterministic aggregation tools instead of "paste all rows and let the
  LLM add them up."** Slower to build, but sums/averages are provably
  correct and the tool result reports exactly how many records had missing
  data for that metric — which the agent is instructed to surface. An LLM
  doing mental arithmetic over 200 rows is a trust problem for a founder-facing
  tool.
- **In-memory session store, not a database.** Fine for a single-prototype
  demo; explicitly called out as a "would fix for production" item rather
  than quietly shipped as if it were production-grade.
- **5-minute board cache instead of fetching on every message.** Keeps
  multi-turn conversations fast without violating "query monday.com
  dynamically" — it's a freshness trade-off (data can be up to 5 min stale),
  not a hardcoding shortcut. Cache is invalidated on server restart.
- **Vanilla HTML/JS frontend instead of a framework.** No build step to
  explain or break during grading; faster to verify it actually runs.
- **Node/Express over Python.** Both the Anthropic SDK and monday.com's API
  are equally well-supported in either; Node kept the whole stack (backend +
  static frontend) in one process/language for a 6-hour scope.

## What I'd do differently with more time
- Validate `boardSchemas.js` against your *actual* column headers once CSVs
  are imported, and expand `SECTOR_ALIASES` / `STATUS_ALIASES` from the real
  distinct values (the agent's `get_data_overview` tool surfaces these — I'd
  run it once, read the output, and tighten the maps).
- Add a lightweight eval set of 15–20 founder-style questions with expected
  answer ranges, to catch regressions in the normalizer or prompt.
- Persist sessions (Redis) and add basic auth in front of the chat UI before
  sharing it beyond a demo.
- Add a "confidence" tag per answer (e.g., "high confidence — 2 of 84 records
  missing revenue" vs "low confidence — 40% of records missing this field")
  instead of leaving caveat-surfacing entirely to prompt instructions.
- Cross-board joins by client name are currently left to the LLM to request
  as two separate `query_records` calls; a dedicated `join_by_client` tool
  would make "which deals turned into work orders" style questions more
  reliable.

## Interpreting "help prepare data for leadership updates"
I read this as: **founders don't want a chatbot answer to "prepare an
update" — they want something they can paste into a deck or email.** So:
- The agent recognizes leadership-update requests and responds in a fixed
  structure (Pipeline Health → Delivery/Operations → Risks & Flags → Data
  Caveats) instead of free-form prose, still built from live tool calls.
- `src/leadershipSummary.js` / `GET /api/leadership-data` provides the same
  thing as a deterministic JSON pack (sector breakdowns, open pipeline value,
  active work order counts) that doesn't depend on the LLM at all — useful if
  you want to pipe real numbers into a slide template programmatically later,
  independent of the chat interface.
- Data-quality caveats are a first-class section, not a footnote, because a
  number leadership repeats externally needs to come with its confidence
  level attached.
