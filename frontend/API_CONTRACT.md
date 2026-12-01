# AI-Forge API Contract (proposed, Phase 1A)

Status: **proposed**. The frontend (`src/lib/api-client.ts`) is written against this contract. The backend does not exist yet; implement it to match, or update this file and the client together.

- Base URL: `NEXT_PUBLIC_API_URL`, default `http://localhost:5000/api`
- Format: JSON. Dates are ISO 8601 strings. IDs are strings (MongoDB ObjectId as hex string).
- Authentication: `Authorization: Bearer <JWT>` on every endpoint except those marked public.
- CORS: the backend must allow the frontend origin (default `http://localhost:3000`) and the `Authorization` and `Content-Type` headers.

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

`details` is optional and maps field names to messages (used to show field errors in forms).

| HTTP | code | When |
|---|---|---|
| 400 / 422 | `VALIDATION_ERROR` | Invalid input |
| 401 | `UNAUTHORIZED` | Missing, invalid or expired token; wrong credentials |
| 403 | `FORBIDDEN` | Authenticated but not allowed |
| 404 | `NOT_FOUND` | Resource missing |
| 409 | `CONFLICT` | Duplicate, e.g. email already registered |
| 500 | `INTERNAL_ERROR` | Unexpected failure |

The client treats any `401` on an authenticated request as "session ended" and signs the user out.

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
  currentPhase?: string;
  createdAt: string; updatedAt: string;
}
```

Never return password hashes. The `User` object contains no secret fields.

## Authentication endpoints

### POST /auth/register (public)

Request: `{ "name": string (>=2), "email": string, "password": string (>=8, at least one letter and one number) }`

Response `201`: `{ "success": true, "data": { "token": string, "user": User } }`

Errors: `422 VALIDATION_ERROR` (with `details`), `409 CONFLICT` if the email exists. New users get role `developer` unless the backend decides otherwise; the client never sets the role.

### POST /auth/login (public)

Request: `{ "email": string, "password": string }`

Response `200`: `{ "success": true, "data": { "token": string, "user": User } }`

Errors: `401 UNAUTHORIZED` with a generic message (do not reveal whether the email exists).

### POST /auth/forgot-password (public)

Request: `{ "email": string }`

Response `200` **always**, whether or not the account exists: `{ "success": true, "data": { "message": "If an account exists, reset instructions have been sent." } }`

The reset completion endpoint (`POST /auth/reset-password` with `{ token, password }`) and its page are **not part of Phase 1A**.

### GET /auth/me

Response `200`: `{ "success": true, "data": User }`. Errors: `401`.

## Project endpoints (all require auth)

### GET /projects

Query: `page` (default 1), `pageSize` (default 20), `status` (optional).

Response `200`: `{ "success": true, "data": { "items": Project[], "page": number, "pageSize": number, "total": number } }`

Returns only projects the user owns or is a member of.

### POST /projects

Request: `{ "name": string, "description"?: string, "methodology": SdlcMethodology }`

Response `201`: `{ "success": true, "data": Project }`. The owner is the authenticated user; initial status is `planning`.

### GET /projects/:id

Response `200`: `{ "success": true, "data": Project }`. Errors: `404`, `403`.

### PATCH /projects/:id

Request: any subset of `{ name, description, methodology, status }`. Response `200`: updated `Project`.

### DELETE /projects/:id

Response `200`: `{ "success": true, "data": { "id": string } }`. Owner or admin only.

## Not yet specified

Dashboard approvals and agent activity (currently demo data on the frontend), knowledge base, artifact graph, change impact, consistency, ML, testing, security, DevOps and evaluation endpoints. Define them in the phase that builds each module and append them here.
