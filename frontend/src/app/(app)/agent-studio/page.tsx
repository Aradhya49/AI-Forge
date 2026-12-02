import { Suspense } from "react";
import type { Metadata } from "next";
import { AgentStudioView } from "@/components/agents/agent-studio-view";

export const metadata: Metadata = { title: "AI Agent Studio" };

export default function AgentStudioPage() {
  return (
    <Suspense fallback={null}>
      <AgentStudioView />
    </Suspense>
  );
}
