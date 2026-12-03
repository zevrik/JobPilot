import type { Metadata } from "next";

import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Matches — JobPilot",
};

export default function MatchesPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Matches</h1>
      <Card>
        <CardHeader>
          <CardTitle>Ranked matches coming in Phase 5 &amp; 6</CardTitle>
          <CardDescription>
            Once preferences and ranking are connected, scored job cards with quality badges and skill-gap insights will appear here.
          </CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}
