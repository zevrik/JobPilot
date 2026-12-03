import type { Metadata } from "next";

import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Saved — JobPilot",
};

export default function SavedPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Saved</h1>
      <Card>
        <CardHeader>
          <CardTitle>Saved &amp; applied tracker coming in Phase 6</CardTitle>
          <CardDescription>
            Track roles you have saved, applied to, or dismissed from your workspace.
          </CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}
