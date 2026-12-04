import type { Metadata } from "next";

import { SiteFooter, SiteHeader } from "@/components/layout/site-chrome";
import { UnsubscribeCard } from "@/components/digest/unsubscribe-card";

export const metadata: Metadata = {
  title: "Stop the weekly email — JobPilot",
  robots: { index: false, follow: false },
};

export default function UnsubscribePage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />
      <main id="main" className="mx-auto flex w-full max-w-6xl flex-1 items-start justify-center px-4 py-12 sm:px-6">
        <UnsubscribeCard />
      </main>
      <SiteFooter />
    </div>
  );
}
