import { Suspense } from "react";
import type { Metadata } from "next";
import { KnowledgeBaseView } from "@/components/knowledge/knowledge-base-view";

export const metadata: Metadata = { title: "Knowledge Base" };

export default function KnowledgeBasePage() {
  return (
    <Suspense fallback={null}>
      <KnowledgeBaseView />
    </Suspense>
  );
}
