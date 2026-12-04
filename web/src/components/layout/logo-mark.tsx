import { useId } from "react";

import { cn } from "@/lib/utils";

/**
 * JobPilot mark: a compass whose needle is a paper plane, a green route through three stops, and a
 * check badge (job found). The light inner disc keeps the dark needle readable on light and dark themes.
 * Decorative: the link around it carries the name.
 */
export function LogoMark({ className }: { className?: string }) {
  // Gradient ids must be unique per instance (the logo renders in both header and footer).
  const id = useId().replace(/:/g, "");
  const ring = `${id}-ring`;
  const core = `${id}-core`;
  const route = `${id}-route`;
  return (
    <svg viewBox="0 0 64 64" className={cn("shrink-0", className)} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={ring} x1="8" y1="56" x2="52" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#3730a3" />
          <stop offset="1" stopColor="#6d5bf5" />
        </linearGradient>
        <radialGradient id={core} cx="27" cy="29" r="19" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f5f3ff" />
          <stop offset="1" stopColor="#c4b5fd" />
        </radialGradient>
        <linearGradient id={route} x1="6" y1="58" x2="44" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#16a34a" />
          <stop offset="1" stopColor="#34d399" />
        </linearGradient>
      </defs>
      <circle cx="30" cy="34" r="17" fill={`url(#${core})`} />
      <path fill={`url(#${ring})`} d="M26 14.5 30 5.5l4 9zM49.5 30l9 4-9 4zM26 53.5l4 9 4-9zM10.5 30l-9 4 9 4z" />
      <path d="M12.26 40.81A19 19 0 1 1 23.19 51.74" fill="none" stroke={`url(#${ring})`} strokeWidth="5.5" />
      <path d="M44 18 16.9 32.3 31 33z" fill="#7c6cf6" />
      <path d="M44 18 31 33l2.4 13.9z" fill="#1e1b4b" />
      <path d="M6 58Q14 50 20 48.5T31 45.5T42 38.5" fill="none" stroke={`url(#${route})`} strokeWidth="3.6" strokeLinecap="round" />
      <g fill="#fff" stroke="#22c55e" strokeWidth="2">
        <circle cx="20" cy="48.5" r="3.2" />
        <circle cx="31" cy="45.5" r="2.3" />
        <circle cx="42" cy="38.5" r="2.8" />
      </g>
      <circle cx="48" cy="16" r="9.5" fill="#22c55e" />
      <path d="m43.6 16.3 3 3 5.6-6.2" fill="none" stroke="#1e1b4b" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
