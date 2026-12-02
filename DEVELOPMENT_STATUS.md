# AI-Forge Development Status

Last updated: **Phase 3A delivered** (AI agent foundation + Requirements Analysis Agent). Self-contained; read PROJECT_CONTEXT.md for the vision and API_CONTRACT.md for the API. Earlier phases are preserved below.

## Phase 3A: AI agent foundation and Requirements Analysis Agent

### Implemented

- **LLM service** (`backend/src/services/llm/`): Groq via built-in `fetch`; model, base URL, timeout, max tokens and temperature from env; key only from `GROQ_API_KEY` (never returned by any endpoint); request timeout with `AbortController`; HTTP status mapping to clear error codes (auth, rate limit, provider error, empty/truncated response, network, timeout); JSON extraction (handles fenced output); caller-supplied schema validation with **one automatic repair retry**; no mock fallback.
- **Agent foundation**: `BaseAgent` contract, registry, context builder with RAG and orchestration seams (empty for now), execution service, `AgentExecution` model (project, agent type, phase, cycle, status, input, output, error, timestamps, duration, provider/model, prompt version, reserved orchestration fields). Ownership enforced (owner/admin run, edit, approve; members read). Duplicate concurrent runs rejected with 409 (explicit check + partial unique index). Stale `running` records from a crashed server are failed automatically.
- **Requirements Analysis Agent**: uses the project's methodology and current workflow phase; runs only in a requirements-related, **active** phase; produces objectives, functional and non-functional requirements, user stories, acceptance criteria, assumptions, constraints, risks, ambiguities, clarification questions and MoSCoW priorities. Output is validated and server-numbered (FR-001, NFR-001, US-001, AC-001, ...; ids continue across versions and are never reused). Stored as immutable `RequirementSet` versions, always `draft`; people can edit (new version) and approve explicitly.
- **Frontend**: functional AI Agent Studio (`/agent-studio`): provider-status banner, project and phase selection, editable description and extra input, run with polling, loading/success/failure/empty states, version selector, read-only viewer, full editor, approve button, run history. SDLC Workspace shows a "Requirements agent" shortcut and the latest requirements status on requirements phases. Dashboard shows real agent activity (including failed runs) and pending approvals (draft requirements) when they exist, empty states otherwise. Existing design, themes and navigation preserved.
- Docs: API_CONTRACT.md (Phase 3A and workflow sections), PROJECT_CONTEXT.md (agent architecture), this file, `backend/README.md`, `backend/.env.example`.

### Verification actually performed (Phase 3A)

Sandbox: Node 22.23.5. No MongoDB server and no Groq access were available.

- `backend`: `npm install` OK. `npm test`: **68 tests, 51 passed, 0 failed, 17 skipped.** The 17 skipped are the MongoDB-only suites (`integration.test.js`: 15, `agent-mongo.integration.test.js`: 2) that need `MONGODB_TEST_URI`. The 51 passed are the previous 19 plus 32 new:
  - `tests/agent-llm-schema.test.js` (13): Groq provider request shape, missing key, timeout, 401/429/5xx/network/empty/truncated mapping, no key leakage; `generateJson` parsing, repair retry, persistent failure, provider errors propagate; requirements validation (id renumbering, counters, references, enums, rejections, edit-mode id rules).
  - `tests/agent-api.test.js` (19): HTTP tests of the real Express app with in-memory storage and a fake LLM provider: auth required on all endpoints; ownership (stranger 403, member read-only, admin allowed); cross-project execution leak 404; input/phase/workflow validation; missing provider 503 with no record; successful run creating a draft; prompt content; concurrent duplicate 409; stale-run recovery; provider failure and invalid-output handling (nothing saved); repair success; error sanitising; edit/versioning/approval rules; real dashboard activity and approvals.
- `frontend`: `npx tsc --noEmit` clean; `npx next lint` no warnings or errors; `npx next build` succeeded (20 static pages, `/agent-studio` included).
- Browser smoke test (Playwright/Chromium) of the real built UI against the real Express app with in-memory storage and a canned LLM response: dashboard empty state, SDLC Workspace shortcut, run with loading state, draft view, edit and save, server validation error display, approve, dashboard activity, dark mode and 390 px mobile layout without horizontal overflow, no unexpected console errors. This harness is **not** part of the delivered project.

### NOT verified (important)

- **No real Groq call has ever been made.** Request format follows Groq's documented OpenAI-compatible API; real-model output quality, latency, rate limits, and the default model name `llama-3.3-70b-versatile` still being available on your account are unverified. If Groq returns a model error, change `GROQ_MODEL` in `backend/.env`.
- **No real MongoDB.** Index creation (including the partial unique index), the aggregation for dashboard approvals, unique-version races and Mongoose casting are unexecuted. Run `tests/agent-mongo.integration.test.js` and the manual steps in `backend/README.md`.
- The Phase 2A/2B MongoDB-dependent flows remain unverified, as before.
- No real multi-user concurrency or load testing; no accessibility audit; Windows commands were not run on Windows.

### Known limitations / decisions

- Agent runs are background tasks inside the API process (no job queue). A server restart mid-run leaves the run `running` until it is auto-failed as `AGENT_INTERRUPTED` on the next start attempt after the stale window (about 4 minutes with defaults).
- A regeneration creates a new draft version with new ids that continue after the highest existing id; it does not diff or merge with earlier requirements (change-impact analysis is later work).
- Approving requirements does not move the SDLC phase gate; the gate is approved separately in the SDLC Workspace.
- Only owner/admin can run/edit/approve; project members are read-only (no member-management API yet).
- Only the Groq provider is implemented. The agent cannot start while the workflow is uninitialized or the phase is not active (by design).
- Dashboard approvals list requirements drafts only (workflow-gate approvals are not included).
- The older copies of docs in `frontend/` are stale; the root files are authoritative.

### Not implemented (out of scope for 3A)

Other agents, orchestration, RAG/knowledge base, ML, traceability graph, change-impact analysis, consistency monitor, DevOps.

---

## Phase 2A: backend (previous phase)

### Implemented

- `backend/` Express 4 + Mongoose 8 app on port 5000, base path `/api`; layered as config / models / controllers / routes / middleware / services / utils.
- Auth: register, login, me, forgot-password; bcrypt (cost 12); HS256 JWT with expiry; user reloaded per request; generic login failures with a dummy-hash compare to even out timing; role always `developer`; no API can change roles.
- Projects: list (pagination, status filter), create, get, patch, delete; owner/member/admin checks; all seven methodology ids and five statuses; ObjectId validation (invalid id gives 404).
- Dashboard: `GET /api/dashboard` with real per-user stats (total, active, by status, by methodology, 5 recent projects); approvals and activity are empty arrays.
- Security: Helmet, CORS limited to `FRONTEND_URL`, auth rate limiting (429 envelope), 100 kb body limit, centralized error handler mapping Mongoose/Mongo errors to the contract envelope, safe logging (no bodies/tokens), env validation (JWT_SECRET >= 32 chars, fails fast).
- Forgot-password: generates a token and stores only its SHA-256 hash with a 1-hour expiry. **No email is sent** and the API says so. No reset-completion endpoint exists.
- Indexes: unique `users.email`; projects on `(ownerId, createdAt)`, `(memberIds, createdAt)`, `(ownerId, status)`.
- Docs: `backend/README.md` (PowerShell setup, Atlas, JWT secret, API tests, connectivity), updated API_CONTRACT.md and PROJECT_CONTEXT.md, FRONTEND_CHANGES.md.

### Discrepancies found between the docs and the frontend (see API_CONTRACT.md "Phase 2A notes")

1. No dashboard endpoint existed in the contract or `api-client.ts`; `GET /api/dashboard` was added. The frontend needs the small change in FRONTEND_CHANGES.md to use it.
2. Forgot-password response text changed so it does not claim an email was sent.
3. Validation errors use 422 (contract allowed 400/422); malformed JSON uses 400.
4. Extra error codes: `RATE_LIMITED`, `PAYLOAD_TOO_LARGE`, `SERVICE_UNAVAILABLE`.

`auth-context.tsx`, `api-client.ts` and the type files were otherwise checked against the backend and need no changes for auth, session restore or projects.

### Verification actually performed (Phase 2A)

Run in a sandbox with Node 22.23.5 and npm 10.9.9:

- `npm install` succeeded (111 packages, 0 vulnerabilities reported by npm).
- `npm test`: **16 passed, 0 failed, 15 skipped.** The 16 tests in `tests/offline.test.js` run the real Express app over HTTP without a database: health, 404 envelope, 401 for missing / malformed / wrongly signed / expired / `alg=none` tokens on `/auth/me`, `/projects`, `/dashboard`, auth required on project writes, 422 field details for register / login / forgot-password, malformed JSON 400, CORS preflight (allowed origin, Authorization and Content-Type headers, PATCH/DELETE; disallowed origin refused), Helmet headers, validators (all 7 methodologies, status, pagination, role ignored, ObjectId), serializers (no secret fields), and Mongoose schema checks (enums, `select: false` secrets, unique email index).
- Startup checks: a missing/short `JWT_SECRET` exits with a clear message; an unreachable MongoDB URI exits with a clear error and the connection string/password is not printed.

### NOT verified (important)

- **No real MongoDB connection was made.** The sandbox could not download or install a MongoDB server (the download host was blocked and no package was available), so **MongoDB Atlas connectivity, index creation, registration/login persistence, project CRUD, pagination queries, data isolation and dashboard aggregation have never been executed.**
- `tests/integration.test.js` (15 tests) covers exactly those flows but was **never run** (shown as skipped). Run it once against a throwaway Atlas database: see backend/README.md "Tests". Expect that it may need small fixes, since it has not been executed.
- Not tested against the actual frontend in a browser (no frontend source beyond the attached files was available), no load or security testing, no Windows run (instructions are written for PowerShell but were not executed on Windows).
- `bcrypt@6` uses prebuilt binaries; if `npm install` fails on your machine, report the error.

### Not implemented (pending)

- Password reset completion endpoint and page, email delivery, email verification, refresh tokens, token revocation, account lockout.
- Project member management endpoints, project CRUD UI, profile/settings, notifications, search.
- Everything in later phases: AI service (FastAPI, LangGraph, RAG), ML, adaptive SDLC engine, artifact graph, change impact, consistency, testing/security/DevOps modules, evaluation.
- Docker/CI, Playwright/Jest frontend tests.

### Next steps for the person running this

1. `cd backend; npm install`, create `.env` (README), `npm start`; confirm "MongoDB connected."
2. Run the PowerShell registration/login tests from the README.
3. Run `npm test` with `MONGODB_TEST_URI` pointing at a throwaway `*_test` database.
4. Apply FRONTEND_CHANGES.md, set `NEXT_PUBLIC_REQUIRE_AUTH=true`, and try the UI end to end.

---

## Phase 1A: frontend (unchanged)

### Completed in Phase 1A (frontend only)

- Landing page: branding, platform introduction, capability list, supported methodologies, Get started button, an illustration of change propagation through linked artifacts (labelled as an illustration).
- Login, registration and forgot-password pages with client-side validation, accessible error messages, loading states and backend error handling.
- Dashboard: summary strip, recent projects, pending approvals, agent activity, quick actions. Skeleton loading, empty and error states exist. **All dashboard content is demo data** (`src/lib/demo-data.ts`), labelled "Sample data" in the UI (until FRONTEND_CHANGES.md is applied).
- Application shell: collapsible sidebar (state remembered in localStorage), mobile drawer, header, breadcrumbs, theme toggle (light, dark, system), user menu, skip-to-content link.
- Navigation for all 13 planned modules. The 12 unbuilt modules share one placeholder page (`ModulePlaceholder`) generated from `src/lib/navigation.ts`.
- Centralised API client (`NEXT_PUBLIC_API_URL`), TypeScript types for users and projects, authentication context for the JWT backend.

### Phase 1A verification (as reported in the earlier handover)

- `npx tsc --noEmit`, `npx next lint` and `npx next build` (Next.js 14.2.35, 20 static pages) passed; production-server smoke test of main routes returned 200 and an unknown path 404.
- Not performed then: visual review, accessibility audit, responsive testing, unit/e2e tests, testing against a real backend.

### Installed frontend versions (resolved by package-lock.json)

```
@radix-ui/react-dropdown-menu@2.2.1
@radix-ui/react-slot@1.5.0
@types/node@20.19.43
@types/react-dom@18.3.7
@types/react@18.3.32
autoprefixer@10.7.1
class-variance-authority@0.7.1
clsx@2.1.1
eslint-config-next@14.2.35
eslint@8.57.1
geist@1.9.2
lucide-react@0.462.0
next-themes@0.4.6
next@14.2.35
postcss@8.5.34
react-dom@18.3.1
react@18.3.1
tailwind-merge@2.6.2
tailwindcss@3.4.19
typescript@5.9.3
```

### Frontend folder structure

```
frontend/
  .env.example, .eslintrc.json, .gitignore, next.config.mjs, package.json, postcss.config.mjs
  src/app/(app)/[module]/page.tsx, (app)/dashboard/page.tsx, (app)/layout.tsx
  src/app/(auth)/forgot-password|login|register/page.tsx
  src/app/error.tsx, globals.css, layout.tsx, not-found.tsx, page.tsx
  src/components/auth/*, dashboard/*, landing/*, layout/*, shared/*, ui/*, providers.tsx
  src/context/auth-context.tsx
  src/hooks/use-dashboard-data.ts
  src/lib/api-client.ts, demo-data.ts, navigation.ts, utils.ts, validation.ts
  src/types/api.ts, dashboard.ts, index.ts, project.ts, user.ts
  tailwind.config.ts, tsconfig.json
```

### Frontend implementation decisions

1. Next.js 14.2 (App Router), React 18, Tailwind 3.4; shadcn/ui as a pattern with hand-written components on Radix primitives.
2. Fonts: Geist via the `geist` npm package (bundled locally).
3. Theme: `next-themes`, class strategy, HSL CSS variables in `globals.css` (restrained indigo primary).
4. Route groups: `(auth)` for public auth pages, `(app)` for pages inside the shell; `(app)/[module]/page.tsx` serves placeholder modules via `generateStaticParams` from the navigation config.
5. Preview mode: `NEXT_PUBLIC_REQUIRE_AUTH=false` makes the shell viewable without signing in; no credential is ever accepted locally. Set it to `true` with the backend.
6. JWT storage: localStorage under `aiforge.token` (prototype); an httpOnly cookie is the more secure production option.
7. Session handling: a stored token is validated with `GET /auth/me`; any 401 on an authenticated call signs the user out.
8. Open-redirect protection: `?next=` after login accepts only same-origin relative paths.
9. Demo data isolation: only `src/lib/demo-data.ts` and `src/hooks/use-dashboard-data.ts` know about sample data.
10. Landing illustration is a static SVG labelled as an illustration.

### Integration instructions

1. Backend: follow backend/README.md.
2. `.env.local` in `frontend/`: `NEXT_PUBLIC_API_URL=http://localhost:5000/api`, `NEXT_PUBLIC_REQUIRE_AUTH=true`.
3. Sign-in, registration, forgot-password and session restore already call `src/lib/api-client.ts`; no change needed.
4. Dashboard: apply FRONTEND_CHANGES.md.
5. To build a module: create `src/app/(app)/<slug>/page.tsx`, set `implemented: true` in `src/lib/navigation.ts`, add types in `src/types` and calls in `api-client.ts`; add the endpoints to API_CONTRACT.md.
6. Sidebar and breadcrumbs are driven by `src/lib/navigation.ts`; do not hardcode navigation elsewhere.
