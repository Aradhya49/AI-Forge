"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Plus, FolderKanban } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { api, ApiError } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { METHODOLOGY_LABELS, PROJECT_STATUS_LABELS, type Project, type ProjectStatus, type SdlcMethodology } from "@/types";

const selectClass = "h-10 w-full rounded-md border border-input bg-card px-3 text-sm";
const initial = { name: "", description: "", methodology: "agile_scrum" as SdlcMethodology, status: "planning" as ProjectStatus };
function message(e: unknown) {
  if (e instanceof ApiError && e.details) return Object.values(e.details).flat().join(" ") || e.message;
  return e instanceof Error ? e.message : "Something went wrong.";
}

export function ProjectsView() {
  const { user, status: authStatus } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [methodFilter, setMethodFilter] = useState("");
  const [editing, setEditing] = useState<Project | null>(null);
  const [viewing, setViewing] = useState<Project | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  useEffect(() => {
    if (!user) { setProjects([]); setLoading(false); return; }
    let cancelled = false;
    setLoading(true); setError("");
    async function load() {
      try {
        const first = await api.projects.list({ page: 1, pageSize: 100 });
        const all = [...first.items];
        for (let page = 2; page <= Math.ceil(first.total / first.pageSize); page++) {
          if (cancelled) return;
          all.push(...(await api.projects.list({ page, pageSize: 100 })).items);
        }
        if (!cancelled) setProjects(all);
      } catch (e) { if (!cancelled) setError(message(e)); }
      finally { if (!cancelled) setLoading(false); }
    }
    void load();
    return () => { cancelled = true; };
  }, [user, revision]);
  function start(project?: Project) {
    setEditing(project ?? null); setViewing(null); setFormError(""); setNotice("");
    setForm(project ? { name: project.name, description: project.description, methodology: project.methodology, status: project.status } : initial);
    setOpen(true);
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setFormError("");
    if (form.name.trim().length < 2) { setFormError("Enter a project name of at least two characters."); return; }
    setBusy(true);
    try {
      const input = { name: form.name.trim(), description: form.description.trim(), methodology: form.methodology };
      if (editing) await api.projects.update(editing.id, { ...input, status: form.status });
      else await api.projects.create(input);
      setOpen(false); setNotice(editing ? "Project updated." : "Project created."); setRevision(v => v + 1);
    } catch (e) { setFormError(message(e)); } finally { setBusy(false); }
  }
  async function remove(project: Project) {
    if (!window.confirm(`Permanently delete ${project.name}? This cannot be undone.`)) return;
    setBusy(true); setError(""); setNotice("");
    try { await api.projects.remove(project.id); setViewing(null); setNotice("Project deleted."); setRevision(v => v + 1); }
    catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  const visible = projects.filter(p => (!filter || p.status === filter) && (!methodFilter || p.methodology === methodFilter) && `${p.name} ${p.description}`.toLowerCase().includes(search.trim().toLowerCase()));
  if (authStatus === "loading") return <p role="status">Checking your session…</p>;
  if (!user) return <div className="space-y-3"><h1 className="text-2xl font-semibold">Projects</h1><p>Sign in to manage your projects.</p><Button asChild><Link href="/login?next=/projects">Sign in</Link></Button></div>;
  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-semibold tracking-tight">Projects</h1><p className="mt-1 text-sm text-muted-foreground">Manage your software projects and delivery methodologies.</p></div><Button disabled={busy} onClick={() => start()}><Plus /> New project</Button></div>
    {notice && <p role="status" className="rounded-md border p-3 text-sm">{notice}</p>}
    {error && <div role="alert" className="rounded-md border border-destructive p-3 text-sm">{error} <Button variant="outline" size="sm" onClick={() => setRevision(v => v + 1)}>Reload</Button></div>}
    {open && <form onSubmit={save} className="space-y-4 rounded-lg border bg-card p-5">
      <h2 className="text-lg font-semibold">{editing ? "Edit project" : "Create project"}</h2>
      {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
      <fieldset disabled={busy} className="space-y-4">
        <label className="block space-y-1 text-sm"><span>Project name</span><Input required minLength={2} maxLength={120} value={form.name} onChange={e => setForm({...form, name:e.target.value})} /></label>
        <label className="block space-y-1 text-sm"><span>Description</span><textarea className="min-h-24 w-full rounded-md border border-input bg-card p-3 text-sm" maxLength={2000} value={form.description} onChange={e => setForm({...form, description:e.target.value})} /></label>
        <label className="block space-y-1 text-sm"><span>SDLC methodology</span><select className={selectClass} value={form.methodology} onChange={e => setForm({...form, methodology:e.target.value as SdlcMethodology})}>{Object.entries(METHODOLOGY_LABELS).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        {editing && <label className="block space-y-1 text-sm"><span>Status</span><select className={selectClass} value={form.status} onChange={e => setForm({...form, status:e.target.value as ProjectStatus})}>{Object.entries(PROJECT_STATUS_LABELS).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>}
        <div className="flex gap-2"><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save project"}</Button><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button></div>
      </fieldset>
    </form>}
    {viewing && <section className="space-y-3 rounded-lg border bg-card p-5"><div className="flex justify-between gap-3"><h2 className="text-lg font-semibold">{viewing.name}</h2><Button variant="outline" size="sm" onClick={() => setViewing(null)}>Close</Button></div><p className="whitespace-pre-wrap break-words text-sm">{viewing.description || "No description provided."}</p><p className="text-sm text-muted-foreground">{METHODOLOGY_LABELS[viewing.methodology]} · {PROJECT_STATUS_LABELS[viewing.status]}</p><p className="text-sm">Current phase: {viewing.currentPhase || "Not started"}</p><p className="text-sm">Created: {new Date(viewing.createdAt).toLocaleDateString()}</p></section>}
    <div className="grid gap-3 sm:grid-cols-3"><Input aria-label="Search projects" placeholder="Search projects…" value={search} onChange={e => setSearch(e.target.value)} /><select aria-label="Filter by status" className={selectClass} value={filter} onChange={e => setFilter(e.target.value)}><option value="">All statuses</option>{Object.entries(PROJECT_STATUS_LABELS).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select><select aria-label="Filter by methodology" className={selectClass} value={methodFilter} onChange={e => setMethodFilter(e.target.value)}><option value="">All methodologies</option>{Object.entries(METHODOLOGY_LABELS).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></div>
    {loading ? <p role="status" className="text-sm text-muted-foreground">Loading projects…</p> : !error && visible.length === 0 ? <div className="rounded-lg border p-10 text-center"><FolderKanban className="mx-auto mb-3 size-8 text-muted-foreground"/><p>{projects.length ? "No matching projects" : "No projects yet"}</p><p className="mt-1 text-sm text-muted-foreground">{projects.length ? "Try changing your filters." : "Create a project to get started."}</p></div> : <div className="grid gap-4 xl:grid-cols-2">{visible.map(p => { const manageable = p.ownerId === user.id || user.role === "admin"; return <article key={p.id} className="min-w-0 space-y-3 rounded-lg border bg-card p-5"><div className="flex flex-wrap items-start justify-between gap-2"><h2 className="break-all font-semibold">{p.name}</h2><Badge variant="outline">{PROJECT_STATUS_LABELS[p.status]}</Badge></div><p className="text-sm text-muted-foreground">{METHODOLOGY_LABELS[p.methodology]}</p><p className="line-clamp-3 break-words text-sm">{p.description || "No description provided."}</p><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={() => {setViewing(p); setOpen(false);}}>View</Button>{manageable && <><Button size="sm" variant="outline" disabled={busy} onClick={() => start(p)}>Edit</Button><Button size="sm" variant="destructive" disabled={busy} onClick={() => void remove(p)}>Delete</Button></>}</div></article>; })}</div>}
  </div>;
}
