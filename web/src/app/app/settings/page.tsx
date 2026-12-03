import type { Metadata } from "next";

import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Settings — JobPilot",
};

export default function SettingsPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <Card>
        <CardHeader>
          <CardTitle>Account &amp; display settings</CardTitle>
          <CardDescription>
            Theme preference and account controls are available in the top bar.
          </CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}
