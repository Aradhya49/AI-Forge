# AI-Forge Development Status

Last updated: Phase 1A complete. This file is self-contained; read PROJECT_CONTEXT.md for the vision and API_CONTRACT.md for the API.

## Completed in Phase 1A (frontend only)

- Landing page: branding, platform introduction, capability list, supported methodologies, Get started button, an illustration of change propagation through linked artifacts (labelled as an illustration).
- Login, registration and forgot-password pages with client-side validation, accessible error messages, loading states and backend error handling.
- Dashboard: summary strip, recent projects, pending approvals, agent activity, quick actions. Skeleton loading, empty and error states exist. **All dashboard content is demo data** (`src/lib/demo-data.ts`), labelled "Sample data" in the UI.
- Application shell: collapsible sidebar (state remembered in localStorage), mobile drawer, header, breadcrumbs, theme toggle (light, dark, system), user menu, skip-to-content link.
- Navigation for all 13 planned modules. The 12 unbuilt modules share one placeholder page (`ModulePlaceholder`) generated from `src/lib/navigation.ts`.
- Centralised API client (`NEXT_PUBLIC_API_URL`), TypeScript types for users and projects, authentication context for a future JWT backend.

## Not implemented (pending)

- Backend (Express, MongoDB, JWT, bcrypt), AI service (FastAPI, LangGraph, RAG), ML, and every sidebar module apart from Dashboard.
- Password reset completion page, email verification, profile/settings, project CRUD UI, notifications, search.
- Automated tests (Jest, Playwright) and Docker/CI.

## Verification performed

- `npx tsc --noEmit`: passed with no errors.
- `npx next lint`: no warnings or errors.
- `npx next build` (Next.js 14.2.35): compiled successfully, 20 static pages generated.
- Smoke test of the production server with HTTP requests: `/`, `/login`, `/register`, `/forgot-password`, `/dashboard`, `/projects`, `/settings`, `/devops-release` returned 200; an unknown path returned 404.
- Not performed: visual review in a browser, accessibility audit, responsive testing on devices, unit or end-to-end tests, testing against a real backend.

## Installed versions (resolved by package-lock.json)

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

## Folder structure

```
frontend/
  .env.example
  .eslintrc.json
  .gitignore
  next.config.mjs
  package.json
  postcss.config.mjs
  src/app/(app)/[module]/page.tsx
  src/app/(app)/dashboard/page.tsx
  src/app/(app)/layout.tsx
  src/app/(auth)/forgot-password/page.tsx
  src/app/(auth)/login/page.tsx
  src/app/(auth)/register/page.tsx
  src/app/error.tsx
  src/app/globals.css
  src/app/layout.tsx
  src/app/not-found.tsx
  src/app/page.tsx
  src/components/auth/auth-layout.tsx
  src/components/auth/forgot-password-form.tsx
  src/components/auth/login-form.tsx
  src/components/auth/register-form.tsx
  src/components/auth/text-field.tsx
  src/components/dashboard/dashboard-view.tsx
  src/components/dashboard/panels.tsx
  src/components/landing/landing-header.tsx
  src/components/landing/sections.tsx
  src/components/landing/traceability-illustration.tsx
  src/components/layout/app-shell.tsx
  src/components/layout/breadcrumbs.tsx
  src/components/layout/sidebar.tsx
  src/components/layout/theme-toggle.tsx
  src/components/layout/user-menu.tsx
  src/components/providers.tsx
  src/components/shared/empty-state.tsx
  src/components/shared/error-state.tsx
  src/components/shared/logo.tsx
  src/components/shared/module-placeholder.tsx
  src/components/ui/alert.tsx
  src/components/ui/badge.tsx
  src/components/ui/button.tsx
  src/components/ui/card.tsx
  src/components/ui/dropdown-menu.tsx
  src/components/ui/input.tsx
  src/components/ui/skeleton.tsx
  src/context/auth-context.tsx
  src/hooks/use-dashboard-data.ts
  src/lib/api-client.ts
  src/lib/demo-data.ts
  src/lib/navigation.ts
  src/lib/utils.ts
  src/lib/validation.ts
  src/types/api.ts
  src/types/dashboard.ts
  src/types/index.ts
  src/types/project.ts
  src/types/user.ts
  tailwind.config.ts
  tsconfig.json
```

(package-lock.json is also included; `node_modules` and `.next` are generated.)

## Implementation decisions

1. **Next.js 14.2 (App Router) with React 18 and Tailwind 3.4**, chosen as a stable, mutually compatible set. shadcn/ui is used as a pattern: components in `src/components/ui` are hand-written in shadcn style on Radix primitives (`@radix-ui/react-slot`, `@radix-ui/react-dropdown-menu`), without running the shadcn CLI. More components can be added the usual way later.
2. **Fonts:** Geist via the `geist` npm package (bundled locally; no Google Fonts request at build time).
3. **Theme:** `next-themes` with a class strategy; colours are HSL CSS variables in `globals.css` (restrained indigo primary).
4. **Route groups:** `(auth)` for public auth pages, `(app)` for pages inside the shell. `(app)/[module]/page.tsx` serves all placeholder modules using `generateStaticParams` from the navigation config; implemented modules are excluded from it.
5. **Preview mode:** with `NEXT_PUBLIC_REQUIRE_AUTH=false` the shell is viewable without signing in so the frontend can be developed alone. This is not authentication; no credential is ever accepted locally. Set it to `true` once the backend is available.
6. **JWT storage:** localStorage under `aiforge.token` for the prototype (documented in `api-client.ts`). An httpOnly cookie is the more secure production option.
7. **Session handling:** on load, a stored token is validated with `GET /auth/me`. Any 401 on an authenticated call dispatches an event that signs the user out.
8. **Open-redirect protection:** `?next=` after login accepts only same-origin relative paths.
9. **Demo data isolation:** only `src/lib/demo-data.ts` and `src/hooks/use-dashboard-data.ts` know about sample data.
10. **Landing illustration** is a static SVG labelled as an illustration; it contains no project results or metrics.

## Integration instructions

1. Build the backend to match `API_CONTRACT.md` (envelope, endpoints, CORS for `http://localhost:3000`).
2. In `.env.local` set `NEXT_PUBLIC_API_URL` to the backend `/api` URL and set `NEXT_PUBLIC_REQUIRE_AUTH=true`.
3. Sign-in, registration, forgot-password and session restore already call `src/lib/api-client.ts`; no frontend change is needed if the contract is followed.
4. Dashboard: in `src/hooks/use-dashboard-data.ts` replace the demo call with `api.projects.list()` and, once defined, approvals and agent-activity endpoints. Remove `SampleBadge` usage when the data is real. Add the new endpoints to `API_CONTRACT.md`.
5. To build a module: create `src/app/(app)/<slug>/page.tsx` (a static segment takes priority over `[module]`), set `implemented: true` for its entry in `src/lib/navigation.ts`, and add its types in `src/types` and calls in `api-client.ts`.
6. Sidebar and breadcrumbs are driven by `src/lib/navigation.ts`; do not hardcode navigation elsewhere.
