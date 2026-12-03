import { Suspense } from "react";
import type { Metadata } from "next";
import { ResearchView } from "@/components/research/research-view";

export const metadata: Metadata = { title: "Research Evaluation" };

export default function ResearchEvaluationPage() {
  return (
    <Suspense fallback={null}>
      <ResearchView />
    </Suspense>
  );
}
