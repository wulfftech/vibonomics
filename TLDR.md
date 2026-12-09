# Vibonomics — TL;DR

Last updated: 2026-12-09

## What this is

A self-hosted web app that answers "which LLM gives the most coding ability per dollar today?". It pulls live
prices from about 20 providers, combines public benchmark scores with your own test runs, and ranks models by
score per dollar for a workload you describe. It can also keep OpenRouter presets (`@preset/vibonomics-*`)
pointed at the day's best-value models, so any client using a preset follows the ranking without being
reconfigured.

It runs as two containers: the app (FastAPI and SQLite, with a React and Mantine UI) and a sandbox sidecar
that runs model-written code with no network and no secrets.

## Scope

- Covers: prices and discounts, balances and spend history, benchmark scores, a value index, your own graded
  tests, config snippets for 14 coding tools and clients, and OpenRouter preset management.
- Leaves out: models whose output is images or audio, and your own OpenRouter presets, which OpenRouter's
  model list now includes.
- Doesn't do: proxy or route your traffic, or hold credit. It reads prices and writes presets, nothing else on
  your accounts.

## Current state

- **Released:** 1.2.1, tagged 2026-12-08. The image is on `ghcr.io/wulfftech/vibonomics` for amd64 and arm64,
  with a GitHub release. CI is green on that commit (backend 1,431 tests, frontend 568).
- **Running:** one live instance runs 1.2.1 under Docker Compose.
- **Verified live after the last deploy:** own scores no longer count when errors outnumber graded tasks, and
  media models and presets are off the board.
- **Unverified:** macOS has never been tried. Four concurrency and sandbox concerns from the 2026-11-05 review
  are still unconfirmed (see `OUTSTANDING.md`).

## Work so far

- Core app: price adapters for about 20 providers, 6 benchmark sources, an eval runner with 3 suites graded in
  the sandbox, and a value API (`POST /api/models/value`).
- OpenRouter presets: create, adopt and rewrite presets on a schedule, with guardrails, blocklists and a
  management-key write path (OpenRouter has required one since 2026-11-07).
- A full code review on 2026-11-05 (about 85 findings), fixed in three waves.
- December 2026:
  - A value-first Models board and a separate Presets page.
  - A cut to the UI text, with a test that fails on hints over 20 words.
  - An image-input filter and flag.
  - A browser review whose 17 findings were all fixed.
  - The own-score coverage rule.
  - A provider checklist filter.
  - The arm64 image fix.
  - Release 1.2.1.

## Endgame

Done means an operator can start it from a checkout, add keys, and trust the ranking and the presets it writes
without watching them. Most of that holds now. The open security items below are the main gap for anyone who
exposes it beyond a trusted network.

## Outstanding

- [ ] The live instance has a password but no `VIBONOMICS_ALLOWED_HOSTS`, so a page a LAN browser opens can
      still read what a visitor can. The operator decides.
- [ ] Run `docker/check-sandbox-isolation.sh` on a host with a working Docker engine.
- [ ] Four unconfirmed review concerns (sandbox reachability on the TCP layout, eval concurrency against the
      sidecar's limit, SQLite writes on the event loop, Epoch archive parsing) — each has a check in
      `OUTSTANDING.md`.
- [ ] Some config-snippet notes outside the tested contexts still run 41–52 words, and the December cut dropped
      a few tips (`backend/vibonomics/snippets.py`).
- [ ] Three OpenCode image models report no output types, so they still show on the board.
- 4 more in the backlog: a leftover branch, NetBox records, a past memory incident, and the management-key note.

## How to carry on

- Run: `docker compose up -d --build`, then open port 2289. Keys go under **Settings → Providers**.
- Develop, backend (from `backend/`): `PYTHONNOUSERSITE=1 .venv/Scripts/python.exe -m pytest -q tests`. On
  Windows, deselect `tests/sandbox/test_isolation.py`, which needs the sidecar. Lint with `ruff check` and
  `ruff format --check`.
- Develop, frontend (from `frontend/`): `npx tsc -b --noEmit`, `npx eslint src`, `npx prettier --check src`,
  `npx vitest run`. After an API change, run `npm run gen:api`.
- Release: bump the version in `backend/pyproject.toml`, `backend/vibonomics/__init__.py`,
  `frontend/package.json` and the lockfile, then push a `v*` tag. The publish workflow builds both images and
  makes the GitHub release.
- Rules for changing the code are in `AGENTS.md`. Settled questions and open follow-ups are in `OUTSTANDING.md`.

## Risks and caveats

- `./config` holds the database and `secret.key`, which decrypts every stored key. Back it up, and keep it
  private.
- Tests make real API calls on the account behind the selected key. Paid judges cost a few tenths of a cent a
  task.
- Writing presets changes a live OpenRouter account. It is off by default and limited to presets Vibonomics
  created or you adopted.
- Price pages change without notice. A failed scrape falls back to models.dev prices and is flagged, not hidden.
- The image build runs the frontend tests. The frontend stage builds on the build machine's own platform,
  because emulated arm64 test runs time out.

## Decisions

- **Own scores need coverage.** An own score counts only with at least 5 graded tasks (agentic counts agentic
  tasks only) and no more errors than graded tasks. A rate-limited run once scored a model 100.
- **Media models are off the board.** Any non-text output marks a model as a media generator, because
  OpenRouter lists audio models with `text` among their outputs.
- **An empty provider filter means all.** New providers then appear without anyone ticking them, and older
  saved filters keep working.
- **Presets write under the management key** of the same provider row as the API key. OpenRouter refuses
  ordinary keys on the write route, and a management key belongs to one account.
- **Model-written code runs only in the sidecar,** never in the app process, which holds the keys.
