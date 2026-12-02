import { ApiError } from "@/lib/api-client";

export const selectClass = "h-10 w-full rounded-md border border-input bg-card px-3 text-sm";
export const areaClass = "min-h-28 w-full rounded-md border border-input bg-card p-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function errMessage(e: unknown): string {
  if (e instanceof ApiError) {
    const detail = e.details ? Object.values(e.details).flat().join(" ") : "";
    return detail || e.message;
  }
  return e instanceof Error ? e.message : "Something went wrong.";
}

/** True when the backend or the ML service itself cannot be reached / is not deployed. */
export function isUnavailable(e: unknown): boolean {
  return e instanceof ApiError && (e.isNetworkError || [404, 502, 503, 504].includes(e.status) || /UNAVAILABLE|ML_ENDPOINT_NOT_FOUND/i.test(e.code));
}

export function fmt(value: number | undefined | null, digits = 4): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toFixed(digits) : "—";
}

export function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-md border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** Parses a user-typed number. Returns null for blank / non-numeric / non-finite input (never silently 0). */
export function parseNumber(raw: string): number | null {
  const t = raw.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
