import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

import { pageSlots } from "@/lib/pagination";
import { cn } from "@/lib/utils";

const item =
  "inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-lg px-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const idle = "border border-border bg-card text-foreground hover:bg-muted";
const current = "bg-primary text-primary-foreground";
const disabled = "border border-border bg-card text-muted-foreground opacity-50";

/**
 * Page links (real anchors, so pages can be opened in a new tab and the back button works).
 * Narrow screens show Previous / "Page x of y" / Next; wider screens add numbered pages.
 */
export function Pagination({
  page,
  totalPages,
  hrefFor,
  label = "Pagination",
  className,
}: {
  page: number;
  totalPages: number;
  hrefFor: (page: number) => string;
  label?: string;
  className?: string;
}) {
  if (totalPages <= 1) return null;

  const step = (target: number, text: string, icon: React.ReactNode, iconFirst: boolean) => {
    const content = iconFirst ? (
      <>
        {icon}
        <span className="hidden sm:inline">{text}</span>
      </>
    ) : (
      <>
        <span className="hidden sm:inline">{text}</span>
        {icon}
      </>
    );
    const out = target < 1 || target > totalPages;
    return out ? (
      // A plain span may not carry aria-label, so the name below the sm breakpoint (icon only) is screen-reader text.
      <span className={cn(item, disabled)} aria-disabled="true">
        {content}
        <span className="sr-only sm:hidden">{text} page</span>
      </span>
    ) : (
      <Link href={hrefFor(target)} className={cn(item, idle)} aria-label={`${text} page`} rel={text === "Next" ? "next" : "prev"}>
        {content}
      </Link>
    );
  };

  return (
    <nav aria-label={label} className={cn("flex items-center justify-center gap-1", className)}>
      {step(page - 1, "Previous", <ChevronLeft className="h-4 w-4" aria-hidden="true" />, true)}

      <span className="px-2 text-sm text-muted-foreground sm:hidden">
        Page {page} of {totalPages}
      </span>

      <ul className="hidden items-center gap-1 sm:flex">
        {pageSlots(page, totalPages).map((slot, i) =>
          slot === "gap" ? (
            <li key={`gap-${i}`} aria-hidden="true" className="px-1 text-sm text-muted-foreground">
              …
            </li>
          ) : (
            <li key={slot}>
              <Link
                href={hrefFor(slot)}
                className={cn(item, slot === page ? current : idle)}
                aria-label={`Page ${slot}`}
                aria-current={slot === page ? "page" : undefined}
              >
                {slot}
              </Link>
            </li>
          ),
        )}
      </ul>

      {step(page + 1, "Next", <ChevronRight className="h-4 w-4" aria-hidden="true" />, false)}
    </nav>
  );
}
