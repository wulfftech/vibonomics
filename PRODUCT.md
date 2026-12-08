# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two audiences, weighted equally:

- **The operator.** A developer or homelabber who self-hosts Vibonomics, pays for LLM APIs across several
  providers and drives coding agents (Claude Code, OpenCode, Cline, Codex CLI, Aider and others), often
  through OpenRouter. They add keys, set scoring weights and usage profiles, run tests, and let Vibonomics
  manage their presets. Their job: spend less per unit of useful work without re-checking every pricing page
  and leaderboard by hand.
- **The reader.** Someone on the operator's team or network who reaches the instance through
  `VIBONOMICS_OPEN_READ`: they read models, prices, scores and test results, copy config snippets, and point
  their tools at the shared presets. Every change control is visible but disabled for them; they never see a
  key, a balance detail withheld by the API, or the preset catalogue.

## Product Purpose

A self-hosted dashboard of LLM prices, published benchmark scores and provider balances. It works out what
a model costs for what it does, and can keep OpenRouter presets pointed at whichever models give the most
score per dollar today. Success is a user who picks, or is automatically routed to, the best-value model for
their workload and can see why.

## Positioning

Two mechanisms, equally central:

1. **Score per dollar.** Prices (after discounts) and sourced benchmark scores on one screen, divided into a
   value index for a chosen usage profile. Pricing pages and leaderboards each argue one side; Vibonomics
   does the division. Its own sandboxed tests fill in models nobody has scored.
2. **Auto-managed presets.** It owns up to 20 OpenRouter presets and rewrites each on a schedule, so any tool
   calling `@preset/vibonomics-*` follows the day's best value without reconfiguration, with a live check
   before every write, a switch margin against flapping, and everything it doesn't own passed through as
   found.

## Operating Context

- Runs as two containers (app plus a no-network sandbox sidecar), one SQLite file, typically on a LAN or
  behind a reverse proxy, optionally under a URL sub-path. No accounts, no telemetry; optional password, with
  open-read for visitors.
- Pages: Models (table, filters, grouping, balance cards per vendor, model details with Scores and Config
  tabs), Usage (OpenRouter spend history), Settings (providers, scoring, benchmarks, presets, testing,
  general).
- Preset work runs through Preview (dry run with the exact request and live checks), Apply, Inspect and Adopt.
- Users copy model ids and harness config snippets into their own tools; programs call
  `POST /api/models/value`.

## Capabilities and Constraints

- Frontend is React 19 with Mantine components only, no ad-hoc CSS files; TanStack Query for data; relative
  fetch URLs. Dark and light follow the OS with a toggle.
- Every number keeps its source, licence and date. A failed refresh is recorded and shown, never hidden
  behind stale figures.
- Keys never appear in UI, logs or responses; forms show `*_set` and `*_hint` only.
- Free models are costed at a stand-in price so "free" alone doesn't top the value ranking.
- Status 0.2.0, pre-1.0: UI and most of the API settled; schema and some response shapes may change.
- Terminology: value index, composite score, $/task, blended $/1M, usage profile, preset, guardrails,
  adopt, open-read, management key.

## Brand Commitments

- Name: Vibonomics. Existing mark component: `frontend/src/components/VibonomicsMark.tsx`.
- Voice: plain, precise, digits rather than number words. The README's dry, understated jokes stay in docs
  and in quiet moments of the UI (empty states, notes); task controls, errors and warnings are dry and
  literal.
- Licence AGPL-3.0; public repository at github.com/wulfftech/vibonomics.

## Evidence on Hand

- README screenshots in `docs/screenshots/` (models, preset preview, scores, config, benchmarks settings),
  taken from a fresh instance with no keys and public data only.
- Detailed behaviour docs: `docs/openrouter-presets.md`, `docs/subscriptions.md`.
- No testimonials, user counts, press or benchmarks of Vibonomics itself exist; do not invent any.
  Artificial Analysis data must never be shown in shipped assets or screenshots.

## Product Principles

1. **Show the division, and its inputs.** A value is only trusted when its price, score sources and dates
   are one step away.
2. **Honest about gaps.** Missing, stale, low-coverage or failed data is labelled, not smoothed over.
3. **Preview before write.** Anything that changes an external account shows the exact change and its
   checks first, and leaves untouched what it doesn't own.
4. **Two audiences, one screen.** The reader sees everything readable; the operator's controls are
   present for both, enabled only where authorised.
5. **Stable under churn.** Prices and rankings move daily; the interface favours steady decisions (switch
   margins, sourced history) over chasing every tick.

## Accessibility & Inclusion

Text and semantic colours must clear WCAG AA in both light and dark schemes; coloured text goes through
`tone()` in `frontend/src/lib/tone.ts`.
