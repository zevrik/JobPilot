"use client";

import { FileText, Wand2 } from "lucide-react";
import { useState } from "react";

import { ChipField } from "@/components/preferences/chip-field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useProfile, useSaveProfile } from "@/lib/api-client";

const MAX_RESUME = 20_000;

/** Paste resume text, extract canonical skills (Gemini, cached), and edit the skill list. */
export function ResumeSkills() {
  const profile = useProfile();
  const save = useSaveProfile();
  const { toast } = useToast();
  const [text, setText] = useState<string | null>(null);
  const [other, setOther] = useState<string[]>([]);

  const resumeText = text ?? profile.data?.resumeText ?? "";
  const skills = profile.data?.skills ?? [];

  return (
    <Card className="p-5">
      <div className="flex items-center gap-2">
        <FileText className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        <h2 className="text-base font-semibold">Resume skills</h2>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Paste your resume as plain text. Skills are matched against JobPilot&apos;s skill list and used for ranking.
      </p>

      {profile.isPending ? (
        <Skeleton className="mt-4 h-40 w-full" />
      ) : (
        <>
          <label htmlFor="resume-text" className="sr-only">
            Resume text
          </label>
          <Textarea
            id="resume-text"
            className="mt-4"
            rows={8}
            maxLength={MAX_RESUME}
            value={resumeText}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste your resume here…"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {resumeText.length.toLocaleString()}/{MAX_RESUME.toLocaleString()} characters
            </span>
            <Button
              size="sm"
              onClick={() =>
                save.mutate(
                  { resumeText, extract: true },
                  {
                    onSuccess: (d) => {
                      setOther(d.other ?? []);
                      toast({ kind: "success", title: `Found ${d.skills.length} skills` });
                    },
                  },
                )
              }
              disabled={!resumeText.trim() || save.isPending}
            >
              <Wand2 className="h-4 w-4" aria-hidden="true" />
              {save.isPending ? "Extracting…" : "Extract skills"}
            </Button>
          </div>

          <div className="mt-5">
            <ChipField
              label="Your skills"
              tone="positive"
              values={skills}
              placeholder="Add a skill"
              onChange={(next) => save.mutate({ skills: next })}
            />
          </div>
          {other.length > 0 && (
            <p className="mt-3 text-sm text-muted-foreground">
              Also mentioned, but not in the skill list yet: {other.join(", ")}
            </p>
          )}
        </>
      )}
    </Card>
  );
}
