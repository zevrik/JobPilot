"use client";

import { Lightbulb, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { useAuth } from "@/components/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { useLearnStatus } from "@/lib/api-client";
import { readLearnSeen, shouldShowLearnBanner, writeLearnSeen } from "@/lib/learn";

/**
 * A nudge on Matches once the user has made enough choices to learn from, and again after each further batch.
 * It only links to the suggestions: nothing is analysed or changed from here.
 */
export function LearnBanner() {
  const { user } = useAuth();
  const uid = user?.uid;
  const status = useLearnStatus();
  // Set when the user opens or hides the banner, so it disappears at once; otherwise read from this browser.
  const [seenNow, setSeenNow] = useState<number | null>(null);

  const choices = status.data?.choices;
  if (!choices || !status.data) return null;
  const total = choices.liked + choices.passed;
  const min = status.data.minChoices;
  const seen = seenNow ?? readLearnSeen(uid);
  if (!shouldShowLearnBanner(total, seen, min)) return null;

  const markSeen = () => {
    writeLearnSeen(uid, total);
    setSeenNow(total);
  };

  return (
    <aside
      aria-label="Suggestions from your choices"
      className="mb-4 flex flex-col gap-3 rounded-xl border border-border bg-accent p-4 text-accent-foreground sm:flex-row sm:items-center"
    >
      <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
        <Lightbulb className="h-5 w-5 shrink-0" aria-hidden="true" />
        <p className="min-w-0 text-sm">
          You have saved or dismissed {total} jobs. JobPilot can look for patterns in them and suggest changes to your
          filters. You approve each one.
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2 pl-8 sm:pl-0">
        <Link
          href="/app/profile#learn"
          onClick={markSeen}
          className="inline-flex h-9 items-center rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          See suggestions
        </Link>
        <Button size="sm" variant="ghost" onClick={markSeen}>
          <X className="h-4 w-4" aria-hidden="true" />
          Not now
        </Button>
      </div>
    </aside>
  );
}
