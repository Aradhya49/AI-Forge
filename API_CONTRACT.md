# AI-Forge API Contract

Status: **Phase 1A contract, implemented by the Phase 2A backend** (`backend/`), with the additions and clarifications listed under "Phase 2A notes". Not yet exercised end-to-end against the real frontend or a real MongoDB; see DEVELOPMENT_STATUS.md.

- Base URL: `NEXT_PUBLIC_API_URL`, default `http://localhost:5000/api`
- Format: JSON. Dates are ISO 8601 strings. IDs are strings (MongoDB ObjectId as hex string).
- Authentication: `Authorization: Bearer <JWT>` on every endpoint except those marked public.
- CORS: the backend allows the frontend origin(s) in `FRONTEND_URL` (default `http://localhost:3000`) and the `Authorization` and `Content-Type` headers; methods GET, POST, PATCH, PUT, DELETE, OPTIONS.

## Response envelope

Success:

```json
{ "success": true, "data": { } }
```

Failure:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable summary",
    "details": { "email": ["Email is already registered"] }
  }
}
```

`details` is optional and maps field names to arrays of messages (used to show field errors in forms). For a request that is invalid as a whole (e.g. an empty PATCH) the key is `_form`.

| HTTP | code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Malformed JSON body; wrongly formatted value |
| 401 | `UNAUTHORIZED` | Missing, invalid or expired token; wrong credentials |
| 403 | `FORBIDDEN` | Authenticated but not allowed |
| 404 | `NOT_FOUND` | Resource or route missing (also an invalid project id) |
| 409 | `CONFLICT` | Duplicate, e.g. email already registered |
| 413 | `PAYLOAD_TOO_LARGE` | Body over 100 kb |
| 422 | `VALIDATION_ERROR` | Invalid input (with `details`) |
| 429 | `RATE_LIMITED` | Too many requests to a public auth endpoint |
| 500 | `INTERNAL_ERROR` | Unexpected failure |
| 502 / 503 | `LLM_*` | AI provider problem raised synchronously (see Phase 3A). `LLM_NOT_CONFIGURED` is 503 |
| 503 | `SERVICE_UNAVAILABLE` | Database unreachable |

The client treats any `401` on an authenticated request as "session ended" and signs the user out. A failed login is a 401 on an unauthenticated request (`auth: false`) and does not trigger sign-out.

## Types

```ts
type UserRole = "admin" | "project_manager" | "developer" | "tester" | "viewer";

interface User {
  id: string; name: string; email: string; role: UserRole;
  createdAt: string; updatedAt?: string;
}

type SdlcMethodology = "agile_scrum" | "waterfall" | "v_model" | "spiral" | "iterative" | "incremental" | "hybrid";
type ProjectStatus = "planning" | "active" | "on_hold" | "completed" | "archived";

interface Project {
  id: string; name: string; description: string;
  methodology: SdlcMethodology; status: ProjectStatus;
  ownerId: string; memberIds: string[];
  currentPhase?: string;        // omitted when unset
  createdAt: string; updatedAt: string;
}

// Added in Phase 2A (frontend types still to be added, see FRONTEND_CHANGES.md)
interface DashboardStats {
  totalProjects: number;
  activeProjects: number;
  byStatus: Record<ProjectStatus, number>;          // every key present, zero-filled
  byMethodology: Record<SdlcMethodology, number>;   // every key present, zero-filled
  methodologiesInUse: SdlcMethodology[];            // count > 0, most used first
}
interface DashboardResponse {
  projects: Project[];          // up to 5 most recently updated
  approvals: PendingApproval[]; // Phase 3A: requirements drafts awaiting review; [] when none
  activity: AgentActivityItem[];// Phase 3A: latest real agent executions (max 8); [] when none
  stats: DashboardStats;
}
```

Never return password hashes or reset tokens. The `User` object contains no secret fields.

## Authentication endpoints

### POST /auth/register (public, rate limited)

Request: `{ "name": string (2-100), "email": string, "password": string (8-72 bytes, at least one letter and one number) }`

Response `201`: `{ "success": true, "data": { "token": string, "user": User } }`

Errors: `422 VALIDATION_ERROR` (with `details`), `409 CONFLICT` if the email exists (case-insensitive). Email is trimmed and lower-cased. The role is always `developer`; a `role` in the body is ignored.

### POST /auth/login (public, rate limited)

Request: `{ "email": string, "password": string }`

Response `200`: `{ "success": true, "data": { "token": string, "user": User } }`

Errors: `422` for missing or malformed fields; `401 UNAUTHORIZED` with the identical message `Invalid email or password.` for wrong password and unknown email.

### POST /auth/forgot-password (public, rate limited)

Request: `{ "email": string }`

Response `200` for any well-formed email, whether or not the account exists, with an identical body: `{ "success": true, "data": { "message": string } }`. A malformed email gives `422`.

The message text is `"If an account exists, a password reset request has been recorded. Email delivery is not configured on this server yet, so no email was sent."` (changed from the Phase 1A sample text because that text claimed an email was sent). The frontend should display the returned message rather than hardcoding its own claim.

The reset completion endpoint (`POST /auth/reset-password` with `{ token, password }`) and its page are **not implemented yet**.

### GET /auth/me

Response `200`: `{ "success": true, "data": User }`. Errors: `401`.

## Dashboard (requires auth)

### GET /dashboard

Response `200`: `{ "success": true, "data": DashboardResponse }`, computed from the authenticated user's own projects (owned or member). Not previously in this contract; added in Phase 2A because the Phase 1A frontend assembled the dashboard from demo data.

## Project endpoints (all require auth)

### GET /projects

Query: `page` (default 1), `pageSize` (default 20, max 100), `status` (optional). Invalid values give `422`.

Response `200`: `{ "success": true, "data": { "items": Project[], "page": number, "pageSize": number, "total": number } }`

Returns only projects the user owns or is a member of, newest first.

### POST /projects

Request: `{ "name": string (2-120), "description"?: string (max 2000), "methodology": SdlcMethodology }`

Response `201`: `{ "success": true, "data": Project }`. The owner is the authenticated user; initial status is `planning`; `memberIds` is `[]`.

### GET /projects/:id

Response `200`: `{ "success": true, "data": Project }`. Errors: `404` (missing or malformed id), `403` (exists but the user is not owner, member or admin).

### PATCH /projects/:id

Request: any non-empty subset of `{ name, description, methodology, status }`; other fields are ignored. Response `200`: updated `Project`. Owner or admin only (members get `403`). Empty or invalid input gives `422`.

### DELETE /projects/:id

Response `200`: `{ "success": true, "data": { "id": string } }`. Owner or admin only.

## Phase 2A notes (decisions and discrepancies)

1. **Dashboard endpoint** did not exist in the contract or `api-client.ts`; `GET /dashboard` was added (above).
2. **Forgot-password message** changed so the API never claims an email was sent (no mailer yet).
3. **Validation status:** the contract allowed 400 or 422. Field validation uses 422; unparseable JSON uses 400.
4. **New error codes** `RATE_LIMITED`, `PAYLOAD_TOO_LARGE`, `SERVICE_UNAVAILABLE`. The client falls back to the message text for codes it does not know.
5. **Admin access:** users with role `admin` can read, update and delete any project. Admins can only be created by editing the database; no API grants roles.
6. **Project members** can read a project but not modify or delete it. No endpoint manages `memberIds` yet.

## Workflow endpoints (implemented in Phase 2B; documented here in Phase 3A because agents depend on them)

- `GET /projects/:id/workflow` returns the workflow (`{ methodology, cycle, revision, phases[], history[] }`) or `null` if not initialized. Phase: `{ id, name, gate, dependsOn[], status: "pending"|"active"|"awaiting_approval"|"completed" }`.
- `POST /projects/:id/workflow` (owner/admin) with `{ action, phaseId?, revision?, custom? }`; `action` is `initialize`, `start`, `complete`, `approve`, `reject` or `next_cycle`. `409` on invalid transitions or a stale `revision`.

## Phase 3A: AI agents and requirements (all require auth)

Added in Phase 3A. Mutations (run, edit, approve) are owner/admin only; members and the owner/admin can read. Archived projects reject mutations with `409`.

```ts
type ExecutionStatus = "running" | "completed" | "failed";
type RequirementSetStatus = "draft" | "approved" | "superseded";

interface AgentExecution {
  id: string; projectId: string; agentType: string;          // "requirements_analysis"
  phaseId: string; phaseName: string; cycle: number; methodology: string;
  status: ExecutionStatus;
  input: { description: string; additionalInput: string };
  output: { requirementSetVersion: number; requirementSetId: string; status: "draft"; counts: Record<string, number> } | null;
  error: { code: string; message: string } | null;           // set when status = "failed"
  startedBy: string; provider?: string; model?: string;
  startedAt: string; completedAt?: string; durationMs: number | null;
}

// Every item has a server-assigned stable id; ids are never reused for another item in later versions.
interface RequirementsContent {
  summary: string;
  objectives: { id: string; text: string }[];                                   // OBJ-001
  functionalRequirements: { id: string; title: string; description: string; priority: Priority; rationale?: string }[]; // FR-001
  nonFunctionalRequirements: { id: string; category: string; description: string; priority: Priority; metric?: string }[]; // NFR-001
  userStories: { id: string; role: string; goal: string; benefit: string; priority: Priority; requirementIds: string[] }[]; // US-001
  acceptanceCriteria: { id: string; targetId: string; given: string; when: string; then: string }[];  // AC-001, targetId = FR/NFR/US id
  assumptions: { id: string; text: string }[];                                  // AS-001
  constraints: { id: string; text: string }[];                                  // CN-001
  risks: { id: string; description: string; likelihood: Level; impact: Level; mitigation?: string; relatedIds: string[] }[]; // RK-001
  ambiguities: { id: string; text: string; relatedIds: string[] }[];           // AM-001
  clarificationQuestions: { id: string; question: string; relatedIds: string[] }[]; // Q-001
}
type Priority = "must" | "should" | "could" | "wont";   // MoSCoW suggested priorities
type Level = "low" | "medium" | "high";

interface RequirementSet {      // one IMMUTABLE version
  id: string; projectId: string; version: number; parentVersion: number | null;
  status: RequirementSetStatus;  // AI output and edits are always created as "draft"
  source: "ai" | "user_edit"; executionId: string | null; phaseId?: string; cycle?: number; methodology?: string;
  note: string; createdByName: string; createdAt: string; approvedByName?: string; approvedAt?: string;
  contentHash: string; provider?: string; model?: string;
  counts: Record<string, number>; content: RequirementsContent;
}
```

### GET /agents

Response `200`: `{ agents: { type, label, description, promptVersion }[], llm: { provider, model, configured } }`. Never contains the API key.

### POST /projects/:id/agent-executions

Request: `{ "agentType": "requirements_analysis", "phaseId": string, "input"?: { "description"?: string (max 5000), "additionalInput"?: string (max 5000) } }`. `description` defaults to the project description (at least 10 characters are required from one of the two).

Response **`202`** with the `AgentExecution` in status `running`. The LLM work continues in the background; poll `GET .../agent-executions/:executionId` until `completed` or `failed`. On success a new **draft** `RequirementSet` version exists; on failure nothing is saved and `error` explains why.

Errors: `401`; `403` (not owner/admin); `404` project or phase; `409` workflow not initialized / phase not `active` / archived project / **a run for the same project, agent, phase and cycle is already running**; `422` unknown `agentType`, phase not requirements-related (Requirements, Product backlog, Objectives, Initial requirements, Scope and priorities, or custom names containing *requirement*, *backlog*, *objective*), invalid input; `503 LLM_NOT_CONFIGURED` (no `GROQ_API_KEY`; no record is created).

Failure codes stored in `execution.error.code`: `LLM_TIMEOUT`, `LLM_NETWORK`, `LLM_AUTH`, `LLM_RATE_LIMITED`, `LLM_PROVIDER_ERROR`, `LLM_EMPTY_RESPONSE`, `LLM_TRUNCATED`, `LLM_INVALID_JSON`, `LLM_SCHEMA_INVALID` (output failed validation even after one automatic repair attempt), `AGENT_INTERRUPTED` (server stopped mid-run), `AGENT_FAILED`. The service never substitutes mock output.

### GET /projects/:id/agent-executions

Query: `agentType?`, `limit?` (default 20, max 100). Response `200`: `{ items: AgentExecution[] }`, newest first.

### GET /projects/:id/agent-executions/:executionId

Response `200`: `AgentExecution`. `404` if the execution does not belong to that project.

### GET /projects/:id/requirements

Response `200`: `{ latest: RequirementSet | null, approved: RequirementSetSummary | null, versions: RequirementSetSummary[] }` (summaries omit `content`; versions newest first). `approved` is the newest approved version and may be older than `latest`.

### GET /projects/:id/requirements/versions/:version

Response `200`: `RequirementSet`. `404` for an unknown or malformed version.

### PUT /projects/:id/requirements

Human edit. Request: `{ "baseVersion": number, "content": RequirementsContent, "note"?: string (max 500) }`. Existing item `id`s must be kept; items without an `id` are new and get the next id; unknown ids and references to missing items are rejected. Response **`201`**: the new `RequirementSet` (next version, `status: "draft"`, `source: "user_edit"`). Errors: `409` `baseVersion` is not the latest (or nothing generated yet); `422` with `details.content: string[]` (validation messages, or "No changes to save.").

### POST /projects/:id/requirements/versions/:version/approve

Human approval of a **draft** (the latest version). Response `200`: the approved `RequirementSet` (`approvedByName`, `approvedAt`); any previously approved version becomes `superseded`. `409` if the version is already approved or superseded. Approval does not change the SDLC workflow gate; gates are still approved in the SDLC Workspace.

Versioning rules: every AI run or edit creates a new immutable version; older drafts become `superseded`; the approved version stays approved until a newer version is approved.

## Not yet specified

Knowledge base, artifact graph, change impact, consistency, ML, testing, security, DevOps and evaluation endpoints; password reset completion. Define them in the phase that builds each module and append them here.
