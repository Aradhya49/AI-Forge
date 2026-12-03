import { Suspense } from "react";
import type { Metadata } from "next";
import { TestingView } from "@/components/testing/testing-view";

export const metadata: Metadata = { title: "Testing and Security" };

export default function TestingSecurityPage() {
  return (
    <Suspense fallback={null}>
      <TestingView />
    </Suspense>
  );
}
