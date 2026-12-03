import type { Metadata } from "next";

import { SavedBoard } from "@/components/matches/saved-board";

export const metadata: Metadata = {
  title: "Saved — JobPilot",
  description: "Your shortlist: saved, applied, and dismissed jobs.",
};

export default function SavedPage() {
  return <SavedBoard />;
}
