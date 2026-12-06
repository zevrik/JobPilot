import type { Metadata } from "next";

import { RoadmapView } from "@/components/roadmap/roadmap-view";

export const metadata: Metadata = {
  title: "Skill roadmap — JobPilot",
  description: "Which skills would lift the most of your jobs over a fit score of 70, counted by the ranking code, with an AI learning plan.",
};

export default function RoadmapPage() {
  return <RoadmapView />;
}
