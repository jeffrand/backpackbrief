# BackpackBrief — Product & Technical Specification (V1)

## 1. Product Vision & Goals

**BackpackBrief** is a zero-app school and youth sports schedule & newsletter parser for busy families. Parents never need to check another portal or install a separate app: they forward messy PTA newsletters, PDF flyers, coach emails, sports `.ics`/`webcal://` feeds, and team-chat screenshots to their unique family forwarding address (e.g. `miller-family@in.backpackbrief.app`). BackpackBrief extracts structured events and action items with verbatim source citations and delivers:

1. **Instant RFC 5545 `METHOD:REQUEST` / `METHOD:CANCEL` calendar invites** directly to both parents' existing calendars (Apple Calendar, Google Calendar, Outlook) with stable `UID` and `SEQUENCE` bumping for updates/rainouts.
2. **A concise 7:00 AM Action-Day Brief** via SMS and email listing only today's concrete actions ("Bring $10 field trip slip", "Wear green for Spirit Day") and last-minute schedule changes.
3. **Shared Classroom & Team Feeds** with a 15-second public `./join/:slug` onboarding link so one parent/coach can broadcast updates to 20+ families.

Pricing: **$6/mo or $49/yr per household**, 7-day free trial, unlimited shared feeds.

---

## 2. Four-Stage Living Plan

| Stage | Scope | Status |
|---|---|---|
| **Stage 1** | Foundation, Auth, Subpath Routing & Household Onboarding (`plan-backpackbrief-zero-app-schoo-cd5d`) | **Shipped** |
| **Stage 2** | Universal Ingestion Pipes (Email/PDF, `.ics`/webcal poller + rainout diffing, Flyer/Chat capture) & 1-Tap Review Queue (`universal-ingestion-pipes-1-ab58`) | **Shipped** |
| **Stage 3** | RFC 5545 `METHOD:REQUEST`/`METHOD:CANCEL` Engine, Parent Dispatch Log & 7:00 AM Action Brief (`rfc-5545-invites-parent-1106`) | **Shipped** |
| **Stage 4** | Shared Classroom/Team Feeds (`./join/:slug`), Stripe + Sandbox Billing & Full E2E Polish (`shared-team-class-feeds-5401`) | **Shipped (V1 Complete)** |

Stage 1 establishes the full relational schema, auth/session contract, subpath routing contract, single-process Express + Vite runtime, seeded Miller Family week demo, and the 2-minute household onboarding & management experience so Stages 2–4 plug in cleanly without schema churn or routing rewrites.

---

## 3. Architecture & Runtime Decisions

### 3.1 Stack & Single-Process Production Preview
- **Backend:** Node.js (v22+/v23+) + Express (ESM) serving both `/api/*` endpoints and the built frontend static bundle (`dist/client`) from a single server bound to `127.0.0.1:$PORT`.
- **Database:** Embedded SQLite via Node's built-in `node:sqlite` (`DatabaseSync`), persisted to `data/backpackbrief.sqlite` (configurable via `DB_PATH`, supports `:memory:` for tests). Zero external database dependencies.
- **Frontend:** Vite + React 19 + TypeScript, styled with clean responsive CSS (crisp desktop `1440x900` and zero-overflow mobile `390x844`).
- **Orchestrator Preview:** `.orchestrator/preview.json` launches the single Express server (`node server/index.mjs`) on `127.0.0.1:{port}` serving the built Vite bundle + API with sub-second startup. All synchronous HTTP requests stay well under 30s.

### 3.2 Reverse-Proxy Subpath Contract (`/preview/backpackbrief/`)
BackpackBrief must work identically on:
- Direct localhost: `http://127.0.0.1:<port>/`
- Mission Control reverse proxy subpath: `http://127.0.0.1:8765/preview/backpackbrief/`

To guarantee this across shallow and deep routes (e.g., `/onboarding`, `/household`, `/join/:slug`, `/preview/backpackbrief/join/:slug`):
1. **Vite relative base:** `vite.config.ts` sets `base: './'` so `index.html` emits relative `./assets/...` references.
2. **Express subpath-resilient static & API routing:**
   - Optional mount prefix normalization strips `/preview/backpackbrief` if forwarded unstripped by a proxy.
   - Asset middleware serves `/assets/*` AND nested `*/assets/*` from `dist/client/assets` so hard refreshes on deep routes (`/preview/backpackbrief/join/:slug`) resolve `./assets/...` cleanly.
   - SPA fallback serves `dist/client/index.html` for non-API HTML navigation routes.
3. **Client dynamic base-path helper (`client/src/lib/routing.ts`):**
   - Strips known SPA route suffixes (`/login`, `/signup`, `/onboarding`, `/household`, `/inbox`, `/review`, `/dispatches`, `/brief`, `/feeds`, `/billing`, `/join/:slug`) from `window.location.pathname` to compute the exact mount prefix (`""` or `"/preview/backpackbrief"`).
   - Resolves every API URL relative to the app mount root via `./api/...` (never hardcoded root-only `/api/...`).
   - Resolves every internal SPA link and `history.pushState` target relative to the detected mount prefix.

### 3.3 Preview-Safe Session & Auth Contract
Mission Control's reverse proxy strips `Cookie` and `Authorization` headers. Therefore:
- Sessions are opaque 256-bit random tokens persisted in the SQLite `sessions` table.
- The server resolves authentication in priority order:
  1. `X-Session-Token` header (primary for reverse-proxy preview & SPA calls)
  2. `bb_session` `HttpOnly` cookie (`SameSite=Lax`, set on login/signup/demo for localhost)
  3. `Authorization: Bearer <token>` (convenience fallback)
- The frontend persists the session token in `localStorage` (`bb_session_token`) and sends `X-Session-Token` on every API request.
- Passwords are hashed with Node `crypto.scryptSync` + per-user random salt and verified with `crypto.timingSafeEqual`.
- On first load without a stored session, the app automatically initializes a preview session for the seeded **Miller Family** demo household (or lets the user sign up / log in as a new household immediately).

---

## 4. Relational Schema (`server/db/schema.mjs`)

All V1 tables are provisioned in Stage 1 with foreign keys enabled (`PRAGMA foreign_keys = ON`):

- **`households`**: `id`, `name`, `forwarding_local_part` (UNIQUE), `forwarding_email` (UNIQUE, `<local>@in.backpackbrief.app`), `timezone`, `brief_time` (`07:00`), `onboarding_completed`, `onboarding_step`, `is_demo`, `created_at`, `updated_at`
- **`users`**: `id`, `household_id` (FK), `email` (UNIQUE), `password_hash`, `full_name`, `role`, `created_at`
- **`sessions`**: `token` (PK), `user_id` (FK), `household_id` (FK), `expires_at`, `created_at`
- **`parents`**: `id`, `household_id` (FK), `slot` (1 or 2), `name`, `email`, `phone`, `receive_invites`, `receive_brief_sms`, `receive_brief_email`, `created_at`, `updated_at`
- **`kids`**: `id`, `household_id` (FK), `name`, `grade_or_age`, `school_name`, `color_hex`, `created_at`, `updated_at`
- **`activities`**: `id`, `household_id` (FK), `kid_id` (FK, nullable), `name`, `category` (`school` | `sports` | `music` | `other`), `organization`, `feed_url`, `feed_last_synced_at`, `created_at`, `updated_at`
- **`ingestion_items`** *(Stage 2 writer, seeded in Stage 1)*: `id`, `household_id`, `shared_feed_id`, `pipe_type` (`email` | `pdf` | `ics_feed` | `flyer`), `source_label`, `sender`, `subject`, `raw_content`, `file_name`, `parse_status`, `parser_mode`, `created_at`
- **`extracted_events`** *(Stage 2/3 writer, seeded in Stage 1)*: `id`, `household_id`, `ingestion_item_id`, `shared_feed_id`, `kid_id`, `activity_id`, `ics_uid`, `ics_sequence`, `ics_method` (`REQUEST` | `CANCEL`), `title`, `event_type` (`event` | `action_item` | `change_alert`), `start_at`, `end_at`, `all_day`, `location`, `action_required`, `description`, `source_quote`, `confidence`, `review_status` (`confirmed` | `pending_review` | `dismissed`), `diff_summary`, `created_at`, `updated_at`
- **`calendar_dispatches`** *(Stage 3 writer, seeded in Stage 1)*: `id`, `household_id`, `event_id`, `parent_id`, `recipient_email`, `recipient_phone`, `channel` (`ics_email` | `brief_email` | `brief_sms`), `ics_method`, `ics_sequence`, `delivery_mode` (`sandbox` | `smtp` | `resend` | `twilio`), `status`, `subject`, `payload_preview`, `ics_content`, `created_at`
- **`shared_feeds`** *(Stage 4 writer, seeded in Stage 1)*: `id`, `owner_household_id`, `slug` (UNIQUE), `name`, `category`, `organization`, `forwarding_email`, `organizer_name`, `auto_dispatch_threshold` (default 85), `member_count`, `created_at`, `updated_at`
- **`shared_feed_subscriptions`** *(Stage 4 writer, seeded in Stage 1)*: `id`, `shared_feed_id`, `household_id`, `parent_name`, `parent_email`, `parent_phone`, `kid_name`, `created_at`
- **`subscriptions`** *(Stage 4 writer, seeded in Stage 1)*: `id`, `household_id` (UNIQUE), `plan_tier` (`trial` | `monthly` | `annual` | `canceled`), `status` (`trialing` | `active` | `canceled`), `price_cents`, `billing_interval`, `trial_ends_at`, `current_period_end`, `provider_mode` (`sandbox` | `stripe`), `stripe_customer_id`, `stripe_subscription_id`, `created_at`, `updated_at`

---

## 5. Seeded Demo Family Data (Stage 1)

Fresh databases are automatically seeded (idempotently) with the **Miller Family** demo workspace:
- **Account:** `demo@backpackbrief.app` / `demo1234`
- **Forwarding Address:** `miller-family@in.backpackbrief.app`
- **Parents:** Sarah Miller (`sarah.miller@example.com`, `(555) 234-8910`) & David Miller (`david.miller@example.com`, `(555) 234-8911`)
- **Kids & Activities:**
  - **Maya Miller** (3rd Grade, Oakridge Elementary) — Ms. Carter's 3rd Grade (`school`), U10 Wildcats Soccer (`sports`)
  - **Leo Miller** (5th Grade, Oakridge Elementary) — Oakridge 5th Grade (`school`), Little League Athletics (`sports`), Piano Lessons (`music`)
- **Current Week Schedule:** Dynamically anchored to the active week so events, action items ("Bring $10 permission slip & sack lunch", "Wear green for Spirit Day", "Bring white + navy jerseys"), pending review items (<85% confidence / rainout change), sandbox dispatch logs, and 2 shared feeds (`ms-carter-3rd-grade`, `u10-wildcats-soccer`) look realistic on any date.

---

## 6. Stage 1 API Surface

- `GET ./api/health` — Server + SQLite readiness check.
- `POST ./api/auth/signup` — Create user + household (auto-generating a unique `@in.backpackbrief.app` forwarding address + trial subscription + owner parent slot 1), return `{ token, user, household }`.
- `POST ./api/auth/login` — Authenticate email/password, return `{ token, user, household }`.
- `POST ./api/auth/demo` — Issue a session token for the seeded Miller Family demo workspace.
- `POST ./api/auth/logout` — Revoke current session token and clear cookie.
- `GET ./api/auth/me` — Return active user, household, parents, kids, activities, subscription, and dashboard counts.
- `GET ./api/household/dashboard` — Return full household profile, parents, kids, activities, current week's events, pending review preview, dispatch summary, and shared feeds summary.
- `PATCH ./api/household` — Update household name, forwarding address (with uniqueness & slug validation), timezone, brief time, and onboarding step/completion state.
- `POST ./api/household/forwarding-address/regenerate` — Generate a fresh unique forwarding address suggestion/assignment.
- `PUT ./api/household/parents` — Upsert Parent 1 & Parent 2 contact details and invite/brief preferences.
- `POST ./api/household/kids` / `PATCH ./api/household/kids/:id` / `DELETE ./api/household/kids/:id` — Manage kids.
- `POST ./api/household/activities` / `PATCH ./api/household/activities/:id` / `DELETE ./api/household/activities/:id` — Manage activities (including optional `.ics`/`webcal://` feed URLs for Stage 2).
- `POST ./api/household/onboarding/complete` — Atomically save onboarding step data and mark `onboarding_completed = 1`.

---

## 7. Planned Future-Stage Contracts (Not Implemented in Stage 1)

- **Stage 2 (Ingestion & Review Queue):** Deterministic local parsers (+ optional `OPENAI_API_KEY`/`ANTHROPIC_API_KEY` upgrade) for `POST ./api/ingest/email` (paste + PDF upload), `.ics`/`webcal://` poller + rainout simulator, `POST ./api/ingest/flyer`, and `<85%` confidence 1-tap review queue with verbatim highlighted source quotes.
- **Stage 3 (RFC 5545 & 7:00 AM Brief):** RFC 5545 `METHOD:REQUEST`/`METHOD:CANCEL` generator with `UID` + `SEQUENCE` bumping, `GET ./api/events/:id/invite.ics`, Parent Dispatch Log (Sandbox default + SMTP/Resend/Twilio env support), and interactive 7:00 AM Action-Day Brief generator & simulator.
- **Stage 4 (Shared Feeds & Billing):** Public `./join/:slug` 15-second parent onboarding, organizer review gating for `<85%` / rainout diffs, Stripe Checkout + Billing Sandbox ($6/mo, $49/yr, 7-day trial), and full multi-stage E2E polish.

---

## 8. Verification Plan (Stage 1)

- **Unit & API Integration Tests (Node built-in test runner `node --test`):**
  - Schema initialization & idempotent Miller Family seeding
  - Password hashing, signup, duplicate-email rejection, login, logout, and `X-Session-Token` vs cookie auth
  - Onboarding persistence (forwarding address uniqueness & regeneration, both parents, kids & activities CRUD, completion state)
  - Subpath routing middleware & client `detectBasePath` / `resolveApiUrl` / `toAppHref` unit tests across `/`, `/onboarding`, `/join/:slug`, `/preview/backpackbrief/`, and `/preview/backpackbrief/join/:slug`
- **Playwright E2E Verification:**
  - Direct localhost (`127.0.0.1:<port>/`) AND simulated reverse-proxy subpath (`/preview/backpackbrief/` with `Cookie` and `Authorization` stripped!)
  - Desktop (`1440x900`) and Mobile (`390x844`, asserting zero horizontal overflow)
  - Full signup -> 3-step 2-minute onboarding wizard -> reload persistence -> dashboard & Miller Family demo verification.
