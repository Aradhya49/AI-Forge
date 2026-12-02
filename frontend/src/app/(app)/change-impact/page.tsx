import { Suspense } from "react";
import type { Metadata } from "next";
import { ChangeImpactView } from "@/components/change-impact/change-impact-view";

export const metadata: Metadata = { title: "Change Impact Analysis" };

export default function ChangeImpactPage() {
  return (
    <Suspense fallback={null}>
      <ChangeImpactView />
    </Suspense>
  );
}
