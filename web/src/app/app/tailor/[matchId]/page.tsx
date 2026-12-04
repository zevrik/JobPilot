import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { TailorView } from "@/components/tailor/tailor-view";

export const metadata: Metadata = {
  title: "Tailor resume — JobPilot",
  description: "Rewrite your resume bullets for one job, with every change fact-checked against your resume.",
};

export default async function TailorPage({ params }: { params: Promise<{ matchId: string }> }) {
  const { matchId } = await params;
  const id = Number(matchId);
  if (!Number.isInteger(id) || id <= 0) notFound();
  return <TailorView matchId={id} />;
}
