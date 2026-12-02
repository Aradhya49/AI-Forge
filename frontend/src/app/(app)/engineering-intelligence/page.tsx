import { Suspense } from "react";
import type { Metadata } from "next";
import { MlIntelligenceView } from "@/components/ml/ml-intelligence-view";

export const metadata: Metadata = { title: "ML Intelligence" };

export default function EngineeringIntelligencePage() {
  return (
    <Suspense fallback={null}>
      <MlIntelligenceView />
    </Suspense>
  );
}
