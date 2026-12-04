import type { Metadata } from "next";

import { ResumeView } from "@/components/resume/resume-view";

export const metadata: Metadata = {
  title: "Resume score — JobPilot",
  description: "Upload your resume, score it for a role against real postings, and find the jobs to apply for.",
};

export default function ResumePage() {
  return <ResumeView />;
}
