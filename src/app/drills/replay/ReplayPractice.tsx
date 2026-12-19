"use client";

import { useEffect, useState } from "react";
import ReplayDrill from "./ReplayDrill";
import WorkedExample from "./WorkedExample";
import { loadSkills, SKILLS, type SkillId } from "@/lib/skills";

const EXAMPLE_KEY = "ts:replay:example-seen:v1";

/** A `?skill=` value, if it names one of the five skills. */
export function parseSkill(raw: string | null | undefined): SkillId | null {
  return SKILLS.some((s) => s.id === raw) ? (raw as SkillId) : null;
}

/** True the first time: no replay round recorded and the example never dismissed. */
function firstTime(): boolean {
  try {
    if (window.localStorage.getItem(EXAMPLE_KEY)) return false;
  } catch {
    /* storage blocked: nothing can be remembered, so treat it as new */
  }
  return !Object.values(loadSkills()).some((r) => (r?.attempts ?? 0) > 0);
}

/**
 * The replay drill with its front door: a worked example before the first
 * round, and focused practice when a link names a skill.
 */
export default function ReplayPractice({ skill = null }: { skill?: SkillId | null }) {
  // Starts on the drill, which is what the page is built with; storage is read
  // after mounting, then a first-time visitor is shown the example instead.
  const [view, setView] = useState<"drill" | "example">("drill");
  const [moved, setMoved] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of storage after hydration
    if (firstTime()) setView("example");
  }, []);

  if (view === "example") {
    return (
      <WorkedExample
        autoFocus={moved}
        onDone={() => {
          try {
            window.localStorage.setItem(EXAMPLE_KEY, "1");
          } catch {
            /* it will be offered again next time */
          }
          setMoved(true);
          setView("drill");
        }}
      />
    );
  }
  return (
    <ReplayDrill
      focus={skill}
      autoFocus={moved}
      onShowExample={() => {
        setMoved(true);
        setView("example");
      }}
    />
  );
}
