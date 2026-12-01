"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "@/components/shared/logo";
import { navGroups } from "@/lib/navigation";
import { cn } from "@/lib/utils";

interface SidebarProps {
  collapsed?: boolean;
  onNavigate?: () => void;
}

export function Sidebar({ collapsed = false, onNavigate }: SidebarProps) {
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className={cn("flex h-14 shrink-0 items-center border-b", collapsed ? "justify-center px-2" : "px-4")}>
        <Logo href="/dashboard" showWordmark={!collapsed} />
      </div>
      <nav aria-label="Main" className="flex-1 overflow-y-auto overflow-x-hidden px-2 py-3">
        {navGroups.map((group) => (
          <div key={group.label} className="mb-4 last:mb-0">
            {collapsed ? (
              <div aria-hidden className="mx-2 mb-2 border-t" />
            ) : (
              <p className="px-2.5 pb-1 text-xs font-medium text-muted-foreground">{group.label}</p>
            )}
            <ul className="space-y-0.5">
              {group.items.map(({ title, href, icon: Icon, implemented }) => {
                const active = pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      onClick={onNavigate}
                      title={collapsed ? title : undefined}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "group relative flex h-9 items-center gap-2.5 rounded-md text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        collapsed ? "justify-center px-0" : "px-2.5",
                        active
                          ? "bg-accent font-medium text-foreground"
                          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                      )}
                    >
                      {active ? <span aria-hidden className="absolute left-0 top-2 h-5 w-0.5 rounded-full bg-primary" /> : null}
                      <Icon className="size-4 shrink-0" aria-hidden />
                      {collapsed ? <span className="sr-only">{title}</span> : <span className="truncate">{title}</span>}
                      {!collapsed && !implemented ? (
                        <span aria-hidden title="Pending module" className="ml-auto size-1.5 shrink-0 rounded-full bg-muted-foreground/40" />
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      {!collapsed ? (
        <p className="border-t px-4 py-3 text-xs text-muted-foreground">
          <span aria-hidden className="mr-1.5 inline-block size-1.5 rounded-full bg-muted-foreground/40 align-middle" />
          Pending module
        </p>
      ) : null}
    </div>
  );
}
