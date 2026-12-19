"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { loadSkills, summary, weakestSkill, MIN_ATTEMPTS, type SkillProfile } from "@/lib/skills";

/**
 * Your five trading skills, from the replay drill, and the one
 * most worth practising next.
 *
 * Reads storage after mounting, never during render: the page is built ahead of
 * time with no storage at all, and reading it in render would make the first
 * paint disagree with the built HTML.
 */
export default function SkillPanel({
  profile: given,
  showLink = true,
}: {
  /** Pass a profile to render it directly; otherwise this browser's is read. */
  profile?: SkillProfile;
  showLink?: boolean;
}) {
  const [stored, setStored] = useState<SkillProfile | null>(null);
  useEffect(() => {
    if (given) return;
    const read = () => setStored(loadSkills());
    read();
    window.addEventListener("ts:skills", read);
    return () => window.removeEventListener("ts:skills", read);
  }, [given]);

  const profile = given ?? stored ?? {};
  const rows = summary(profile);
  const weakest = weakestSkill(profile);
  const any = rows.some((r) => r.attempts > 0);

  return (
    <section aria-labelledby="skills-heading" className="card p-5 sm:p-6">
      <h2 id="skills-heading" className="font-display text-lg font-semibold">
        Your five skills
      </h2>
      <p className="mt-1 text-sm text-muted">
        {any
          ? "From your replay rounds, last 20 tries of each."
          : "Play a few replay rounds and this fills in: which part of a trade you get right, and which part to practise."}
      </p>

      <ul className="mt-4 space-y-3">
        {rows.map((r) => {
          const pct = r.recentRate === null ? null : Math.round(r.recentRate * 100);
          const tone =
            pct === null ? "bg-border" : pct >= 80 ? "bg-buy" : pct >= 50 ? "bg-warn" : "bg-sell";
          return (
            <li key={r.id}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className={weakest?.id === r.id ? "font-semibold" : ""}>{r.label}</span>
                <span className="tabular font-mono text-xs text-muted">
                  {pct === null
                    ? "not tried yet"
                    : r.attempts < MIN_ATTEMPTS
                      ? `${pct}% · only ${r.attempts} so far`
                      : `${pct}% right`}
                </span>
              </div>
              <div
                className="mt-1 h-2 overflow-hidden rounded-full bg-surface-2"
                role="img"
                aria-label={`${r.label}: ${pct === null ? "not tried yet" : `${pct}% right recently`}`}
              >
                <div className={`h-full ${tone}`} style={{ width: `${pct ?? 0}%` }} />
              </div>
            </li>
          );
        })}
      </ul>

      {weakest && (
        <p className="mt-4 rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm text-warn">
          <strong>Work on next: {weakest.label.toLowerCase()}.</strong> {weakest.what}
        </p>
      )}
      {showLink && (
        <p className="mt-4 text-sm">
          <Link
            href={weakest ? `/drills/replay/?skill=${weakest.id}` : "/drills/replay/"}
            className="text-accent underline underline-offset-4"
          >
            {weakest
              ? `Practise ${weakest.label.toLowerCase()} in the replay drill`
              : any
                ? "Keep practising in the replay drill"
                : "Start the replay drill"}{" "}
            &rarr;
          </Link>
        </p>
      )}
    </section>
  );
}
