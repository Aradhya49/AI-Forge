import Link from "next/link";
import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground", className)}
      aria-hidden
    >
      <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2.5 20 7v10l-8 4.5L4 17V7z" />
        <path d="M12 8.5v3.5m0 0-3 2.2M12 12l3 2.2" />
      </svg>
    </span>
  );
}

export function Logo({ href = "/", showWordmark = true, className }: { href?: string; showWordmark?: boolean; className?: string }) {
  return (
    <Link
      href={href}
      aria-label="AI-Forge home"
      className={cn("inline-flex items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}
    >
      <LogoMark />
      {showWordmark ? <span className="text-[0.9375rem] font-semibold tracking-tight">AI-Forge</span> : null}
    </Link>
  );
}
