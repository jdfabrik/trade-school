"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import PlanLines, { type LineId } from "@/components/PlanLines";
import PlanVerdict from "@/components/PlanVerdict";
import type { Bar } from "@/data/index";
import { gradePlan } from "@/lib/planGrade";
import { replay } from "@/lib/replay";
import { DEFAULT_RULES } from "@/lib/rules";
import type { Direction } from "@/lib/trade";

export interface HeroChart {
  id: string;
  direction: Direction;
  entry: number;
  bars: Bar[];
  future: Bar[];
}

const W = 1000;
const H = 620;
const STEP_MS = 110;
/** Empty candles' worth of room to the right, for what happens next. */
const AHEAD = 18;
const cents = (n: number) => Math.round(n * 100) / 100;

function rangeOf(chart: HeroChart): { top: number; bottom: number } {
  // Only what is on screen before play, so the axis gives nothing away.
  const high = Math.max(...chart.bars.map((b) => b.h));
  const low = Math.min(...chart.bars.map((b) => b.l));
  const room = (high - low) * 0.22;
  return { top: high + room, bottom: low - room };
}

/** The first plan is deliberately poor: the target is too near. Fixing it is the lesson. */
function opening(chart: HeroChart): { stop: number; target: number } {
  const { top, bottom } = rangeOf(chart);
  const d = chart.direction === "long" ? 1 : -1;
  const risk = (top - bottom) * 0.13;
  return { stop: cents(chart.entry - d * risk), target: cents(chart.entry + d * risk * 0.9) };
}

/**
 * A trade to plan and play, on the front page.
 *
 * The visitor drags the stop and target, sees the grade follow, and plays it
 * out. The letter does not change when the result comes in, which says what
 * this site is about faster than a paragraph can.
 */
export default function HeroTrade({ charts }: { charts: HeroChart[] }) {
  const [at, setAt] = useState(0);
  const chart = charts[at % charts.length];
  const [plan, setPlan] = useState(() => opening(charts[0]));
  const [shown, setShown] = useState(0);
  const [playing, setPlaying] = useState(false);
  const { top, bottom } = useMemo(() => rangeOf(chart), [chart]);

  const grade = gradePlan({ direction: chart.direction, entry: chart.entry, ...plan }, DEFAULT_RULES);
  const playable = grade.rr !== null;
  const result = useMemo(
    () =>
      playable
        ? replay(chart.future, { direction: chart.direction, entry: chart.entry, ...plan }, { closeAtBell: true })
        : null,
    [chart, plan, playable],
  );
  const last = result ? result.exit.bar + 1 : 0;
  const done = shown > 0 && !playing && shown >= last;

  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (!playing) return;
    timer.current = setInterval(() => {
      setShown((n) => {
        if (n + 1 >= last) setPlaying(false);
        return Math.min(n + 1, last);
      });
    }, STEP_MS);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [playing, last]);

  function play() {
    if (!result) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) setShown(last);
    else setPlaying(true);
  }

  function next() {
    const n = (at + 1) % charts.length;
    setAt(n);
    setPlan(opening(charts[n]));
    setShown(0);
    setPlaying(false);
  }

  const y = (p: number) => ((top - p) / (top - bottom)) * H;
  const slots = chart.bars.length + AHEAD;
  const slot = W / slots;
  const from = Math.max(0, shown - AHEAD + 2);
  const bars = [...chart.bars, ...chart.future.slice(0, shown)].slice(from);
  const verb = chart.direction === "long" ? "buy" : "sell short";

  return (
    <div className="card overflow-hidden">
      <PlanLines
        values={{ entry: chart.entry, ...plan }}
        fixed={["entry"]}
        locked={shown > 0 || playing}
        heightOf={(p) => (top - p) / (top - bottom)}
        priceAt={(h) => top - h * (top - bottom)}
        step={0.05}
        format={(p) => p.toFixed(2)}
        onMove={(id: LineId, p) => {
          if (id !== "entry") setPlan((was) => ({ ...was, [id]: cents(p) }));
        }}
      >
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`Practice chart. You ${verb} at ${chart.entry.toFixed(2)}.`}
          className="block h-72 w-full bg-surface sm:h-96"
        >
          {bars.map((b, i) => {
            const x = (i + 0.5) * slot;
            const color = b.c >= b.o ? "var(--buy)" : "var(--sell)";
            return (
              <g key={from + i} stroke={color} fill={color}>
                <line x1={x} x2={x} y1={y(b.h)} y2={y(b.l)} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                <rect
                  x={x - slot * 0.32}
                  width={slot * 0.64}
                  y={y(Math.max(b.o, b.c))}
                  height={Math.max(1.5, Math.abs(y(b.o) - y(b.c)))}
                  stroke="none"
                />
              </g>
            );
          })}
        </svg>
      </PlanLines>

      <div className="border-t border-border p-4 sm:p-5">
        {done && result ? (
          <div role="status">
            <p className={`tabular font-display text-xl font-bold ${result.r > 0 ? "text-buy" : "text-sell"}`}>
              {result.exit.kind === "target"
                ? `Target hit. You made ${result.r.toFixed(2)}× what you risked.`
                : result.exit.kind === "stop"
                  ? `Stopped out. You lost ${Math.abs(result.r).toFixed(2)}× what you risked.`
                  : `The day ended first. You ${result.r >= 0 ? "made" : "lost"} ${Math.abs(result.r).toFixed(2)}× what you risked.`}
            </p>
            <p className="mt-1.5 text-sm text-muted">
              Your plan is still {grade.letter === "A" || grade.letter === "F" ? "an" : "a"}{" "}
              <strong className="text-fg">{grade.letter}</strong>. One result says very little about whether
              the plan was good, so the grade never moves with the money.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <button type="button" onClick={next} className="rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-bg transition-transform duration-150 ease-out active:scale-[0.97]">
                Try another chart
              </button>
              <Link href="/drills/replay/" className="rounded-xl border border-border px-4 py-2.5 text-sm font-medium transition-colors hover:border-accent hover:text-accent">
                Do the full drill
              </Link>
            </div>
          </div>
        ) : (
          <>
            <PlanVerdict grade={grade} />
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={play}
                disabled={!playable || playing}
                className="rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-bg transition-transform duration-150 ease-out active:scale-[0.97] disabled:opacity-40"
              >
                {playing ? "Playing…" : "Play it out"}
              </button>
              <p className="min-w-0 flex-1 basis-48 text-xs text-muted">
                You {verb} at {chart.entry.toFixed(2)}. Drag the stop and the target, then play. Made-up prices, no money.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
