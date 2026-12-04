"use client";

import { Check, Loader2, Upload } from "lucide-react";
import { useId, useState, type DragEvent } from "react";

import { useToast } from "@/components/ui/toast";
import { useUploadResume } from "@/lib/api-client";
import type { ResumeUploadResult } from "@/lib/api-types";
import { cn } from "@/lib/utils";

const MAX_BYTES = 4 * 1024 * 1024;

/** PDF drop zone / picker that saves the file as a new resume. Only the extracted text is kept. */
export function ResumeUpload({
  onUploaded,
  disabled = false,
  disabledReason,
  compact = false,
  label,
}: {
  onUploaded?: (result: ResumeUploadResult) => void;
  disabled?: boolean;
  disabledReason?: string;
  compact?: boolean;
  label?: string;
}) {
  const id = useId();
  const { toast } = useToast();
  const upload = useUploadResume();
  const [dragOver, setDragOver] = useState(false);
  const off = disabled || upload.isPending;

  const onFile = (file: File | undefined) => {
    if (!file || off) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      toast({ kind: "error", title: "Only PDF files are supported" });
      return;
    }
    if (file.size > MAX_BYTES) {
      toast({ kind: "error", title: "The PDF is larger than 4 MB" });
      return;
    }
    upload.mutate(file, {
      onSuccess: (d) => {
        toast({
          kind: d.notice ? "info" : "success",
          title: `Saved "${d.resume.name}": ${d.pages} page${d.pages === 1 ? "" : "s"}, ${d.resume.extractedSkills.length} skills found`,
          description: d.notice ?? undefined,
        });
        onUploaded?.(d);
      },
    });
  };

  const onDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragOver(false);
    onFile(e.dataTransfer.files[0]);
  };

  return (
    <div>
      <label
        htmlFor={id}
        onDragOver={(e) => {
          e.preventDefault();
          if (!off) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        aria-disabled={off || undefined}
        className={cn(
          "flex flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed text-center transition-colors focus-within:ring-2 focus-within:ring-ring",
          compact ? "px-3 py-4" : "px-4 py-8",
          off ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-muted",
          dragOver ? "border-primary bg-accent" : "border-border",
        )}
      >
        {upload.isPending ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden="true" />
        ) : (
          <Upload className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        )}
        <span className="text-sm font-medium">
          {upload.isPending ? "Reading your resume…" : (label ?? "Drop a resume PDF here, or click to choose")}
        </span>
        <span className="text-xs text-muted-foreground">
          {disabled && disabledReason ? disabledReason : "PDF with selectable text, up to 4 MB. Only the text is kept."}
        </span>
        <input
          id={id}
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          disabled={off}
          onChange={(e) => {
            onFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
    </div>
  );
}

/** Toggle buttons for choosing which skills to rank with; selection is shown by a check icon and aria-pressed. */
export function SkillPicker({
  skills,
  selected,
  onToggle,
  label,
}: {
  skills: string[];
  selected: Set<string>;
  onToggle: (skill: string) => void;
  label: string;
}) {
  if (skills.length === 0) {
    return <p className="text-sm text-muted-foreground">No skills from JobPilot&apos;s skill list were found in this resume.</p>;
  }
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={label}>
      {skills.map((skill) => {
        const on = selected.has(skill);
        return (
          <li key={skill}>
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(skill)}
              className={cn(
                "inline-flex h-8 items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                on ? "border-transparent bg-success-soft text-success" : "border-border bg-card text-muted-foreground hover:bg-muted",
              )}
            >
              {on && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
              {skill}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
