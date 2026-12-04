import type { ReactNode } from "react";

import { PageTransition } from "@/components/layout/page-transition";

/** Fades between top-level sections (landing, demo, the app). Moves inside /app are handled by app/app/template. */
export default function RootTemplate({ children }: { children: ReactNode }) {
  return <PageTransition>{children}</PageTransition>;
}
