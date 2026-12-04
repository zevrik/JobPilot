"use client";

import { CheckCircle2, Loader2, MailX } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

type State = { kind: "idle" } | { kind: "working" } | { kind: "done" } | { kind: "error"; message: string };

function UnsubscribeInner() {
  const token = useSearchParams().get("token") ?? "";
  const [state, setState] = useState<State>({ kind: "idle" });

  // A button, not an automatic request on page load: mail scanners open links, and must not unsubscribe anyone.
  const onConfirm = async () => {
    setState({ kind: "working" });
    try {
      const res = await fetch(`/api/digest/unsubscribe?token=${encodeURIComponent(token)}`, { method: "POST" });
      if (res.ok) return setState({ kind: "done" });
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      setState({ kind: "error", message: body?.error?.message ?? "Something went wrong. Please try again." });
    } catch {
      setState({ kind: "error", message: "Could not reach JobPilot. Check your connection and try again." });
    }
  };

  if (state.kind === "done") {
    return (
      <div className="text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-success" aria-hidden="true" />
        <h1 className="mt-3 text-xl font-semibold">You are unsubscribed</h1>
        <p className="mt-2 text-sm text-muted-foreground" role="status">
          JobPilot will not send you the weekly email any more. You can turn it back on in Settings at any time.
        </p>
        <Link href="/app/settings" className="mt-5 inline-block text-sm font-medium text-primary hover:underline">
          Open Settings
        </Link>
      </div>
    );
  }

  return (
    <div className="text-center">
      <MailX className="mx-auto h-10 w-10 text-muted-foreground" aria-hidden="true" />
      <h1 className="mt-3 text-xl font-semibold">Stop the weekly email?</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        You will no longer get the Monday email with new jobs that fit you. Your account and matches stay as they are.
      </p>
      {!token ? (
        <p className="mt-4 text-sm text-danger" role="alert">
          This link is missing its code. Use the link from your email, or turn the email off in Settings.
        </p>
      ) : (
        <Button className="mt-5" onClick={onConfirm} disabled={state.kind === "working"}>
          {state.kind === "working" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          Unsubscribe
        </Button>
      )}
      {state.kind === "error" && (
        <p className="mt-4 text-sm text-danger" role="alert">
          {state.message}
        </p>
      )}
    </div>
  );
}

/** Confirms turning off the weekly email from the link in the email, without signing in. */
export function UnsubscribeCard() {
  return (
    <Card className="w-full max-w-md p-8">
      <Suspense fallback={<div className="h-40" />}>
        <UnsubscribeInner />
      </Suspense>
    </Card>
  );
}
