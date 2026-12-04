/** Client-side pagination helpers for long ranked lists. */

export const MATCHES_PAGE_SIZE = 10;

/** Reads a 1-based page number from a query value; anything invalid means page 1. */
export function parsePage(raw: string | null | undefined): number {
  if (!raw || !/^\d+$/.test(raw)) return 1;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 1 ? n : 1;
}

export function pageCount(totalItems: number, pageSize: number): number {
  return Math.max(1, Math.ceil(totalItems / pageSize));
}

/** Keeps a requested page inside 1..pageCount (e.g. after the last item on the last page is dismissed). */
export function clampPage(page: number, totalPages: number): number {
  return Math.min(Math.max(1, page), Math.max(1, totalPages));
}

export type PageSlot = number | "gap";

/**
 * Page buttons to show: first, last, the current page and its neighbours, with "gap" for skipped runs.
 * Never more than 7 slots; a gap that would hide a single page shows that page instead.
 * Examples (25 pages): page 1 -> 1 2 3 4 … 25; page 13 -> 1 … 12 13 14 … 25.
 */
export function pageSlots(current: number, totalPages: number): PageSlot[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const pages = new Set([1, totalPages, current - 1, current, current + 1]);
  if (current <= 3) [2, 3, 4].forEach((p) => pages.add(p));
  if (current >= totalPages - 2) [totalPages - 3, totalPages - 2, totalPages - 1].forEach((p) => pages.add(p));
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);

  const slots: PageSlot[] = [];
  let prev = 0;
  for (const p of sorted) {
    if (p - prev === 2) slots.push(prev + 1);
    else if (p - prev > 2) slots.push("gap");
    slots.push(p);
    prev = p;
  }
  return slots;
}
