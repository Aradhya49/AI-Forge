import { Hourglass } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { getNavGroupLabel, type NavItem } from "@/lib/navigation";

/** Reusable placeholder for every module that is not built yet. */
export function ModulePlaceholder({ item }: { item: NavItem }) {
  const Icon = item.icon;
  const group = getNavGroupLabel(item);
  return (
    <div className="mx-auto max-w-2xl py-8 sm:py-14">
      <div className="mb-5 flex items-center gap-3">
        <span className="inline-flex size-10 items-center justify-center rounded-lg border bg-card text-muted-foreground">
          <Icon className="size-5" aria-hidden />
        </span>
        <Badge variant="warning">
          <Hourglass className="size-3" aria-hidden /> Pending
        </Badge>
      </div>
      <h1 className="text-2xl font-semibold tracking-tight">{item.title}</h1>
      <p className="mt-2 text-muted-foreground">{item.description}</p>

      <div className="mt-8 rounded-lg border bg-card p-5">
        <p className="text-sm font-medium">This module has not been built yet</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {group ? `${item.title} is part of the ${group.toLowerCase()} area of AI-Forge. ` : ""}
          It will be delivered in a later development phase. The navigation entry is in place so the layout does not change.
        </p>
        {item.planned.length > 0 ? (
          <>
            <p className="mt-4 text-sm font-medium">Planned scope</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {item.planned.map((entry) => (
                <li key={entry}>{entry}</li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </div>
  );
}
