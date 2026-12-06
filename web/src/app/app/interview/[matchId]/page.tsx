import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { InterviewView } from "@/components/interview/interview-view";

export const metadata: Metadata = {
  title: "Interview prep — JobPilot",
  description: "Likely interview questions for one saved job, and practice answers scored by AI.",
};

export default async function InterviewPage({ params }: { params: Promise<{ matchId: string }> }) {
  const { matchId } = await params;
  const id = Number(matchId);
  if (!Number.isInteger(id) || id <= 0) notFound();
  return <InterviewView matchId={id} />;
}
