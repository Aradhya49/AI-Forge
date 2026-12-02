import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PRIORITY_LABELS, SECTIONS, type SectionDef } from "@/lib/requirements-schema";
import type { RequirementItem, RequirementsContent } from "@/types/agents";

const priorityVariant: Record<string, "destructive" | "warning" | "default" | "outline"> = { must: "destructive", should: "warning", could: "default", wont: "outline" };
const levelVariant: Record<string, "destructive" | "warning" | "success"> = { high: "destructive", medium: "warning", low: "success" };

const text = (v: unknown) => (typeof v === "string" ? v : "");
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function ItemBody({ section, item }: { section: SectionDef; item: RequirementItem }) {
  if (section.key === "userStories") {
    return (
      <p className="text-sm">
        As a <strong>{text(item.role)}</strong>, I want to {text(item.goal)}, so that {text(item.benefit)}.
        {list(item.requirementIds).length > 0 && <span className="text-muted-foreground"> Linked: {list(item.requirementIds).join(", ")}</span>}
      </p>
    );
  }
  if (section.key === "acceptanceCriteria") {
    return (
      <p className="text-sm">
        <span className="text-muted-foreground">For {text(item.targetId)} · </span>
        <strong>Given</strong> {text(item.given)} <strong>when</strong> {text(item.when)} <strong>then</strong> {text(item.then)}
      </p>
    );
  }
  const title = section.fields[0].name === "title" ? text(item.title) : "";
  return (
    <div className="space-y-1 text-sm">
      {title && <p className="font-medium">{title}</p>}
      {section.fields
        .filter((f) => ["text", "long"].includes(f.kind) && !(f.name === "title"))
        .map((f) => (text(item[f.name]) ? (
          <p key={f.name} className={f.optional ? "text-muted-foreground" : ""}>
            {f.optional && <span className="font-medium">{f.label}: </span>}
            {text(item[f.name])}
          </p>
        ) : null))}
      {list(item.relatedIds).length > 0 && <p className="text-xs text-muted-foreground">Related: {list(item.relatedIds).join(", ")}</p>}
    </div>
  );
}

export function RequirementsViewer({ content }: { content: RequirementsContent }) {
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle>Summary</CardTitle></CardHeader>
        <CardContent><p className="text-sm">{content.summary}</p></CardContent>
      </Card>
      {SECTIONS.map((section) => {
        const items = content[section.key] ?? [];
        return (
          <Card key={section.key}>
            <CardHeader>
              <CardTitle>{section.title} <span className="font-normal text-muted-foreground">({items.length})</span></CardTitle>
              {items.length === 0 && <CardDescription>None recorded.</CardDescription>}
            </CardHeader>
            {items.length > 0 && (
              <CardContent className="px-0">
                <ul className="divide-y border-t">
                  {items.map((item) => (
                    <li key={item.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-start">
                      <code className="w-16 shrink-0 text-xs text-muted-foreground">{item.id}</code>
                      <div className="min-w-0 flex-1"><ItemBody section={section} item={item} /></div>
                      <div className="flex shrink-0 flex-wrap gap-1.5">
                        {text(item.category) && <Badge variant="outline">{text(item.category)}</Badge>}
                        {text(item.priority) && <Badge variant={priorityVariant[text(item.priority)] ?? "outline"}>{PRIORITY_LABELS[text(item.priority)] ?? text(item.priority)}</Badge>}
                        {text(item.likelihood) && <Badge variant={levelVariant[text(item.likelihood)] ?? "outline"}>Likelihood: {text(item.likelihood)}</Badge>}
                        {text(item.impact) && <Badge variant={levelVariant[text(item.impact)] ?? "outline"}>Impact: {text(item.impact)}</Badge>}
                      </div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            )}
          </Card>
        );
      })}
    </div>
  );
}
