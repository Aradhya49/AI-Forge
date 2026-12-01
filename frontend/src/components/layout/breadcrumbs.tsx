"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { allNavItems } from "@/lib/navigation";

interface Crumb {
  label: string;
  href: string;
}

function titleCase(segment: string) {
  return decodeURIComponent(segment).replace(/[-_]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export function Breadcrumbs() {
  const pathname = usePathname();
  const segments = pathname.split("/").filter(Boolean);
  const root = allNavItems.find((entry) => entry.slug === segments[0]);

  const crumbs: Crumb[] = [];
  if (root && root.slug !== "dashboard") crumbs.push({ label: "Dashboard", href: "/dashboard" });
  if (root) crumbs.push({ label: root.title, href: root.href });
  segments.slice(1).forEach((segment, index) => {
    crumbs.push({ label: titleCase(segment), href: `/${segments.slice(0, index + 2).join("/")}` });
  });
  if (crumbs.length === 0) return null;

  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex items-center gap-1 text-sm text-muted-foreground">
        {crumbs.map((crumb, index) => {
          const isLast = index === crumbs.length - 1;
          return (
            <li key={crumb.href} className={isLast ? "flex min-w-0 items-center" : "hidden items-center gap-1 sm:flex"}>
              {isLast ? (
                <span aria-current="page" className="truncate font-medium text-foreground">
                  {crumb.label}
                </span>
              ) : (
                <>
                  <Link href={crumb.href} className="rounded-sm transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {crumb.label}
                  </Link>
                  <ChevronRight className="size-3.5" aria-hidden />
                </>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
