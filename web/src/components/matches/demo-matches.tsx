"use client";

import { useMemo, useState } from "react";

import { JobDrawer } from "@/components/matches/job-drawer";
import { MatchCard } from "@/components/matches/match-card";
import type { MatchItem, ParsedPreferences } from "@/lib/api-types";
import { targetSkillSet } from "@/lib/format";

/** Read-only ranked list for /demo: cards and drawer, no Save / Dismiss / Explain. */
export function DemoMatches({
  matches,
  preferences,
  skills,
}: {
  matches: MatchItem[];
  preferences: ParsedPreferences | null;
  skills: string[];
}) {
  const [openId, setOpenId] = useState<number | null>(null);
  const targets = useMemo(() => targetSkillSet(preferences ?? undefined, skills), [preferences, skills]);

  return (
    <>
      <ol className="space-y-3" aria-label="Demo matches, ranked by fit">
        {matches.map((m, i) => (
          <li key={m.id}>
            <MatchCard match={m} rank={i + 1} targets={targets} actions={{ onOpen: (x) => setOpenId(x.id) }} readOnly />
          </li>
        ))}
      </ol>
      <JobDrawer
        open={openId !== null}
        match={matches.find((m) => m.id === openId) ?? null}
        onClose={() => setOpenId(null)}
        readOnly
      />
    </>
  );
}
