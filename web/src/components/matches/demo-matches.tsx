"use client";

import { m } from "motion/react";
import { useMemo, useState } from "react";

import { JobDrawer } from "@/components/matches/job-drawer";
import { MatchCard } from "@/components/matches/match-card";
import { ENTER, staggerDelay } from "@/components/motion/primitives";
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
        {matches.map((match, i) => (
          <m.li
            key={match.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...ENTER, delay: staggerDelay(i) }}
          >
            <MatchCard match={match} rank={i + 1} targets={targets} actions={{ onOpen: (x) => setOpenId(x.id) }} readOnly />
          </m.li>
        ))}
      </ol>
      <JobDrawer
        open={openId !== null}
        match={matches.find((x) => x.id === openId) ?? null}
        onClose={() => setOpenId(null)}
        readOnly
      />
    </>
  );
}
