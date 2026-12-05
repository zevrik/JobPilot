import type { Metadata } from "next";

import { AskView } from "@/components/ask/ask-view";

export const metadata: Metadata = {
  title: "Ask — JobPilot",
  description: "Ask about your matches in plain words: an AI agent searches and compares your real jobs and shows every step.",
};

export default function AskPage() {
  return <AskView />;
}
