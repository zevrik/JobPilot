import type { Metadata } from "next";

import { MatchesView } from "@/components/matches/matches-view";

export const metadata: Metadata = {
  title: "Matches — JobPilot",
  description: "Your jobs ranked by fit, with quality flags and AI match summaries.",
};

export default function MatchesPage() {
  return <MatchesView />;
}
