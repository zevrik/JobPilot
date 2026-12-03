import type { Metadata } from "next";

import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Profile — JobPilot",
};

export default function ProfilePage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
      <Card>
        <CardHeader>
          <CardTitle>Resume &amp; preferences coming in Phase 5 &amp; 6</CardTitle>
          <CardDescription>
            Your parsed target roles, constraints, and extracted canonical skills will live here.
          </CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}
