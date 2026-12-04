import { ViewTransition, type ReactNode } from "react";

/**
 * Page enter/exit animation (React <ViewTransition> on the browser's View Transitions API). Link and
 * router navigations are transitions, so it runs on every page change; refreshes, data updates and
 * browser back/forward do not animate. Without browser support the page simply swaps. Styles: globals.css.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="page-enter" exit="page-exit" default="none">
      <div>{children}</div>
    </ViewTransition>
  );
}
