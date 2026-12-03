import type { Metadata } from "next";

import { SettingsView } from "@/components/settings/settings-view";

export const metadata: Metadata = {
  title: "Settings — JobPilot",
  description: "Theme, ranking options, and account.",
};

export default function SettingsPage() {
  return <SettingsView />;
}
