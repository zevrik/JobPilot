"use client";

import { Plus, X } from "lucide-react";
import { useId, useState } from "react";

import { cn } from "@/lib/utils";

/** Editable list of chips: remove with the x button, add by typing and pressing Enter. */
export function ChipField({
  label,
  values,
  onChange,
  placeholder,
  tone = "default",
}: {
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  tone?: "default" | "positive" | "negative";
}) {
  const id = useId();
  const [draft, setDraft] = useState("");

  const add = () => {
    const v = draft.trim().replace(/\s+/g, " ").slice(0, 64);
    if (v && !values.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...values, v]);
    setDraft("");
  };

  const chipTone = {
    default: "bg-accent text-accent-foreground",
    positive: "bg-success-soft text-success",
    negative: "bg-danger-soft text-danger",
  }[tone];

  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="mt-1.5 flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-border bg-card p-1.5 focus-within:ring-2 focus-within:ring-ring">
        {values.map((v) => (
          <span key={v} className={cn("inline-flex items-center gap-1 rounded-md py-0.5 pl-2 pr-1 text-xs font-medium", chipTone)}>
            {v}
            <button
              type="button"
              onClick={() => onChange(values.filter((x) => x !== v))}
              aria-label={`Remove ${v} from ${label}`}
              className="rounded p-0.5 hover:bg-black/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-white/10"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add();
            } else if (e.key === "Backspace" && !draft && values.length > 0) {
              onChange(values.slice(0, -1));
            }
          }}
          onBlur={add}
          placeholder={values.length === 0 ? placeholder : "Add…"}
          className="h-7 min-w-24 flex-1 bg-transparent px-1.5 text-sm placeholder:text-muted-foreground focus:outline-none"
        />
        {draft.trim() && (
          <button
            type="button"
            onClick={add}
            aria-label={`Add ${draft.trim()} to ${label}`}
            className="rounded p-1 text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
