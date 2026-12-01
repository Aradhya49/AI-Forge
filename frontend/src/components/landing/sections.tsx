import Link from "next/link";
import { ArrowRight, BookOpen, Bot, GitCompare, ListChecks, Network, Rocket, TrendingUp, Workflow, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/shared/logo";
import { METHODOLOGY_LABELS } from "@/types";
import { TraceabilityIllustration } from "./traceability-illustration";

export function Hero() {
  return (
    <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[1.05fr_1fr] lg:gap-14 lg:px-8 lg:py-24">
      <div>
        <h1 className="max-w-xl text-4xl font-semibold leading-[1.1] tracking-tight sm:text-[2.75rem]">
          Keep every software artifact consistent, from requirement to release.
        </h1>
        <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
          AI-Forge coordinates specialised AI agents around the delivery methodology your project actually uses, and links
          requirements, tasks, architecture, code, tests and documentation in one versioned graph so a change is traced
          before it breaks something.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Button asChild size="lg">
            <Link href="/register">
              Get started <ArrowRight />
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href="/login">Sign in</Link>
          </Button>
        </div>
        <p className="mt-5 text-sm text-muted-foreground">
         Built for software projects across industries, technologies and development methodologies.
        </p>
      </div>
      <TraceabilityIllustration />
    </section>
  );
}

const capabilities: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Workflow, title: "Methodology-aware orchestration", text: "Agents and approval gates follow Scrum, Waterfall, the V-Model or the hybrid process your team defines." },
  { icon: Bot, title: "Specialised agents", text: "Requirements, planning, architecture, coding, testing, security, documentation, DevOps and review agents share one project context." },
  { icon: BookOpen, title: "Project knowledge", text: "Retrieval over your own documents and decisions keeps agents grounded in the project, not in generic advice." },
  { icon: Network, title: "Artifact traceability", text: "A versioned graph connects requirements, tasks, designs, code, tests, commits and deployments." },
  { icon: GitCompare, title: "Change impact analysis", text: "Ask what happens if a requirement changes and see the affected artifacts before you commit to it." },
  { icon: ListChecks, title: "Consistency monitoring", text: "Catch requirement drift and contradictions between artifacts while the project evolves." },
  { icon: TrendingUp, title: "Engineering intelligence", text: "Effort estimation and defect prediction models built on your project's own history." },
  { icon: Rocket, title: "Release readiness", text: "Test, security and pipeline evidence gathered into a release decision you can inspect." },
];

export function Capabilities() {
  return (
    <section id="capabilities" className="scroll-mt-16 border-t">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8">
        <h2 className="max-w-lg text-2xl font-semibold tracking-tight">What the platform covers</h2>
        <p className="mt-2 max-w-xl text-muted-foreground">
          The platform is delivered module by module. Navigation for every area is already in place.
        </p>
        <dl className="mt-10 grid gap-x-12 gap-y-8 sm:grid-cols-2">
          {capabilities.map(({ icon: Icon, title, text }) => (
            <div key={title} className="flex gap-4">
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-md border bg-card text-primary">
                <Icon className="size-[18px]" aria-hidden />
              </span>
              <div>
                <dt className="font-medium">{title}</dt>
                <dd className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</dd>
              </div>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

export function Methodologies() {
  return (
    <section id="methodologies" className="scroll-mt-16 border-t bg-muted/40">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8">
        <h2 className="max-w-lg text-2xl font-semibold tracking-tight">One platform, any delivery process</h2>
        <p className="mt-2 max-w-xl text-muted-foreground">
          Plans, gates and agent responsibilities adapt to the methodology a project selects, instead of forcing every team into one workflow.
        </p>
        <ul className="mt-8 flex flex-wrap gap-2">
          {Object.values(METHODOLOGY_LABELS).map((label) => (
            <li key={label} className="rounded-md border bg-card px-3 py-1.5 text-sm">
              {label}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function FinalCta() {
  return (
    <section className="border-t">
      <div className="mx-auto flex max-w-6xl flex-col items-start gap-5 px-4 py-16 sm:px-6 lg:px-8">
        <h2 className="max-w-lg text-2xl font-semibold tracking-tight">Start with a project</h2>
        <p className="max-w-xl text-muted-foreground">Create an account, choose a methodology and let the platform build the structure around it.</p>
        <Button asChild size="lg">
          <Link href="/register">
            Get started <ArrowRight />
          </Link>
        </Button>
      </div>
    </section>
  );
}

export function LandingFooter() {
  return (
    <footer className="border-t">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <Logo />
        <p>© {new Date().getFullYear()} AI-Forge. All rights reserved.</p>
      </div>
    </footer>
  );
}
