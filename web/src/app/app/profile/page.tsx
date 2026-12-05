import type { Metadata } from "next";

import { PageHeader } from "@/components/layout/page-parts";
import { LearnPanel } from "@/components/learn/learn-panel";
import { PreferencesEditor } from "@/components/preferences/preferences-editor";
import { ResumeSkills } from "@/components/preferences/resume-skills";

export const metadata: Metadata = {
  title: "Profile — JobPilot",
  description: "Edit your job preferences and resume skills.",
};

export default function ProfilePage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Profile"
        description="Your filters and skills drive ranking. Changes apply the next time you refresh matches."
      />
      <LearnPanel />
      <PreferencesEditor />
      <ResumeSkills />
    </div>
  );
}
