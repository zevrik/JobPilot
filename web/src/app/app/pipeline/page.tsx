import type { Metadata } from "next";

import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Pipeline — JobPilot",
};

export default function PipelinePage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Pipeline</h1>
      <Card>
        <CardHeader>
          <CardTitle>Ingestion &amp; LLM telemetry coming in Phase 6</CardTitle>
          <CardDescription>
            Recent pipeline runs, duplicate/flag counts, and Gemini cache metrics will be charted here.
          </CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}
