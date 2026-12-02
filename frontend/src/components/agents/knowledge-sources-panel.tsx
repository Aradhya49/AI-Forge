"use client";

import { BookOpen } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { KnowledgeTrace } from "@/types/knowledge";

/**
 * Phase 4: shows which project knowledge an agent run retrieved and used.
 * Standalone and prop-driven so Agent Studio changes from Phase 3B never conflict with it. Usage:
 *   <KnowledgeSourcesPanel execution={execution} />
 * where `execution` is any AgentExecution whose `output.knowledge` was written by an agent (renders nothing otherwise).
 */
export function KnowledgeSourcesPanel({ execution }: { execution?: { output?: unknown } | null }) {
  const output = execution?.output as { knowledge?: KnowledgeTrace | null } | null | undefined;
  const k = output?.knowledge;
  if (!k) return null;

  const used = k.sources.filter((s) => s.used);
  const notUsed = k.sources.filter((s) => !s.used);
  const headline =
    k.status === "used"
      ? `${used.length} passage${used.length === 1 ? "" : "s"} from ${new Set(used.map((s) => s.documentId)).size} document${new Set(used.map((s) => s.documentId)).size === 1 ? "" : "s"} added to the prompt`
      : k.status === "empty_knowledge_base"
        ? "No project knowledge was available (the Knowledge Base is empty)"
        : k.status === "low_relevance"
          ? "Documents exist, but nothing was relevant enough to use"
          : k.status === "disabled"
            ? "Project knowledge is disabled on the server"
            : "Project knowledge could not be retrieved";

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="flex items-center gap-2 text-base"><BookOpen className="size-4" aria-hidden /> Project knowledge used</CardTitle>
          <Badge variant={k.status === "used" ? "success" : k.status === "error" ? "destructive" : "outline"}>{k.status.replaceAll("_", " ")}</Badge>
        </div>
        <CardDescription>
          {headline}.{k.status === "used" ? ` ${k.usedChars.toLocaleString()} of ${k.maxContextChars.toLocaleString()} characters${k.contextTruncated ? " (truncated)" : ""}.` : ""}
          {k.message && k.status !== "used" ? ` ${k.message}` : ""}
        </CardDescription>
      </CardHeader>
      {k.sources.length > 0 && (
        <CardContent className="space-y-3">
          {[...used, ...notUsed].map((s, i) => (
            <div key={`${s.documentId}-${s.chunkIndex}-${i}`} className="rounded-md border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{s.documentTitle}</span>
                <span className="text-xs text-muted-foreground">section {s.chunkIndex + 1}{s.pageStart ? ` · page ${s.pageStart}` : ""}</span>
                <Badge variant="outline">relevance {s.score.toFixed(2)}</Badge>
                <Badge variant={s.used ? "success" : "outline"}>{s.used ? "used in prompt" : "below threshold"}</Badge>
                {s.flagged && <Badge variant="warning">instruction-like text removed</Badge>}
              </div>
              <p className="mt-1.5 text-muted-foreground">{s.excerpt}</p>
            </div>
          ))}
        </CardContent>
      )}
    </Card>
  );
}
