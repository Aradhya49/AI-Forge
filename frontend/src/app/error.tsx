"use client";

import { ErrorState } from "@/components/shared/error-state";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg items-center px-6">
      <div className="w-full">
        <ErrorState message="An unexpected error occurred while rendering this page." onRetry={reset} />
      </div>
    </main>
  );
}
