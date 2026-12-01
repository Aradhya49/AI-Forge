# AI-Forge Frontend (Phase 1A)

Frontend foundation for **AI-Forge**, an agentic platform for software development lifecycle automation. This phase contains the landing page, login, registration, forgot-password, the dashboard and the reusable application shell. The backend and AI service are not part of this phase; the frontend runs on its own.

## Requirements

- Node.js 18.18 or newer (Node 20 LTS recommended). Check with `node -v`.
- npm 9 or newer (installed with Node.js).

## Setup on Windows

Use PowerShell or Command Prompt from the `frontend` folder.

```powershell
cd frontend
npm install
copy .env.example .env.local
npm run dev
```

Open http://localhost:3000.

In PowerShell, `copy` works as an alias of `Copy-Item`. In Git Bash or macOS/Linux use `cp .env.example .env.local`.

If PowerShell blocks `npm` with an execution-policy error, run `npm.cmd install` and `npm.cmd run dev`, or use Command Prompt.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:5000/api` | Base URL of the Express backend |
| `NEXT_PUBLIC_REQUIRE_AUTH` | `false` | `false`: dashboard is viewable without signing in (preview mode with sample data). `true`: redirect to `/login` |

Never put secrets in `NEXT_PUBLIC_*` variables; they are visible in the browser.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server on port 3000 |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript check without emitting files |

## What works without a backend

- All pages render. The dashboard shows clearly labelled **sample data** and a "Preview mode" banner.
- Sign in, registration and password reset call the backend at `NEXT_PUBLIC_API_URL`. With no backend running they show a "Cannot reach the AI-Forge server" error. There is no fake login.
- Pending modules (Projects, SDLC Workspace, etc.) open a shared "pending" placeholder page.

## Documentation

- `PROJECT_CONTEXT.md`: vision, tech stack, future modules.
- `API_CONTRACT.md`: proposed auth and project API.
- `DEVELOPMENT_STATUS.md`: what is done, folder structure, decisions, integration steps.
