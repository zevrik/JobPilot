import { useId, type ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Tooltip that opens on hover and on keyboard focus. The trigger is a real button, so it is
 * reachable with Tab, and the tip text is linked with aria-describedby for screen readers.
 */
export function Tooltip({
  content,
  children,
  label,
  className,
  align = "end",
}: {
  content: ReactNode;
  children: ReactNode;
  /** Accessible name for the trigger when its visible content is not descriptive enough. */
  label?: string;
  className?: string;
  /** Edge of the trigger the tip lines up with; "end" keeps tips on right-aligned badges on screen. */
  align?: "start" | "center" | "end";
}) {
  const id = useId();
  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        aria-label={label}
        aria-describedby={id}
        className={cn(
          "inline-flex cursor-help rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          className,
        )}
      >
        {children}
      </button>
      <span
        id={id}
        role="tooltip"
        className={cn(
          "invisible absolute bottom-full z-30 mb-2 w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-card p-3 text-xs leading-relaxed text-card-foreground opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100",
          { start: "left-0", center: "left-1/2 -translate-x-1/2", end: "right-0" }[align],
        )}
      >
        {content}
      </span>
    </span>
  );
}
