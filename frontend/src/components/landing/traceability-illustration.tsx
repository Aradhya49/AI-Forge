import { cn } from "@/lib/utils";

type NodeState = "changed" | "impacted" | "unaffected";

const nodes: { id: string; label: string; sub: string; x: number; y: number; state: NodeState }[] = [
  { id: "req", label: "Requirement", sub: "REQ-07", x: 16, y: 154, state: "changed" },
  { id: "arch", label: "Architecture", sub: "ADR-03", x: 210, y: 70, state: "impacted" },
  { id: "task", label: "Task", sub: "TASK-21", x: 210, y: 238, state: "impacted" },
  { id: "code", label: "Code", sub: "PR-14", x: 404, y: 40, state: "impacted" },
  { id: "test", label: "Test", sub: "TC-33", x: 404, y: 140, state: "impacted" },
  { id: "doc", label: "Documentation", sub: "DOC-05", x: 404, y: 240, state: "unaffected" },
];

const edges: { d: string; active: boolean }[] = [
  { d: "M146 180 C178 180 178 96 210 96", active: true },
  { d: "M146 180 C178 180 178 264 210 264", active: true },
  { d: "M340 96 C372 96 372 66 404 66", active: true },
  { d: "M340 96 C372 96 372 166 404 166", active: true },
  { d: "M340 264 C372 264 372 166 404 166", active: true },
  { d: "M340 264 C372 264 372 266 404 266", active: false },
];

const stateClass: Record<NodeState, string> = {
  changed: "fill-primary stroke-primary",
  impacted: "fill-primary/10 stroke-primary",
  unaffected: "fill-card stroke-border",
};

/** Static illustration of change propagation through linked artifacts. Not real project output. */
export function TraceabilityIllustration() {
  return (
    <figure className="w-full">
      <div className="rounded-xl border bg-card p-3 sm:p-5">
        <svg viewBox="0 0 560 330" role="img" aria-label="Illustration: a changed requirement and the architecture, task, code and test artifacts linked to it" className="h-auto w-full">
          {edges.map((edge, index) => (
            <path
              key={index}
              d={edge.d}
              fill="none"
              strokeWidth={edge.active ? 2 : 1.5}
              strokeLinecap="round"
              className={cn(
                edge.active ? "stroke-primary/70 animate-trace-flow" : "stroke-border",
              )}
              strokeDasharray={edge.active ? "120" : undefined}
            />
          ))}
          {nodes.map((node) => (
            <g key={node.id}>
              <rect x={node.x} y={node.y} width={130} height={52} rx={9} strokeWidth={1.5} className={stateClass[node.state]} />
              <text
                x={node.x + 14}
                y={node.y + 23}
                fontSize={13}
                fontWeight={600}
                className={node.state === "changed" ? "fill-primary-foreground" : "fill-foreground"}
              >
                {node.label}
              </text>
              <text
                x={node.x + 14}
                y={node.y + 40}
                fontSize={11}
                fontFamily="var(--font-geist-mono), monospace"
                className={node.state === "changed" ? "fill-primary-foreground/80" : "fill-muted-foreground"}
              >
                {node.sub}
              </text>
            </g>
          ))}
        </svg>
        <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-primary" aria-hidden />Changed</span>
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm border border-primary bg-primary/10" aria-hidden />Impacted</span>
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm border bg-card" aria-hidden />Unaffected</span>
        </div>
      </div>
      <figcaption className="mt-2 text-xs text-muted-foreground">
        Illustration only: how a requirement change reaches linked artifacts in the traceability graph.
      </figcaption>
    </figure>
  );
}
