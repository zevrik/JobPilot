import type { Metadata } from "next";

import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Filtered out — JobPilot",
};

export default function FilteredPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Filtered out</h1>
      <Card>
        <CardHeader>
          <CardTitle>Transparent exclusions coming in Phase 5 &amp; 6</CardTitle>
          <CardDescription>
            Roles excluded by your hard constraints will be listed here grouped by reason.
          </CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}
