import { Suspense } from "react";
import type { Metadata } from "next";
import { TraceabilityView } from "@/components/traceability/traceability-view";

export const metadata: Metadata = { title: "Artifact Traceability" };

export default function TraceabilityPage() {
  return (
    <Suspense fallback={null}>
      <TraceabilityView />
    </Suspense>
  );
}
