import type { ReactNode } from "react";

import { PageTransition } from "@/components/layout/page-transition";

/**
 * A template (unlike a layout) remounts on every navigation inside /app, so the page content gets an
 * exit/enter view transition while the shell (sidebar, top bar) stays put.
 */
export default function AppTemplate({ children }: { children: ReactNode }) {
  return <PageTransition>{children}</PageTransition>;
}
