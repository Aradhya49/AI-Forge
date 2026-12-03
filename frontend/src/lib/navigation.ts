import {
  BarChart3,
  BookOpen,
  Bot,
  FlaskConical,
  FolderKanban,
  GitCompare,
  LayoutDashboard,
  ListChecks,
  Network,
  Rocket,
  Settings,
  ShieldCheck,
  Workflow,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  title: string;
  slug: string;
  href: string;
  icon: LucideIcon;
  /** true once the real page exists. Everything else renders <ModulePlaceholder />. */
  implemented: boolean;
  description: string;
  /** Planned capabilities shown on the placeholder page (from the project vision). */
  planned: string[];
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

function item(
  title: string,
  slug: string,
  icon: LucideIcon,
  description: string,
  planned: string[] = [],
  implemented = false,
): NavItem {
  return { title, slug, href: `/${slug}`, icon, implemented, description, planned };
}

export const navGroups: NavGroup[] = [
  {
    label: "Workspace",
    items: [
      item("Dashboard", "dashboard", LayoutDashboard, "Overview of projects, approvals and agent activity.", [], true),
      item("Projects", "projects", FolderKanban, "Create and manage software projects and their delivery methodology.", [
        "Project creation with SDLC methodology selection",
        "Members, roles and project settings",
      ], true),
      item("SDLC Workspace", "sdlc-workspace", Workflow, "Methodology-aware phases, tasks and approval gates for a project.", [
        "Agile/Scrum, Waterfall, V-Model, Spiral, Iterative, Incremental and Hybrid workflows",
        "Phase gates and human approvals",
      ], true),
    ],
  },
  {
    label: "Agents and knowledge",
    items: [
      item("AI Agent Studio", "agent-studio", Bot, "Configure and monitor the specialised agents that work on a project.", [
        "Requirements, planning, architecture, coding, testing, security, documentation, DevOps and review agents",
        "Multi-agent orchestration runs and history",
      ], true),
      item("Knowledge Base", "knowledge-base", BookOpen, "Project-specific documents and decisions that ground the agents.", [
        "Document ingestion and retrieval (RAG)",
        "Persistent project knowledge",
      ], true), // Phase 4: implemented
    ],
  },
  {
    label: "Analysis",
    items: [
      item("Artifact Traceability", "traceability", Network, "Versioned graph linking requirements, tasks, architecture, code, tests, docs and deployment files, with graph-based change impact analysis.", [
        "Interactive dependency graph",
        "Artifact version history",
      ], true), // Phase 5A: implemented
      item("Change Impact Analysis", "change-impact", GitCompare, "What-if analysis of how a requirement change propagates through artifacts.", [
        "Graph-based impact sets for proposed changes",
        "Impact review before a change is accepted",
      ], true), // Phase 5B.4: implemented
      item("Consistency Monitor", "consistency-monitor", ListChecks, "Continuous checks for requirement drift and inconsistencies between artifacts.", [
        "Drift and contradiction detection",
        "Consistency findings and resolution tracking",
      ], true), // Phase 5B.5: implemented
      item("Engineering Intelligence", "engineering-intelligence", BarChart3, "Effort estimation, defect prediction and project risk assessment.", [
   "ML-based effort estimation",
   "ML-based defect prediction",
   "Rule-based project risk assessment",
   "ML research evaluation",
], true), // Phase 6B: implemented
    ],
  },
  {
    label: "Delivery",
    items: [
      item("Testing and Security", "testing-security", ShieldCheck, "Automated testing and security results tied to requirements and code.", [
        "Test generation and execution results",
        "Security scanning findings",
      ], true), // Phase 7A.2: Testing section implemented; Security pending
      item("DevOps and Release Readiness", "devops-release", Rocket, "CI/CD status and evidence-based release readiness.", [
        "CI/CD pipeline status",
        "Evidence-based release readiness assessment",
      ]),
    ],
  },
  {
    label: "Research and system",
    items: [
      item("Research Evaluation", "research-evaluation", FlaskConical, "Comparative experiments and evaluation of the platform.", [
        "Methodology-aware vs. baseline orchestration experiments",
        "Evaluation reports",
      ], true), // Phase 9B: implemented
      item("Settings", "settings", Settings, "Account, workspace and integration settings.", [
        "Profile and preferences",
        "Workspace and integration configuration",
      ]),
    ],
  },
];

export const allNavItems: NavItem[] = navGroups.flatMap((group) => group.items);

export const placeholderModules: NavItem[] = allNavItems.filter((entry) => !entry.implemented);

export function getNavItemBySlug(slug: string) {
  return allNavItems.find((entry) => entry.slug === slug);
}

export function getNavGroupLabel(entry: NavItem) {
  return navGroups.find((group) => group.items.includes(entry))?.label;
}
