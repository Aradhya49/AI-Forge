# AI-Forge: Project Context

This file is self-contained. A new development conversation can start from this file alone, then read API_CONTRACT.md (API) and DEVELOPMENT_STATUS.md (what exists and what was verified).

## Project

**AI-Forge: An Agentic Cloud-Native Platform for Intelligent Software Development Lifecycle Automation**

A final-year B.Tech CSE capstone project. Total build time available: about 1.5 days for a functional prototype, developed in small independent phases so modules stay compatible. GitHub: https://github.com/Aradhya49/AI-Forge

## Vision

AI-Forge is a domain-independent software engineering platform that intelligently coordinates and automates the complete software development lifecycle. It is not simply an AI chatbot, code generator or project management application. It must support software projects from any application domain.

The complete platform will eventually include:

- Adaptive SDLC methodologies: Agile/Scrum, Waterfall, V-Model, Spiral, Iterative, Incremental and Hybrid/Custom.
- Specialized AI agents for requirements, planning, architecture, coding, testing, security, documentation, DevOps and review.
- Multi-agent orchestration.
- Project-specific RAG and persistent knowledge.
- Versioned artifact dependency graph connecting requirements, tasks, architecture, code, tests, documentation, commits and deployments.
- What-if requirement change-impact analysis.
- Requirement drift and inconsistency detection.
- ML-based effort estimation and defect prediction.
- Automated testing, security and CI/CD.
- Evidence-based release readiness.
- Research evaluation and comparative experiments.

**Primary research contribution:** methodology-aware agent orchestration combined with graph-based change-impact analysis and continuous software artifact consistency validation.

## Finalized technology stack

| Area | Choice |
|---|---|
| Frontend | Next.js App Router, React, TypeScript, Tailwind CSS, shadcn/ui |
| Icons | Lucide React |
| Backend | Node.js 22, Express.js 4, plain JavaScript (CommonJS) |
| Database | MongoDB Atlas and Mongoose 8 |
| Authentication | JWT (HS256) and bcrypt |
| AI service | Python, FastAPI |
| LLM | Groq or Gemini API |
| Agent orchestration | LangGraph |
| RAG | LangChain and MongoDB Atlas Vector Search |
| ML | Scikit-learn, Pandas, NumPy |
| Graph visualization | React Flow |
| Analytics | Recharts |
| Testing | Jest, Pytest, Playwright (backend currently uses the built-in `node:test`) |
| DevOps | Docker, GitHub Actions |
| Cloud | AWS or Azure |

**MongoDB is the only primary database.** Do not use PostgreSQL, Supabase or Firebase.

## Future modules (sidebar navigation)

Dashboard, Projects, SDLC Workspace, AI Agent Studio, Knowledge Base, Artifact Traceability, Change Impact Analysis, Consistency Monitor, Engineering Intelligence, Testing and Security, DevOps and Release Readiness, Research Evaluation, Settings.

## Phase plan

- **Phase 1A (done):** frontend foundation, landing, auth pages, dashboard, app shell, theme.
- **Phase 2A (code delivered):** `backend/` Express + MongoDB: JWT auth, projects CRUD, dashboard endpoint, security middleware. Verified offline only; not yet run against a real MongoDB or the real frontend (see DEVELOPMENT_STATUS.md).
- **Phase 2B (present in the code):** projects UI, adaptive SDLC methodology engine (7 templates, phase dependencies, human approval gates, repeatable cycles, workflow history) in `backend/src/services/workflow.*` and `frontend/src/components/workspace`.
- **Phase 3A (code delivered):** AI agent foundation and the Requirements Analysis Agent: Groq LLM service, persistent agent executions, versioned requirements artifacts with human review/approval, functional AI Agent Studio, dashboard activity/approvals. Verified with mocked-LLM automated tests and a browser smoke test against in-memory storage only; **never run against real Groq or real MongoDB** (see DEVELOPMENT_STATUS.md).
- **Phase 3B (code delivered):** the seven specialised agents (Planning, Architecture, Code Generation, Testing, Security, Documentation, DevOps), a versioned generic artifact model, a multi-agent orchestrator, file viewer/downloads and the extended Agent Studio, SDLC Workspace and dashboard. Verified with fake-LLM automated tests and a production build; **never run against real Groq, real MongoDB or in a browser** (see DEVELOPMENT_STATUS.md). Default model: `openai/gpt-oss-120b` (Llama 3.3 is unavailable).
- Later phases (not started): RAG, ML estimation/defect prediction, traceability graph, change impact, consistency monitoring, FastAPI AI service, LangGraph, adaptive SDLC methodology engine, FastAPI AI service, agents (LangGraph), RAG (Atlas Vector Search), versioned artifact graph, change impact, drift/consistency detection, ML estimation and defect prediction, testing/security/DevOps/release readiness, research evaluation.

## Repository layout

```
AI-Forge/
  frontend/   Next.js app (Phase 1A)
  backend/    Express API (Phase 2A), see backend/README.md
  API_CONTRACT.md, PROJECT_CONTEXT.md, DEVELOPMENT_STATUS.md
```

## Architecture decisions to preserve

- Express API is the system of record; the future FastAPI AI service should call it (or share the same MongoDB) rather than keep its own primary store.
- Every future entity (requirements, tasks, artifacts, dependencies, predictions, test results) references `projectId` and must check access through `backend/src/services/project.service.js` so user isolation stays consistent.
- Project documents are intentionally small now; methodology-specific state for the adaptive SDLC engine should be added as new fields/collections keyed by `projectId` and `methodology`, not by changing existing field names the frontend depends on.
- API shape is governed by API_CONTRACT.md; the frontend types in `frontend/src/types` use identical identifiers (methodologies, statuses, roles). Change both together.
- Responses use allow-list serializers (`backend/src/utils/serializers.js`); never return raw Mongoose documents.

## Agent architecture (Phase 3A): extend, do not rewrite

All under `backend/src/services/`:

- `llm/` provider-neutral LLM layer. `llm.service.js` exposes `generateJson({messages, validate})` (timeout, JSON parsing, caller-supplied validation, one repair retry, meaningful `LlmError` codes). `groq.provider.js` is the only provider (OpenAI-compatible chat completions via built-in `fetch`; model from `GROQ_MODEL`). A new provider only needs `complete()` and `describe()`. Never mocks on failure; the test-only injection hook refuses to run unless `NODE_ENV=test`.
- `agents/base.agent.js` is the agent contract (`isApplicablePhase`, `validateInput`, `execute`, `persist`); `agents/registry.js` registers agents (one line per new agent).
- `agents/agent-execution.service.js` owns everything common to all agents: auth/ownership (`loadManageable`), workflow-phase checks, duplicate-run prevention (explicit check plus a partial unique index on running executions), persistent `AgentExecution` records, background run, failure capture, stale-run cleanup.
- `agents/context.service.js` builds the agent context and is the seam for **RAG** (`registerKnowledgeProvider` feeds `ctx.knowledge`) and **multi-agent orchestration** (`ctx.upstream`; `AgentExecution` already has reserved `orchestrationId` / `parentExecutionId`).
- `agents/requirements/` is the first agent: prompt, schema validator/normaliser (`requirements.schema.js`), versioned artifact service.
- `agents/repositories.js` is the only code that touches the agent collections, so storage can be swapped in tests.
- Collections: `agentexecutions`, `requirementsets` (immutable versions; stable item ids such as FR-001 that are never reused; `contentHash`, `parentVersion`, `executionId` for traceability and later change-impact analysis).
- Rule: **AI output is always created as `draft`; only an explicit human approval makes it `approved`.**
- To add an agent: subclass `BaseAgent`, register it, add its artifact collection/service, reuse the execution endpoints (`agentType`).

## Agent and artifact architecture (Phase 3B): extend, do not rewrite

- `agents/specialized/artifact-agent.js`: one class for all seven agents; each is a config in `agents.js` (type, label, `artifactType`, `phasePattern` over the phase names of all seven methodology templates, `required`/`requireAnyOf`/`optional` upstream types, schema, prompt). To add an agent: add a config, a schema in `schemas.js`, a prompt in `prompts.js`, an artifact type in `models/Artifact.js`.
- `agents/specialized/schemas.js` + `schema.lib.js`: validation/normalisation of untrusted model output and human edits; server-controlled honesty fields (`not_executed`, `not_deployed`, `ai_analysis_unverified`, estimate disclosure) are recomputed here.
- `models/Artifact.js` / `artifact.service.js`: immutable versions per (project, type), `draft`/`approved`/`superseded`, `references` (exact upstream versions + item ids used), `links` (item-level trace links), `inputFingerprint`. Requirements stay in `RequirementSet` and are referenced (`kind: "requirements"`). This is the substrate for future traceability, change impact and consistency work.
- `agents/specialized/orchestrator.service.js` + `models/Orchestration.js`: methodology/phase-aware agent selection, dependency order, approval gates, resume, skip when up to date, one running orchestration per project. Only APPROVED artifacts are agent input; nothing is ever auto-approved.
- `agent-execution.service.js` is still the single place for authorization, workflow checks, duplicate prevention and execution records; it now also resolves approved upstream, refuses identical re-runs (`UP_TO_DATE`) and supports retry.
- Generated code is data. The backend never executes it.

## Working rules for all phases

- Phases are small and independent. Keep modules compatible through the contracts in API_CONTRACT.md.
- Do not invent AI results, ML predictions or research metrics. Anything shown before real data exists must be clearly labelled as sample/demo data, or be empty.
- No fake production authentication. No hardcoded credentials or API keys.
- Keep the frontend runnable independently of the backend (`NEXT_PUBLIC_REQUIRE_AUTH=false` preview mode).
- Keep the architecture simple and maintainable.
- Report only tests that were actually executed; do not claim MongoDB connectivity without a real connection.

## UI direction

Premium modern SaaS engineering product in the spirit of Linear, Vercel and GitHub: neutral backgrounds, restrained indigo accent, consistent spacing, collapsible sidebar, Lucide icons (no emojis), subtle animation, proper empty/loading/error states, accessible forms, light and dark themes.
