"use client";

import { useAuth } from "@/context/auth-context";
import { useDashboardData } from "@/hooks/use-dashboard-data";
import { ErrorState } from "@/components/shared/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AgentActivity,
  PendingApprovals,
  QuickActions,
  RecentProjects,
  StatsStrip,
} from "./panels";

function DashboardSkeleton() {
  return (
    <div
      className="space-y-6"
      role="status"
      aria-label="Loading dashboard"
    >
      <Skeleton className="h-24 w-full" />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-56 w-full" />
        </div>

        <div className="space-y-6">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      </div>
    </div>
  );
}

export function DashboardView() {
  const { user } = useAuth();
  const { data, error, isLoading, reload } = useDashboardData();
  const firstName = user?.name.split(" ")[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {firstName ? `Welcome back, ${firstName}` : "Dashboard"}
          </h1>

          <p className="mt-1 text-sm text-muted-foreground">
            Projects, approvals and agent activity across your workspace.
          </p>
        </div>
      </div>

      {isLoading ? <DashboardSkeleton /> : null}

      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : null}

      {data ? (
        <>
          <StatsStrip
            stats={[
              {
                label: "Projects",
                value: data.stats.totalProjects,
                hint: `${data.stats.activeProjects} active`,
              },
              {
                label: "Pending approvals",
                value: data.approvals.length,
                hint: "Waiting for review",
              },
              {
                label: "Agents running",
                value: data.activity.filter(
                  (a) => a.status === "running"
                ).length,
                hint: "Right now",
              },
              {
                label: "Methodologies in use",
                value: data.stats.methodologiesInUse.length,
                hint: "Across projects",
              },
            ]}
          />

          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <RecentProjects projects={data.projects} />
              <AgentActivity items={data.activity} />
            </div>

            <div className="space-y-6">
              <QuickActions />
              <PendingApprovals approvals={data.approvals} />
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}