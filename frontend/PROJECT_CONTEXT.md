# AI-Forge: Project Context

This file is self-contained. A new development conversation can start from this file alone.

## Project

**AI-Forge: An Agentic Cloud-Native Platform for Intelligent Software Development Lifecycle Automation**

A final-year B.Tech CSE capstone project. Total build time available: about 1.5 days for a functional prototype, developed in small independent phases so modules stay compatible.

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
| Backend | Node.js, Express.js |
| Database | MongoDB Atlas and Mongoose |
| Authentication | JWT and bcrypt |
| AI service | Python, FastAPI |
| LLM | Groq or Gemini API |
| Agent orchestration | LangGraph |
| RAG | LangChain and MongoDB Atlas Vector Search |
| ML | Scikit-learn, Pandas, NumPy |
| Graph visualization | React Flow |
| Analytics | Recharts |
| Testing | Jest, Pytest, Playwright |
| DevOps | Docker, GitHub Actions |
| Cloud | AWS or Azure |

**MongoDB is the only primary database.** Do not use PostgreSQL, Supabase or Firebase.

## Future modules (sidebar navigation)

Dashboard, Projects, SDLC Workspace, AI Agent Studio, Knowledge Base, Artifact Traceability, Change Impact Analysis, Consistency Monitor, Engineering Intelligence, Testing and Security, DevOps and Release Readiness, Research Evaluation, Settings.

## Phase plan

- **Phase 1A (done):** frontend foundation, landing, auth pages, dashboard, app shell, theme. See DEVELOPMENT_STATUS.md.
- Later phases (not started): Express + MongoDB backend with JWT auth, projects module, FastAPI AI service, agents, RAG, traceability graph, change impact, consistency, ML, testing/security/DevOps, evaluation.

## Working rules for all phases

- Phases are small and independent. Keep modules compatible through the contracts in API_CONTRACT.md.
- Do not invent AI results, ML predictions or research metrics. Anything shown before real data exists must be clearly labelled as sample/demo data.
- No fake production authentication. No hardcoded credentials or API keys.
- Keep the frontend runnable independently of the backend.
- Keep the architecture simple and maintainable.

## UI direction

Premium modern SaaS engineering product in the spirit of Linear, Vercel and GitHub: neutral backgrounds, restrained indigo accent, consistent spacing, collapsible sidebar, Lucide icons (no emojis), subtle animation, proper empty/loading/error states, accessible forms, light and dark themes.
