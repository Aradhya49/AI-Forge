"use client";

import { useState, type ReactNode } from "react";
import { AlertTriangle, Copy, Download, FileCode2, Pencil } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ArtifactContent, ArtifactFile, ArtifactType } from "@/types";


const textareaClass = "min-h-64 w-full rounded-md border border-input bg-card p-3 font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const sevVariant = { critical: "destructive", high: "destructive", medium: "warning", low: "default", info: "outline" } as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-3 rounded-md border border-warning/30 bg-warning/10 p-3 text-sm">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      <p>{children}</p>
    </div>
  );
}

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">None.</p>;
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-left text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>{head.map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r, i) => <tr key={i} className="align-top">{r.map((c, j) => <td key={j} className="px-3 py-2">{c}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

const List = ({ items }: { items?: string[] }) => (items && items.length ? <ul className="list-disc space-y-1 pl-5 text-sm">{items.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="text-sm text-muted-foreground">None.</p>);
const Ids = ({ ids }: { ids?: string[] }) => (ids && ids.length ? <span className="font-mono text-xs">{ids.join(", ")}</span> : <span className="text-muted-foreground">—</span>);
const Code = ({ children }: { children: string }) => <pre className="max-h-72 overflow-auto rounded-md border bg-muted/40 p-3 text-xs">{children}</pre>;

/** File list and content of generated files. Never executes anything; content is shown as plain text. */
export function FileViewer({ files, editable, busy, onSaveFile }: { files: ArtifactFile[]; editable?: boolean; busy?: boolean; onSaveFile?: (path: string, content: string) => void }) {
  const [selected, setSelected] = useState(files[0]?.path ?? "");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const file = files.find((f) => f.path === selected) ?? files[0];
  if (!file) return <p className="text-sm text-muted-foreground">No files.</p>;

  const saveBlob = () => {
    const url = URL.createObjectURL(new Blob([file.content], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = file.path.split("/").pop() || "file.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid gap-3 md:grid-cols-[minmax(0,14rem)_1fr]">
      <ul className="max-h-80 space-y-1 overflow-auto rounded-md border p-1 text-sm" aria-label="Generated files">
        {files.map((f) => (
          <li key={f.path}>
            <button type="button" onClick={() => { setSelected(f.path); setEditing(false); }} className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-muted ${f.path === file.path ? "bg-muted font-medium" : ""}`}>
              <FileCode2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="break-all">{f.path}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="break-all font-mono text-xs">{file.path}</span>
          <Badge variant="outline">{file.language}</Badge>
          {file.kind && <Badge variant="outline">{file.kind}</Badge>}
          <span className="ml-auto flex gap-2">
            <Button size="sm" variant="outline" onClick={() => void navigator.clipboard?.writeText(file.content)}><Copy /> Copy</Button>
            <Button size="sm" variant="outline" onClick={saveBlob}><Download /> File</Button>
            {editable && !editing && <Button size="sm" variant="outline" onClick={() => { setDraft(file.content); setEditing(true); }}><Pencil /> Edit file</Button>}
          </span>
        </div>
        {file.purpose && <p className="text-xs text-muted-foreground">{file.purpose}</p>}
        {editing ? (
          <div className="space-y-2">
            <textarea className={textareaClass} spellCheck={false} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={`Edit ${file.path}`} />
            <div className="flex gap-2">
              <Button size="sm" disabled={busy || draft === file.content} onClick={() => { onSaveFile?.(file.path, draft); setEditing(false); }}>Save as new draft version</Button>
              <Button size="sm" variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
            </div>
          </div>
        ) : (
          <pre className="max-h-96 overflow-auto rounded-md border bg-muted/40 p-3 text-xs"><code>{file.content}</code></pre>
        )}
      </div>
    </div>
  );
}

interface ViewerProps {
  type: ArtifactType;
  content: ArtifactContent;
  editable?: boolean;
  busy?: boolean;
  onSaveFile?: (path: string, content: string) => void;
}

export function ArtifactViewer({ type, content: c, editable, busy, onSaveFile }: ViewerProps) {
  const files = (c.files ?? []) as ArtifactFile[];
  const fileBlock = files.length ? <Section title={`Files (${files.length})`}><FileViewer files={files} editable={editable} busy={busy} onSaveFile={onSaveFile} /></Section> : null;
  const summary = c.summary ? <p className="text-sm">{c.summary}</p> : null;

  switch (type) {
    case "planning":
      return (
        <div className="space-y-5">
          {summary}
          <Notice>{c.estimateDisclosure}</Notice>
          <p className="text-sm text-muted-foreground">{c.totals?.tasks} tasks · about {c.totals?.totalHours} hours (rough estimate)</p>
          <Section title="Milestones"><Table head={["ID", "Milestone", "Target", "Tasks"]} rows={(c.milestones ?? []).map((m: any) => [<span key="i" className="font-mono text-xs">{m.id}</span>, <div key="t"><p className="font-medium">{m.title}</p><p className="text-xs text-muted-foreground">{m.description}</p></div>, m.targetPhase || "—", <Ids key="k" ids={m.taskIds} />])} /></Section>
          <Section title="Tasks"><Table head={["ID", "Task", "Type", "Priority", "Est. hours", "Depends on", "Requirements"]} rows={(c.tasks ?? []).map((t: any) => [<span key="i" className="font-mono text-xs">{t.id}</span>, <div key="t"><p className="font-medium">{t.title}</p><p className="text-xs text-muted-foreground">{t.description}</p></div>, t.type, <Badge key="p" variant={t.priority === "must" ? "default" : "outline"}>{t.priority}</Badge>, <span key="h" title={`${t.estimate?.confidence} confidence: ${t.estimate?.rationale}`}>{t.estimate?.hours} ({t.estimate?.confidence})</span>, <Ids key="d" ids={t.dependsOn} />, <Ids key="r" ids={t.requirementIds} />])} /></Section>
          <Section title="Sprint / iteration plan"><Table head={["ID", "Name", "Kind", "Goal", "Tasks"]} rows={(c.sprints ?? []).map((s: any) => [<span key="i" className="font-mono text-xs">{s.id}</span>, s.name, s.kind, s.goal, <Ids key="t" ids={s.taskIds} />])} /></Section>
          <Section title="Risks"><List items={(c.risks ?? []).map((r: any) => `${r.description}${r.mitigation ? ` Mitigation: ${r.mitigation}` : ""}`)} /></Section>
          <Section title="Assumptions"><List items={c.assumptions} /></Section>
        </div>
      );
    case "architecture":
      return (
        <div className="space-y-5">
          {summary}
          <p className="text-sm text-muted-foreground">Style: {c.style}</p>
          <Section title="Components"><Table head={["ID", "Component", "Type", "Technologies", "Depends on", "Requirements"]} rows={(c.components ?? []).map((x: any) => [<span key="i" className="font-mono text-xs">{x.id}</span>, <div key="n"><p className="font-medium">{x.name}</p><p className="text-xs text-muted-foreground">{x.responsibility}</p></div>, x.type, (x.technologies ?? []).join(", ") || "—", <Ids key="d" ids={x.dependsOn} />, <Ids key="r" ids={x.requirementIds} />])} /></Section>
          <Section title="Technology recommendations"><Table head={["Layer", "Choice", "Rationale", "Alternatives"]} rows={(c.techStack ?? []).map((t: any) => [t.layer, <span key="c" className="font-medium">{t.choice}</span>, t.rationale, (t.alternatives ?? []).join(", ") || "—"])} /></Section>
          <Section title="Database schema">
            {(c.dataModel ?? []).length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : (c.dataModel as any[]).map((e) => (
              <div key={e.id} className="space-y-1">
                <p className="text-sm"><span className="font-mono text-xs">{e.id}</span> <span className="font-medium">{e.name}</span> <span className="text-muted-foreground">{e.description}</span></p>
                <Table head={["Field", "Type", "Required", "Description"]} rows={(e.fields ?? []).map((f: any) => [<span key="n" className="font-mono text-xs">{f.name}</span>, f.type, f.required ? "yes" : "no", f.description || "—"])} />
                {(e.relations ?? []).length > 0 && <p className="text-xs text-muted-foreground">Relations: {e.relations.join("; ")}</p>}
              </div>
            ))}
          </Section>
          <Section title="API specification"><Table head={["ID", "Method", "Path", "Auth", "Description", "Request / response"]} rows={(c.apiEndpoints ?? []).map((a: any) => [<span key="i" className="font-mono text-xs">{a.id}</span>, <Badge key="m" variant="outline">{a.method}</Badge>, <span key="p" className="font-mono text-xs">{a.path}</span>, a.auth, a.description, <span key="rr" className="text-xs">{a.request || "—"} → {a.response || "—"}</span>])} /></Section>
          <Section title="Architecture decisions">{(c.decisions ?? []).map((d: any) => <div key={d.id} className="rounded-md border p-3 text-sm"><p className="font-medium"><span className="font-mono text-xs">{d.id}</span> {d.title} <Badge variant="outline">{d.status}</Badge></p><p className="mt-1"><strong>Context:</strong> {d.context}</p><p><strong>Decision:</strong> {d.decision}</p>{d.consequences && <p><strong>Consequences:</strong> {d.consequences}</p>}</div>)}</Section>
          {(c.nfrAddressing ?? []).length > 0 && <Section title="Non-functional requirements"><Table head={["Requirement", "Approach"]} rows={c.nfrAddressing.map((n: any) => [<span key="r" className="font-mono text-xs">{n.requirementId}</span>, n.approach])} /></Section>}
          {c.diagram && <Section title="Diagram (Mermaid source)"><Code>{c.diagram}</Code></Section>}
          {(c.risks ?? []).length > 0 && <Section title="Risks"><List items={c.risks} /></Section>}
        </div>
      );
    case "source_code":
      return (
        <div className="space-y-5">
          {summary}
          <Notice>{c.execution?.note} Stack: {c.stack?.language}{c.stack?.framework ? ` / ${c.stack.framework}` : ""}{c.stack?.runtime ? ` / ${c.stack.runtime}` : ""}.</Notice>
          {fileBlock}
          <Section title="Dependencies"><Table head={["Package", "Version", "Purpose"]} rows={(c.dependencies ?? []).map((d: any) => [<span key="n" className="font-mono text-xs">{d.name}{d.dev ? " (dev)" : ""}</span>, d.version || "—", d.purpose || "—"])} /></Section>
          <div className="grid gap-4 md:grid-cols-2">
            <Section title="Setup instructions"><List items={c.setupInstructions} /></Section>
            <Section title="Run instructions"><List items={c.runInstructions} /></Section>
          </div>
          {(c.notes ?? []).length > 0 && <Section title="Notes"><List items={c.notes} /></Section>}
          {(c.limitations ?? []).length > 0 && <Section title="Limitations"><List items={c.limitations} /></Section>}
        </div>
      );
    case "test_suite":
      return (
        <div className="space-y-5">
          {summary}
          <Notice>{c.execution?.note} Status: <strong>{String(c.execution?.status).replaceAll("_", " ")}</strong>.</Notice>
          <p className="text-sm">{c.strategy}</p>
          <p className="text-sm text-muted-foreground">Requirement coverage by these generated tests: {c.coverage?.requirementsCovered} of {c.coverage?.requirementsInScope}{(c.coverage?.uncoveredRequirementIds ?? []).length ? ` · not covered: ${c.coverage.uncoveredRequirementIds.join(", ")}` : ""}</p>
          <Section title="Test cases"><Table head={["ID", "Test", "Type", "Priority", "Expected result", "Requirements", "Code under test"]} rows={(c.cases ?? []).map((t: any) => [<span key="i" className="font-mono text-xs">{t.id}</span>, <div key="t"><p className="font-medium">{t.title}</p><ol className="list-decimal pl-4 text-xs text-muted-foreground">{(t.steps ?? []).map((s: string, i: number) => <li key={i}>{s}</li>)}</ol></div>, t.type.replace("_", " "), t.priority, t.expected, <Ids key="r" ids={t.requirementIds} />, <Ids key="c" ids={t.codeFilePaths} />])} /></Section>
          {fileBlock}
        </div>
      );
    case "security_report":
      return (
        <div className="space-y-5">
          {summary}
          <Notice>{c.verification?.disclosure}</Notice>
          <div className="flex flex-wrap gap-2 text-sm">{Object.entries(c.counts ?? {}).map(([k, v]) => <Badge key={k} variant={sevVariant[k as keyof typeof sevVariant]}>{k}: {String(v)}</Badge>)}</div>
          <p className="text-xs text-muted-foreground">Analysed: requirements{c.scope?.architecture ? ", architecture" : ""}{c.scope?.code ? ", generated code" : ""}{c.scope?.devops ? ", devops configuration" : ""}. Scanner results: none.</p>
          <Section title="Findings (AI analysis, unverified)">
            {(c.findings ?? []).length === 0 && <p className="text-sm text-muted-foreground">No findings reported.</p>}
            {(c.findings ?? []).map((f: any) => (
              <div key={f.id} className="space-y-1 rounded-md border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs">{f.id}</span><Badge variant={sevVariant[f.severity as keyof typeof sevVariant]}>{f.severity}</Badge><span className="font-medium">{f.title}</span>{f.cwe && <Badge variant="outline">{f.cwe}</Badge>}<Badge variant="outline">{f.status.replace("_", " ")}</Badge><Badge variant="outline">{f.confidence} confidence</Badge></div>
                {f.category && <p className="text-xs text-muted-foreground">{f.category}</p>}
                <p>{f.description}</p>
                {(f.affected ?? []).length > 0 && <p className="text-xs"><strong>Affected:</strong> {f.affected.map((a: any) => `${a.kind}: ${a.ref}${a.referenceExists === false ? " (not found in artifacts)" : ""}`).join("; ")}</p>}
                {f.evidence && <p className="text-xs"><strong>Evidence:</strong> {f.evidence}</p>}
                <p><strong>Remediation:</strong> {f.remediation}</p>
              </div>
            ))}
          </Section>
          {(c.positives ?? []).length > 0 && <Section title="Done well"><List items={c.positives} /></Section>}
        </div>
      );
    case "documentation":
      return <div className="space-y-5">{summary}{fileBlock}</div>;
    case "devops_config":
      return (
        <div className="space-y-5">
          {summary}
          <Notice>{c.deployment?.note} Status: <strong>{String(c.deployment?.status).replaceAll("_", " ")}</strong>.</Notice>
          {(c.prerequisites ?? []).length > 0 && <Section title="Prerequisites"><List items={c.prerequisites} /></Section>}
          {fileBlock}
          <Section title="Environment variables"><Table head={["Name", "Required", "Secret", "Description", "Example (placeholder)"]} rows={(c.environmentVariables ?? []).map((e: any) => [<span key="n" className="font-mono text-xs">{e.name}</span>, e.required ? "yes" : "no", e.secret ? "yes" : "no", e.description, <span key="x" className="font-mono text-xs">{e.example || "—"}</span>])} /></Section>
          <Section title="Deployment instructions">{(c.deploymentSteps ?? []).map((s: any) => <div key={s.order} className="rounded-md border p-3 text-sm"><p className="font-medium">{s.order}. {s.title}</p>{(s.commands ?? []).length > 0 && <Code>{s.commands.join("\n")}</Code>}{s.notes && <p className="mt-1 text-xs text-muted-foreground">{s.notes}</p>}</div>)}</Section>
        </div>
      );
    default:
      return <Code>{JSON.stringify(c, null, 2)}</Code>;
  }
}
