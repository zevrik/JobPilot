"use client";

import { BriefcaseBusiness, CornerDownLeft, Moon, Search, type LucideIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";

import { Dialog } from "@/components/ui/dialog";
import { useMatches } from "@/lib/api-client";
import { cn } from "@/lib/utils";

export interface PaletteNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

interface Command {
  id: string;
  group: "Pages" | "Actions" | "Matches";
  label: string;
  hint?: string;
  icon: LucideIcon;
  run: () => void;
}

const MAX_MATCH_RESULTS = 8;

/** Global Ctrl/Cmd+K palette: jump to a page, toggle the theme, or find a match by title. */
export function CommandPalette({
  navItems,
  open,
  onOpenChange,
  onOpenMatch,
}: {
  navItems: readonly PaletteNavItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenMatch: (id: number) => void;
}) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const matches = useMatches(false);
  const [queryText, setQueryText] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  const close = () => {
    onOpenChange(false);
    setQueryText("");
    setActive(0);
  };

  const commands = useMemo<Command[]>(() => {
    const q = queryText.trim().toLowerCase();
    const pages: Command[] = navItems.map((n) => ({
      id: `page:${n.href}`,
      group: "Pages",
      label: n.label,
      icon: n.icon,
      run: () => router.push(n.href),
    }));
    const actions: Command[] = [
      {
        id: "action:theme",
        group: "Actions",
        label: resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode",
        icon: Moon,
        run: () => setTheme(resolvedTheme === "dark" ? "light" : "dark"),
      },
    ];
    const found: Command[] = q
      ? (matches.data ?? [])
          .filter((m) => m.status !== "dismissed" && m.job.title.toLowerCase().includes(q))
          .slice(0, MAX_MATCH_RESULTS)
          .map((m) => ({
            id: `match:${m.id}`,
            group: "Matches",
            label: m.job.title,
            hint: `${m.job.company} · fit ${Math.round(m.score)}`,
            icon: BriefcaseBusiness,
            run: () => onOpenMatch(m.id),
          }))
      : [];
    const matchText = (c: Command) => !q || c.label.toLowerCase().includes(q);
    return [...pages.filter(matchText), ...actions.filter(matchText), ...found];
  }, [queryText, navItems, resolvedTheme, matches.data, router, setTheme, onOpenMatch]);

  const activeIndex = Math.min(active, Math.max(0, commands.length - 1));
  const runAt = (i: number) => {
    const cmd = commands[i];
    if (!cmd) return;
    close();
    cmd.run();
  };

  return (
    <Dialog open={open} onClose={close} title="Command palette" description="Jump to a page, change the theme, or find a match.">
      <div className="p-3">
        <div className="flex items-center gap-2 rounded-lg border border-border px-3 focus-within:ring-2 focus-within:ring-ring">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={commands[activeIndex] ? `${listId}-${activeIndex}` : undefined}
            aria-label="Search commands and matches"
            placeholder="Type a page, action, or job title…"
            value={queryText}
            onChange={(e) => {
              setQueryText(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((activeIndex + 1) % Math.max(1, commands.length));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((activeIndex - 1 + commands.length) % Math.max(1, commands.length));
              } else if (e.key === "Enter") {
                e.preventDefault();
                runAt(activeIndex);
              }
            }}
            className="h-11 flex-1 bg-transparent text-sm placeholder:text-muted-foreground focus:outline-none"
          />
        </div>

        <ul id={listId} role="listbox" aria-label="Results" className="mt-2 max-h-80 overflow-y-auto">
          {commands.length === 0 ? (
            <li className="px-3 py-6 text-center text-sm text-muted-foreground" role="presentation">
              No results for “{queryText}”
            </li>
          ) : (
            commands.map((c, i) => {
              const showGroup = i === 0 || commands[i - 1].group !== c.group;
              const Icon = c.icon;
              return (
                <li key={c.id} role="presentation">
                  {showGroup && (
                    <p className="px-3 pb-1 pt-3 text-xs font-medium text-muted-foreground" aria-hidden="true">
                      {c.group}
                    </p>
                  )}
                  <div
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === activeIndex}
                    onMouseMove={() => setActive(i)}
                    onClick={() => runAt(i)}
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm",
                      i === activeIndex ? "bg-accent text-accent-foreground" : "text-foreground",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{c.label}</span>
                    {c.hint && <span className="hidden truncate text-xs text-muted-foreground sm:inline">{c.hint}</span>}
                    {i === activeIndex && <CornerDownLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                  </div>
                </li>
              );
            })
          )}
        </ul>
        {queryText.trim() && matches.isPending && (
          <p className="px-3 pt-2 text-xs text-muted-foreground">Loading matches…</p>
        )}
      </div>
    </Dialog>
  );
}
