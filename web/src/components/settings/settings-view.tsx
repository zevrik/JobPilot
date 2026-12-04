"use client";

import { Download, Eye, Loader2, LogOut, Mail, Monitor, Moon, Sun, Trash2 } from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { useState } from "react";

import { PageHeader } from "@/components/layout/page-parts";
import { useAuth } from "@/components/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Switch } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  downloadMyData,
  readFilterOptions,
  useDeleteAccount,
  useDigestPreview,
  useDigestSettings,
  useUpdateDigest,
  writeFilterOptions,
  type FilterOptions,
} from "@/lib/api-client";
import { formatDay } from "@/lib/format";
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
          id="include-stale"
          checked={options.includeStale}
          onCheckedChange={(v) => update({ includeStale: v })}
          label="Include older postings"
          description="Also rank jobs posted more than 60 days ago that are still listed. They are marked Stale and score lower."
        />
        <Switch
          id="hide-repost"
          checked={options.hideRepost}
          onCheckedChange={(v) => update({ hideRepost: v })}
          label="Hide reposts"
          description="Move jobs that look like a repost of an earlier listing to Filtered out."
        />
      </Card>

      <WeeklyEmailCard />

      <YourDataCard />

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

/** Opt-in weekly email of new matches, with a preview of this week's email. */
function WeeklyEmailCard() {
  const { toast } = useToast();
  const settings = useDigestSettings();
  const update = useUpdateDigest();
  const [previewOpen, setPreviewOpen] = useState(false);
  const preview = useDigestPreview(previewOpen);
  const data = settings.data;

  const onToggle = (enabled: boolean) =>
    update.mutate(enabled, {
      onSuccess: () =>
        toast({
          kind: "success",
          title: enabled ? "Weekly email turned on" : "Weekly email turned off",
          description: enabled ? "It arrives on Mondays when there are new jobs for you." : undefined,
        }),
    });

  return (
    <Card className="space-y-4 p-5">
      <div className="flex items-center gap-2">
        <Mail className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <h2 className="text-base font-semibold">Weekly email</h2>
      </div>
      {settings.isPending ? (
        <div className="h-12 animate-pulse rounded-lg bg-muted" />
      ) : settings.isError || !data ? (
        <p className="text-sm text-danger">Could not load this setting. Reload the page to try again.</p>
      ) : (
        <>
          <Switch
            id="weekly-email"
            checked={data.enabled}
            onCheckedChange={onToggle}
            label="Email me new matches every Monday"
            description={
              data.email
                ? `Up to 5 jobs that first appeared that week and fit your preferences, sent to ${data.email}. No email when nothing new fits. Every email has a one-click unsubscribe link.`
                : "Your account has no email address, so there is nowhere to send it."
            }
          />
          {data.enabled && !data.emailConfigured && (
            <p className="rounded-lg bg-warning-soft p-3 text-sm text-warning">
              Your choice is saved, but email sending is not set up on this server yet, so nothing is sent for now.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" onClick={() => setPreviewOpen(true)}>
              <Eye className="h-4 w-4" aria-hidden="true" />
              Preview this week&apos;s email
            </Button>
            {data.lastSentAt && (
              <span className="text-sm text-muted-foreground">Last sent {formatDay(data.lastSentAt)}</span>
            )}
          </div>
        </>
      )}

      <Dialog
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="This week's email"
        description="A preview built from jobs first seen in the last 7 days. Nothing is sent."
      >
        <div className="space-y-3 p-5">
          {preview.isPending ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Ranking this week&apos;s new jobs…
            </p>
          ) : preview.isError ? (
            <p className="text-sm text-danger">{preview.error.message}</p>
          ) : preview.data.jobCount === 0 ? (
            <p className="text-sm text-muted-foreground">
              No job first seen this week fits your preferences well enough (fit 50 or more), so no email would be sent.
            </p>
          ) : (
            <>
              <p className="text-sm">
                <span className="text-muted-foreground">Subject:</span> <span className="font-medium">{preview.data.subject}</span>
              </p>
              {/* Sandboxed: the email's HTML cannot run scripts or reach this page. */}
              <iframe
                title="Email preview"
                sandbox=""
                srcDoc={preview.data.html}
                className="h-[28rem] w-full rounded-lg border border-border bg-white"
              />
            </>
          )}
        </div>
      </Dialog>
    </Card>
  );
}

/** Download a copy of everything stored, or permanently delete the account. */
function YourDataCard() {
  const { signOut } = useAuth();
  const { toast } = useToast();
  const remove = useDeleteAccount();
  const [downloading, setDownloading] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [typed, setTyped] = useState("");

  const onDownload = async () => {
    setDownloading(true);
    try {
      await downloadMyData();
      toast({ kind: "success", title: "Your data was downloaded" });
    } catch (err) {
      toast({ kind: "error", title: "Could not download your data", description: err instanceof Error ? err.message : undefined });
    } finally {
      setDownloading(false);
    }
  };

  const closeConfirm = () => {
    if (remove.isPending) return;
    setConfirmOpen(false);
    setTyped("");
  };

  const onDelete = () =>
    remove.mutate(undefined, {
      onSuccess: async () => {
        setConfirmOpen(false);
        toast({ kind: "success", title: "Your account and data were deleted" });
        await signOut();
      },
    });

  return (
    <Card className="p-5">
      <h2 className="text-base font-semibold">Your data</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        JobPilot stores your preferences, skills, saved resumes (text only), match history and notes. Download a copy
        at any time, or delete your account to remove all of it.{" "}
        <Link href="/privacy" className="font-medium text-primary hover:underline">
          Read the privacy page
        </Link>
        .
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="outline" onClick={onDownload} disabled={downloading}>
          {downloading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
          Download my data
        </Button>
        <Button variant="outline" className="text-danger" onClick={() => setConfirmOpen(true)}>
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          Delete account
        </Button>
      </div>

      <Dialog
        open={confirmOpen}
        onClose={closeConfirm}
        title="Delete your account?"
        description="This permanently removes your sign-in, preferences, skills, saved resumes, match history and notes. It cannot be undone."
      >
        <form
          className="space-y-3 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed === "DELETE") onDelete();
          }}
        >
          <label htmlFor="confirm-delete" className="block text-sm">
            Type <span className="font-mono font-semibold">DELETE</span> to confirm.
          </label>
          <Input
            id="confirm-delete"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            disabled={remove.isPending}
          />
          <p className="text-xs text-muted-foreground">
            Anonymous AI usage counts are kept for daily limits; they are not linked to you.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={closeConfirm} disabled={remove.isPending}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={typed !== "DELETE" || remove.isPending}>
              {remove.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Delete account
            </Button>
          </div>
        </form>
      </Dialog>
    </Card>
  );
}
