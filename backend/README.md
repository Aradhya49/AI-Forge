# AI-Forge Backend (Phase 2A + 3A)

Express + MongoDB (Mongoose) API for AI-Forge: JWT authentication, project management and a dashboard endpoint. It implements the contract in `../API_CONTRACT.md` and is what `frontend/src/lib/api-client.ts` talks to.

- Runtime: Node.js 22 (>= 20 works), plain JavaScript (CommonJS), no build step
- Database: MongoDB Atlas via Mongoose 8
- Default URL: `http://localhost:5000/api`

## Layout

```
backend/
  src/
    config/       env.js (validated env), db.js (Atlas connection), constants.js (roles, methodologies, statuses)
    models/       User.js, Project.js, AgentExecution.js, RequirementSet.js
    controllers/  thin HTTP handlers (auth, project, dashboard)
    services/     business logic and DB access (auth, project, workflow, dashboard)
      llm/        reusable LLM service + Groq provider (Phase 3A)
      agents/     agent framework, execution service, requirements agent (Phase 3A)
    routes/       index.js (all routes under /api)
    middleware/   auth.js (JWT), rateLimit.js, errorHandler.js
    utils/        ApiError, asyncHandler, response envelopes, serializers, validators
    app.js        Express app factory (helmet, CORS, JSON, routes, errors)
    server.js     connects to MongoDB, then listens
  tests/          offline, workflow, agent-llm-schema, agent-api (no DB, mocked LLM); integration + agent-mongo.integration (need a real MongoDB)
```

## Setup (Windows PowerShell)

### 1. Install dependencies

```powershell
cd backend
npm install
```

### 2. Configure MongoDB Atlas

1. Sign in at https://cloud.mongodb.com and create a project and a free (M0) cluster.
2. **Database Access** > Add New Database User > choose password authentication. Give it "Read and write to any database" (or just the `aiforge` database). Avoid `@ : / ? # %` in the password, or URL-encode them.
3. **Network Access** > Add IP Address > "Add Current IP Address" (use `0.0.0.0/0` only for short-lived experiments).
4. **Database** > Connect > Drivers > copy the `mongodb+srv://...` connection string. Insert the database name before the `?`, e.g.
   `mongodb+srv://myuser:MyPassword@cluster0.abcde.mongodb.net/aiforge?retryWrites=true&w=majority`

Collections (`users`, `projects`) and indexes are created automatically on first start.

### 3. Create `.env` and a JWT secret

```powershell
Copy-Item .env.example .env
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
notepad .env
```

Paste the generated secret into `JWT_SECRET=` and your connection string into `MONGODB_URI=`. `.env` is git-ignored; never commit it.

| Variable | Required | Notes |
|---|---|---|
| `PORT` | no | Default 5000 |
| `MONGODB_URI` | yes | Atlas connection string with database name |
| `JWT_SECRET` | yes | At least 32 characters; the server refuses to start otherwise |
| `JWT_EXPIRES_IN` | no | Default `1d` (e.g. `12h`, `7d`) |
| `FRONTEND_URL` | no | CORS origin, default `http://localhost:3000`; comma-separate several |
| `NODE_ENV` | no | `development`, `production` or `test` |

### 4. Start

```powershell
npm start        # or: npm run dev   (restarts on file changes)
```

Expected output: `MongoDB connected.` then `AI-Forge API listening on http://localhost:5000/api (development)`.
If you see `MongoDB connection failed`, check the connection string, the database user's password and the Atlas IP allow-list.

### 5. Smoke test

```powershell
Invoke-RestMethod http://localhost:5000/api/health
```

## Testing registration and login (PowerShell)

```powershell
$api = "http://localhost:5000/api"

# Register (201). The role is always "developer"; any role in the body is ignored.
$body = @{ name = "Test User"; email = "test@example.com"; password = "Passw0rdTest" } | ConvertTo-Json
$reg = Invoke-RestMethod -Method Post -Uri "$api/auth/register" -ContentType "application/json" -Body $body
$reg.data.user

# Login (200)
$body = @{ email = "test@example.com"; password = "Passw0rdTest" } | ConvertTo-Json
$login = Invoke-RestMethod -Method Post -Uri "$api/auth/login" -ContentType "application/json" -Body $body
$token = $login.data.token
$headers = @{ Authorization = "Bearer $token" }

# Current user
Invoke-RestMethod -Uri "$api/auth/me" -Headers $headers

# Create, list, read, update, delete a project
$body = @{ name = "Payments Platform"; description = "Demo"; methodology = "agile_scrum" } | ConvertTo-Json
$project = Invoke-RestMethod -Method Post -Uri "$api/projects" -Headers $headers -ContentType "application/json" -Body $body
$id = $project.data.id
Invoke-RestMethod -Uri "$api/projects?page=1&pageSize=10&status=planning" -Headers $headers
Invoke-RestMethod -Uri "$api/projects/$id" -Headers $headers
$body = @{ status = "active" } | ConvertTo-Json
Invoke-RestMethod -Method Patch -Uri "$api/projects/$id" -Headers $headers -ContentType "application/json" -Body $body
Invoke-RestMethod -Uri "$api/dashboard" -Headers $headers
Invoke-RestMethod -Method Delete -Uri "$api/projects/$id" -Headers $headers
```

`Invoke-RestMethod` throws on 4xx/5xx. To see the JSON error body:

```powershell
try { Invoke-RestMethod -Method Post -Uri "$api/auth/login" -ContentType "application/json" -Body '{"email":"x@y.com","password":"nope"}' }
catch { $_.ErrorDetails.Message }
```

Equivalent curl (Windows `curl.exe`, JSON from a file avoids quoting problems):

```powershell
'{"email":"test@example.com","password":"Passw0rdTest"}' | Set-Content login.json
curl.exe -i -X POST http://localhost:5000/api/auth/login -H "Content-Type: application/json" --data "@login.json"
```

## Testing frontend-backend connectivity

1. Keep the backend running.
2. In `frontend/.env.local`:
   ```
   NEXT_PUBLIC_API_URL=http://localhost:5000/api
   NEXT_PUBLIC_REQUIRE_AUTH=true
   ```
3. Restart the frontend (`npm run dev` in `frontend/`; env changes need a restart) and open http://localhost:3000/register.
4. Register. You should land on the dashboard signed in. In browser dev tools > Network you should see `POST /api/auth/register` return 201, then `GET /api/auth/me` on reload.
5. Sign out and back in on `/login`. A wrong password shows the generic "Invalid email or password." message.
6. The dashboard still shows "Sample data" until you apply `../FRONTEND_CHANGES.md`.

If the browser reports a network/CORS error: confirm the backend is running, `NEXT_PUBLIC_API_URL` ends in `/api`, and `FRONTEND_URL` exactly matches the origin shown in the address bar (`localhost` and `127.0.0.1` are different origins).

## API summary

All responses use `{ "success": true, "data": ... }` or `{ "success": false, "error": { "code", "message", "details?" } }`. See `../API_CONTRACT.md` for the full contract.

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/api/health` | no | Includes database connection state |
| POST | `/api/auth/register` | no | 201; 422 with `details`; 409 duplicate email |
| POST | `/api/auth/login` | no | 200; generic 401 |
| POST | `/api/auth/forgot-password` | no | Always 200 for valid email format |
| GET | `/api/auth/me` | yes | |
| GET | `/api/dashboard` | yes | Real stats; agent activity and pending approvals (empty until agents run) |
| GET | `/api/projects` | yes | `page`, `pageSize` (max 100), `status` |
| POST | `/api/projects` | yes | |
| GET | `/api/projects/:id` | yes | 404 missing/invalid id, 403 no access |
| PATCH | `/api/projects/:id` | yes | Owner or admin |
| DELETE | `/api/projects/:id` | yes | Owner or admin |
| GET / POST | `/api/projects/:id/workflow` | yes | SDLC workflow (Phase 2B) |
| GET | `/api/agents` | yes | Agent list and LLM status (no secrets) |
| POST | `/api/projects/:id/agent-executions` | yes | Start an agent run; 202 `running`, poll the execution |
| GET | `/api/projects/:id/agent-executions[/:executionId]` | yes | History / one execution |
| GET | `/api/projects/:id/requirements[/versions/:version]` | yes | Latest, approved and all versions |
| PUT | `/api/projects/:id/requirements` | yes | Edit = new draft version |
| POST | `/api/projects/:id/requirements/versions/:version/approve` | yes | Explicit human approval |

## Security notes

- Passwords: bcrypt (cost 12), 8-72 bytes, at least one letter and one number. Hashes are `select: false` and never serialized; responses use allow-list serializers.
- JWT: HS256 only (algorithm pinned on verify), `sub` = user id, expiry from `JWT_EXPIRES_IN`. The user is reloaded on every request, so deleting a user invalidates their tokens.
- Roles: registration always yields `developer`. There is no API to change roles. To create an admin, set `role: "admin"` directly in MongoDB.
- Auth endpoints (`register`, `login`, `forgot-password`) are rate limited per IP: 20 requests / 15 min in production, 100 in development; 429 `RATE_LIMITED`. Behind a reverse proxy, configure Express `trust proxy` so the client IP is correct.
- Helmet, CORS limited to `FRONTEND_URL`, 100 kb JSON body limit, no request bodies or tokens in logs, generic 500 messages.

## Known limitations (Phase 2A)

- **Forgot-password sends no email.** It generates a reset token, stores only its SHA-256 hash with a 1-hour expiry, and then discards the raw token. The response says plainly that no email was sent. There is no `POST /auth/reset-password` yet; adding it needs a mailer and a reset page.
- No refresh tokens, email verification, account lockout, or token revocation list.
- There is no API to add project members yet (`memberIds` exists in the schema and is honoured for read access).
- `tests/integration.test.js` exists but has **not been run** by the author; see "Tests".

## AI agents (Phase 3A)

Configuration (in `backend/.env`; see `.env.example`): `GROQ_API_KEY` (required to run agents), `GROQ_MODEL` (default `llama-3.3-70b-versatile`), optional `LLM_PROVIDER`, `GROQ_BASE_URL`, `LLM_TIMEOUT_MS` (60000), `LLM_MAX_OUTPUT_TOKENS` (6000), `LLM_TEMPERATURE` (0.2). The key is read only by the backend. Without it the server still starts; starting an agent returns `503 LLM_NOT_CONFIGURED`.

Add or change the key in PowerShell (does not touch your other settings):

```powershell
cd backend
Add-Content .env "`nGROQ_API_KEY=gsk_your_key_here"
Add-Content .env "GROQ_MODEL=llama-3.3-70b-versatile"
npm start
```

(If `GROQ_API_KEY=` is already present as an empty line from `.env.example`, edit that line in a text editor instead of appending a duplicate.)

Manual API check after the server is running (replace `$token` with your login token and `$projectId` with a project id whose workflow is initialized and whose Requirements phase is **active**):

```powershell
$h = @{ Authorization = "Bearer $token" }
Invoke-RestMethod http://localhost:5000/api/agents -Headers $h
$body = @{ agentType = "requirements_analysis"; phaseId = "1-1"; input = @{ additionalInput = "Must work offline." } } | ConvertTo-Json -Depth 5
$run = Invoke-RestMethod -Method Post "http://localhost:5000/api/projects/$projectId/agent-executions" -Headers $h -ContentType "application/json" -Body $body
Start-Sleep 8
Invoke-RestMethod "http://localhost:5000/api/projects/$projectId/agent-executions/$($run.data.id)" -Headers $h
Invoke-RestMethod "http://localhost:5000/api/projects/$projectId/requirements" -Headers $h
```

## Tests

```powershell
npm test
```

- `tests/offline.test.js` needs no database (routing, envelopes, validation, JWT middleware, CORS, helmet, serializers, schemas).
- `tests/workflow.test.js`, `tests/agent-llm-schema.test.js` and `tests/agent-api.test.js` need no database or network. The agent tests run the real Express app, auth, authorization and services against an in-memory store with a **fake LLM that exists only in tests** (the injection hook refuses to run outside `NODE_ENV=test`).
- `tests/agent-mongo.integration.test.js` checks the agent collections' indexes and queries on a real MongoDB (same `MONGODB_TEST_URI` rule as below).
- `tests/integration.test.js` runs the full register/login/project/dashboard flow against a **real MongoDB** and is skipped unless `MONGODB_TEST_URI` is set. It **drops** the database in that URI when finished, and refuses to run unless the database name contains `test`:

```powershell
$env:MONGODB_TEST_URI = "mongodb+srv://user:pass@cluster0.abcde.mongodb.net/aiforge_test?retryWrites=true&w=majority"
npm test
```

## Extending

New feature collections (requirements, tasks, artifacts, ...) should follow the same pattern: a Mongoose model referencing `projectId`, a service enforcing access via `project.service.js` (`loadReadable`/`loadManageable`), a controller, and a route in `routes/index.js`. Document the endpoints in `API_CONTRACT.md`.


## Phase 3B: specialised agents, artifacts, orchestration

New optional variables (see `.env.example`): `LLM_MAX_OUTPUT_TOKENS_LARGE`, `AGENT_CODE_CONTEXT_CHARS`, `GROQ_REASONING_EFFORT`. The default model is `openai/gpt-oss-120b`.

New collections (created automatically by Mongoose on first use): `artifacts`, `orchestrations`. Existing collections are unchanged; `agentexecutions` gains optional fields.

Manual check (PowerShell, backend running, token in `$token`, project id in `$pid`): approve requirements in the UI first, then
`Invoke-RestMethod -Headers @{Authorization="Bearer $token"} http://localhost:5000/api/projects/$pid/orchestrator | ConvertTo-Json -Depth 8`
shows which agents are ready for each phase. Endpoints are listed in `../API_CONTRACT.md`.
