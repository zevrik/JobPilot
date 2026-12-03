import type { Metadata } from "next";

import { PipelineView } from "@/components/pipeline/pipeline-view";

export const metadata: Metadata = {
  title: "Pipeline — JobPilot",
  description: "Ingestion runs, duplicate and quality-flag counts, and Gemini cache usage.",
};

export default function PipelinePage() {
  return <PipelineView />;
}
