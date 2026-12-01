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
- Later phases (not started): projects UI, adaptive SDLC methodology engine, FastAPI AI service, agents (LangGraph), RAG (Atlas Vector Search), versioned artifact graph, change impact, drift/consistency detection, ML estimation and defect prediction, testing/security/DevOps/release readiness, research evaluation.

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

## Working rules for all phases

- Phases are small and independent. Keep modules compatible through the contracts in API_CONTRACT.md.
- Do not invent AI results, ML predictions or research metrics. Anything shown before real data exists must be clearly labelled as sample/demo data, or be empty.
- No fake production authentication. No hardcoded credentials or API keys.
- Keep the frontend runnable independently of the backend (`NEXT_PUBLIC_REQUIRE_AUTH=false` preview mode).
- Keep the architecture simple and maintainable.
- Report only tests that were actually executed; do not claim MongoDB connectivity without a real connection.

## UI direction

Premium modern SaaS engineering product in the spirit of Linear, Vercel and GitHub: neutral backgrounds, restrained indigo accent, consistent spacing, collapsible sidebar, Lucide icons (no emojis), subtle animation, proper empty/loading/error states, accessible forms, light and dark themes.
