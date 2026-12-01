# Frontend changes for Phase 2A (optional but needed for real dashboard data)

**No change is required for sign-in, registration, forgot-password or session restore.** `api-client.ts` and `auth-context.tsx` already match the backend (checked line by line against the attached files).

The dashboard needs one small integration. The backend adds `GET /api/dashboard`, which the Phase 1A client does not call. I was given `api-client.ts` and the type files, but **not** `src/hooks/use-dashboard-data.ts`, `dashboard-view.tsx` or `panels.tsx`, so step 3 is described rather than provided as an exact diff, and none of this has been compiled or run against your frontend.

## 1. `frontend/src/types/dashboard.ts` (append)

```ts
export interface DashboardStats {
  totalProjects: number;
  activeProjects: number;
  byStatus: Record<ProjectStatus, number>;
  byMethodology: Record<SdlcMethodology, number>;
  /** Methodologies with at least one project, most used first. */
  methodologiesInUse: SdlcMethodology[];
}

/** Response of GET /api/dashboard: DashboardData plus stats. */
export interface DashboardResponse extends DashboardData {
  stats: DashboardStats;
}
```

and change the first line of that file to:

```ts
import type { Project, ProjectStatus, SdlcMethodology } from "./project";
```

(`src/types/index.ts` presumably re-exports `dashboard`; if it does not, add `export * from "./dashboard";`.)

## 2. `frontend/src/lib/api-client.ts`

Add `DashboardResponse` to the type import list, then add inside `api`:

```ts
  dashboard: {
    get: () => request<DashboardResponse>("/dashboard"),
  },
```

## 3. `frontend/src/hooks/use-dashboard-data.ts`

Replace the demo-data call with `api.dashboard.get()`. The result already has `projects`, `approvals` and `activity` in the `DashboardData` shape, so the rest of the hook and the panels should work unchanged. Then:

- Stop rendering `SampleBadge` for data that now comes from the API. Approvals and agent activity will be empty arrays, so the existing empty states should show.
- Optionally use `stats.totalProjects` and `stats.activeProjects` for the summary strip.
- Only fall back to `demo-data.ts` when `NEXT_PUBLIC_REQUIRE_AUTH=false` (preview mode), if you want to keep frontend-only development working.

## 4. Environment (`frontend/.env.local`, not committed)

```
NEXT_PUBLIC_API_URL=http://localhost:5000/api
NEXT_PUBLIC_REQUIRE_AUTH=true
```
