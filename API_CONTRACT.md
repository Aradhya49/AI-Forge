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
  approvals: PendingApproval[]; // always [] until the approvals module exists
  activity: AgentActivityItem[];// always [] until agents exist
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

## Not yet specified

Dashboard approvals and agent activity data, knowledge base, artifact graph, change impact, consistency, ML, testing, security, DevOps and evaluation endpoints; password reset completion. Define them in the phase that builds each module and append them here.
