"use client";

import { LogOut, Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useState } from "react";

import { PageHeader } from "@/components/layout/page-parts";
import { useAuth } from "@/components/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { readFilterOptions, writeFilterOptions, type FilterOptions } from "@/lib/api-client";
import { cn } from "@/lib/utils";

const THEMES = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

/** Display, ranking and account settings. */
export function SettingsView() {
  const { theme, setTheme } = useTheme();
  const { user, dbUser, signOut } = useAuth();
  const { toast } = useToast();
  // Rendered only after client-side auth resolves, so localStorage is available here.
  const [options, setOptions] = useState<FilterOptions>(() => readFilterOptions());

  const update = (patch: Partial<FilterOptions>) => {
    const next = { ...options, ...patch };
    setOptions(next);
    writeFilterOptions(next);
    toast({ kind: "info", title: "Saved", description: "Applies the next time you refresh matches." });
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Settings" />

      <Card className="p-5">
        <h2 className="text-base font-semibold">Appearance</h2>
        <div className="mt-3 inline-flex flex-wrap rounded-lg border border-border p-1" role="radiogroup" aria-label="Color theme">
          {THEMES.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={theme === value}
              onClick={() => setTheme(value)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                theme === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="text-base font-semibold">Ranking</h2>
        <Switch
          id="hide-stale"
          checked={options.hideStale}
          onCheckedChange={(v) => update({ hideStale: v })}
          label="Hide stale postings"
          description="Move jobs flagged as stale (posted long ago) to Filtered out."
        />
        <Switch
          id="hide-repost"
          checked={options.hideRepost}
          onCheckedChange={(v) => update({ hideRepost: v })}
          label="Hide reposts"
          description="Move jobs that look like a repost of an earlier listing to Filtered out."
        />
      </Card>

      <Card className="p-5">
        <h2 className="text-base font-semibold">Account</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Signed in as <span className="font-medium text-foreground">{dbUser?.email ?? user?.email ?? "your Google account"}</span>
        </p>
        <Button variant="outline" className="mt-4" onClick={signOut}>
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Sign out
        </Button>
      </Card>
    </div>
  );
}
