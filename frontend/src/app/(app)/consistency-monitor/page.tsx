import { Suspense } from "react";
import type { Metadata } from "next";
import { ConsistencyView } from "@/components/consistency/consistency-view";

export const metadata: Metadata = { title: "Consistency Monitor" };

export default function ConsistencyMonitorPage() {
  return (
    <Suspense fallback={null}>
      <ConsistencyView />
    </Suspense>
  );
}
