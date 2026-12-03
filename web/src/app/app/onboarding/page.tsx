import type { Metadata } from "next";

import { OnboardingView } from "@/components/preferences/onboarding-view";

export const metadata: Metadata = {
  title: "Set up your search — JobPilot",
  description: "Describe the job you want, add your skills, and rank every open job against them.",
};

export default function OnboardingPage() {
  return <OnboardingView />;
}
