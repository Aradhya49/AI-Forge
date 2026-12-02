"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CATEGORIES, LEVELS, PRIORITY_LABELS, SECTIONS, type FieldDef } from "@/lib/requirements-schema";
import type { RequirementItem, RequirementsContent } from "@/types/agents";

const selectClass = "h-10 w-full rounded-md border border-input bg-card px-3 text-sm";
const areaClass = "min-h-16 w-full rounded-md border border-input bg-card p-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function RefsInput({ value, onCommit, label }: { value: string[]; onCommit: (v: string[]) => void; label: string }) {
  const [textValue, setTextValue] = useState(value.join(", "));
  return (
    <Input
      aria-label={label}
      value={textValue}
      placeholder="FR-001, FR-002"
      onChange={(e) => setTextValue(e.target.value)}
      onBlur={() => onCommit(textValue.split(",").map((s) => s.trim()).filter(Boolean))}
    />
  );
}

function Field({ def, item, onChange }: { def: FieldDef; item: RequirementItem; onChange: (v: unknown) => void }) {
  const raw = item[def.name];
  const value = typeof raw === "string" ? raw : "";
  const label = `${def.label}${def.optional ? " (optional)" : ""}`;
  let control: React.ReactNode;
  switch (def.kind) {
    case "text": control = <Input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />; break;
    case "long": control = <textarea aria-label={label} className={areaClass} value={value} onChange={(e) => onChange(e.target.value)} />; break;
    case "ref": control = <Input aria-label={label} value={value} placeholder="FR-001" onChange={(e) => onChange(e.target.value)} />; break;
    case "refs": control = <RefsInput label={label} value={Array.isArray(raw) ? (raw as string[]) : []} onCommit={onChange} />; break;
    case "priority": control = <select aria-label={label} className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>{Object.entries(PRIORITY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>; break;
    case "level": control = <select aria-label={label} className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>{LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</select>; break;
    case "category": control = <select aria-label={label} className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>{CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select>; break;
  }
  return <label className="block space-y-1 text-xs text-muted-foreground"><span>{label}</span>{control}</label>;
}

const defaults: Record<string, unknown> = { priority: "should", likelihood: "medium", impact: "medium", category: "other" };

export function RequirementsEditor({
  initial, busy, errors, onSave, onCancel,
}: {
  initial: RequirementsContent;
  busy: boolean;
  errors: string[];
  onSave: (content: RequirementsContent, note: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<RequirementsContent>(() => JSON.parse(JSON.stringify(initial)) as RequirementsContent);
  const [note, setNote] = useState("");

  const update = (key: (typeof SECTIONS)[number]["key"], index: number, name: string, value: unknown) =>
    setDraft((d) => ({ ...d, [key]: d[key].map((it, i) => (i === index ? { ...it, [name]: value } : it)) }));

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => { e.preventDefault(); onSave(draft, note); }}
    >
      <p className="text-sm text-muted-foreground">
        Saving creates a new draft version; existing IDs are kept. New items receive their ID automatically. Removing an item that another item links to is rejected.
      </p>
      {errors.length > 0 && (
        <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
          <p className="font-medium">Please fix the following:</p>
          <ul className="mt-1 list-disc pl-5 text-muted-foreground">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}
      <Card>
        <CardHeader><CardTitle>Summary</CardTitle></CardHeader>
        <CardContent><textarea aria-label="Summary" className={areaClass} value={draft.summary} onChange={(e) => setDraft({ ...draft, summary: e.target.value })} /></CardContent>
      </Card>
      {SECTIONS.map((section) => (
        <Card key={section.key}>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>{section.title}</CardTitle>
            <Button type="button" size="sm" variant="outline" onClick={() => setDraft((d) => ({ ...d, [section.key]: [...d[section.key], Object.fromEntries(section.fields.filter((f) => f.name in defaults).map((f) => [f.name, defaults[f.name]]))] }))}>
              <Plus /> Add {section.singular}
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {draft[section.key].length === 0 && <p className="text-sm text-muted-foreground">None.</p>}
            {draft[section.key].map((item, index) => (
              <div key={item.id ?? `new-${index}`} className="space-y-2 rounded-md border p-3">
                <div className="flex items-center justify-between">
                  <code className="text-xs text-muted-foreground">{item.id ?? "New item (ID assigned on save)"}</code>
                  <Button type="button" size="sm" variant="ghost" aria-label={`Remove ${item.id ?? section.singular}`} onClick={() => setDraft((d) => ({ ...d, [section.key]: d[section.key].filter((_, i) => i !== index) }))}>
                    <Trash2 /> Remove
                  </Button>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {section.fields.map((f) => (
                    <div key={f.name} className={["long", "refs"].includes(f.kind) ? "sm:col-span-2" : ""}>
                      <Field def={f} item={item} onChange={(v) => update(section.key, index, f.name, v)} />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ))}
      <label className="block space-y-1 text-sm"><span>Change note (optional)</span><Input maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save as new draft version"}</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
