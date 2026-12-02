import Link from "next/link";
import { AlertCircle, ArrowUpRight, Bot, CheckCircle2, CircleDashed, FolderKanban, Inbox, Loader2, Plus, Upload, Workflow, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { DEMO_DATA_LABEL } from "@/lib/demo-data";
import { METHODOLOGY_LABELS, PROJECT_STATUS_LABELS } from "@/types";
import type { AgentActivityItem, PendingApproval, Project, ProjectStatus } from "@/types";

export function SampleBadge() {
  return <Badge variant="outline">{DEMO_DATA_LABEL}</Badge>;
}

function PanelHeader({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
      <div className="space-y-1.5">
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </div>
      {action}
    </CardHeader>
  );
}

/* ---------- stats ---------- */
export function StatsStrip({ stats }: { stats: { label: string; value: number; hint: string }[] }) {
  return (
    <dl className="grid grid-cols-2 divide-x divide-y overflow-hidden rounded-lg border bg-card lg:grid-cols-4 lg:divide-y-0">
      {stats.map((stat) => (
        <div key={stat.label} className="p-4 sm:p-5">
          <dt className="text-sm text-muted-foreground">{stat.label}</dt>
          <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{stat.value}</dd>
          <p className="mt-0.5 text-xs text-muted-foreground">{stat.hint}</p>
        </div>
      ))}
    </dl>
  );
}

/* ---------- recent projects ---------- */
const statusVariant: Record<ProjectStatus, "success" | "default" | "warning" | "secondary" | "outline"> = {
  active: "success",
  planning: "default",
  on_hold: "warning",
  completed: "secondary",
  archived: "outline",
};

export function RecentProjects({ projects }: { projects: Project[] }) {
  return (
    <Card>
      <PanelHeader title="Recent projects" description="Projects you worked on most recently." />
      <CardContent className="px-0 pb-0">
        {projects.length === 0 ? (
          <EmptyState
            icon={FolderKanban}
            title="No projects yet"
            description="Create a project and choose its methodology to start."
            action={
              <Button asChild size="sm">
                <Link href="/projects"><Plus /> New project</Link>
              </Button>
            }
          />
        ) : (
          <ul className="divide-y border-t">
            {projects.map((project) => (
              <li key={project.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-3.5">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="truncate text-sm font-medium">{project.name}</p>
                  <p className="truncate text-sm text-muted-foreground">
                    {METHODOLOGY_LABELS[project.methodology]}
                    {project.currentPhase ? `, ${project.currentPhase}` : ""}
                  </p>
                </div>
                <Badge variant={statusVariant[project.status]}>{PROJECT_STATUS_LABELS[project.status]}</Badge>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/* ---------- pending approvals ---------- */
export function PendingApprovals({ approvals }: { approvals: PendingApproval[] }) {
  return (
    <Card>
      <PanelHeader title="Pending approvals" description="Agent output waiting for a human decision." />
      <CardContent className="px-0 pb-0">
        {approvals.length === 0 ? (
          <EmptyState icon={Inbox} title="Nothing to approve" description="Agent output waiting for your review appears here." />
        ) : (
          <ul className="divide-y border-t">
            {approvals.map((approval) => (
              <li key={approval.id} className="px-5 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  {approval.projectId ? (
                    <Link className="text-sm font-medium hover:underline" href={`/agent-studio?project=${encodeURIComponent(approval.projectId)}${approval.agentType ? `&agent=${encodeURIComponent(approval.agentType)}` : ""}`}>{approval.title}</Link>
                  ) : (
                    <p className="text-sm font-medium">{approval.title}</p>
                  )}
                  <Badge className="shrink-0">{approval.kind}</Badge>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {approval.projectName}, requested by {approval.requestedBy} · {approval.requestedAtLabel}
                </p>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/* ---------- agent activity ---------- */
const activityIcon: Record<AgentActivityItem["status"], { icon: LucideIcon; className: string; label: string }> = {
  running: { icon: Loader2, className: "text-primary animate-spin", label: "Running" },
  waiting: { icon: CircleDashed, className: "text-warning", label: "Waiting for review" },
  completed: { icon: CheckCircle2, className: "text-success", label: "Completed" },
  failed: { icon: AlertCircle, className: "text-destructive", label: "Failed" },
};

export function AgentActivity({ items }: { items: AgentActivityItem[] }) {
  return (
    <Card>
      <PanelHeader title="Agent activity" description="What your agents are doing." />
      <CardContent className="px-0 pb-0">
        {items.length === 0 ? (
          <EmptyState icon={Bot} title="No agent activity" description="Runs started from the AI Agent Studio will be listed here." />
        ) : (
          <ul className="divide-y border-t">
            {items.map((item) => {
              const { icon: Icon, className, label } = activityIcon[item.status];
              return (
                <li key={item.id} className="flex gap-3 px-5 py-3.5">
                  <Icon className={`mt-0.5 size-4 shrink-0 ${className}`} aria-label={label} role="img" />
                  <div className="min-w-0">
                    <p className="text-sm">
                      <span className="font-medium">{item.agent}</span>
                      <span className="text-muted-foreground"> · {item.action}</span>
                    </p>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {item.projectName} · {item.timeLabel}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/* ---------- quick actions ---------- */
const quickActions: { label: string; hint: string; href: string; icon: LucideIcon }[] = [
  { label: "New project", hint: "Choose a methodology", href: "/projects", icon: Plus },
  { label: "Open SDLC workspace", hint: "Phases and approval gates", href: "/sdlc-workspace", icon: Workflow },
  { label: "Open Agent Studio", hint: "Configure agents", href: "/agent-studio", icon: Bot },
  { label: "Add to knowledge base", hint: "Upload project documents", href: "/knowledge-base", icon: Upload },
];

export function QuickActions() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Quick actions</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
          {quickActions.map(({ label, hint, href, icon: Icon }) => (
            <li key={label}>
              <Link
                href={href}
                className="group flex items-center gap-3 rounded-md border p-3 transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{label}</span>
                  <span className="block truncate text-xs text-muted-foreground">{hint}</span>
                </span>
                <ArrowUpRight className="size-4 text-muted-foreground transition-colors group-hover:text-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
