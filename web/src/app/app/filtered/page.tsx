import type { Metadata } from "next";

import { FilteredView } from "@/components/matches/filtered-view";

export const metadata: Metadata = {
  title: "Filtered out — JobPilot",
  description: "Every job your hard filters excluded, grouped by reason, with a Show anyway option.",
};

export default function FilteredPage() {
  return <FilteredView />;
}
