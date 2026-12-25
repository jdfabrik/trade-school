"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { CHALLENGES, candleFrom, describe, smooth, type Path } from "@/lib/candle";

const W = 600;
const H = 360;
/** Points across the five minutes. */
const POINTS = 61;
const y = (price: number) => H - 20 - (price / 100) * (H - 40);

/**
 * Draw a price path; watch the candle form beside it.
 *
 * Drawing only ever moves forward in time, like a market: dragging back to the
 * left changes nothing. Anyone who cannot or would rather not draw can have an
 * example of each challenge played for them.
 */
export default function CandleLab() {
  const [at, setAt] = useState(0);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [path, setPath] = useState<Path>([]);
  const [playing, setPlaying] = useState<Path | null>(null);
  const [checked, setChecked] = useState<"passed" | "not yet" | "shown" | null>(null);
  const board = useRef<SVGSVGElement>(null);
  const drawing = useRef(false);
  const latest = useRef<Path>([]);

  const challenge = CHALLENGES[at];
  const finished = path.length === POINTS;
  const candle = path.length > 1 ? candleFrom(path) : null;
  const said = candle ? describe(candle) : null;

  function put(next: Path) {
    latest.current = next;
    setPath(next);
  }

  // Playing an example draws it at the speed a hand would.
  useEffect(() => {
    if (!playing) return;
    let n = 1;
    const id = setInterval(() => {
      n = Math.min(POINTS, n + 1);
      put(playing.slice(0, n));
      if (n === POINTS) {
        setPlaying(null);
        setChecked("shown");
      }
    }, 28);
    return () => clearInterval(id);
  }, [playing]);

  function point(e: PointerEvent<SVGSVGElement>): { slot: number; price: number } | null {
    const box = board.current?.getBoundingClientRect();
    if (!box || box.width === 0) return null;
    const share = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    const py = ((e.clientY - box.top) / box.height) * H;
    return {
      slot: Math.round(share * (POINTS - 1)),
      price: Math.min(100, Math.max(0, ((H - 20 - py) / (H - 40)) * 100)),
    };
  }

  function down(e: PointerEvent<SVGSVGElement>) {
    const p = point(e);
    if (!p) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setPlaying(null);
    setChecked(null);
    drawing.current = true;
    put([p.price]);
  }

  function move(e: PointerEvent<SVGSVGElement>) {
    if (!drawing.current) return;
    const p = point(e);
    if (!p) return;
    const was = latest.current;
    if (p.slot < was.length) return;
    const from = was[was.length - 1];
    const gap = p.slot - was.length + 1;
    put([...was, ...Array.from({ length: gap }, (_, i) => from + ((p.price - from) * (i + 1)) / gap)]);
    if (p.slot === POINTS - 1) finish();
  }

  function finish() {
    if (!drawing.current) return;
    drawing.current = false;
    const drawn = latest.current;
    if (drawn.length < POINTS / 3) return; // a tap, not a drawing
    // Lifting early stretches what was drawn over the whole five minutes.
    const full = drawn.length === POINTS ? drawn : smooth(drawn, POINTS);
    put(full);
    const ok = challenge.passed(full, candleFrom(full));
    setChecked(ok ? "passed" : "not yet");
    if (ok) setDone((d) => new Set(d).add(challenge.id));
  }

  /**
   * Drawing without a mouse: every press moves half a minute on, up, down or
   * level, so ten presses make a candle.
   */
  function key(e: KeyboardEvent<SVGSVGElement>) {
    const by = { ArrowUp: 9, ArrowDown: -9, ArrowRight: 0 }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    setPlaying(null);
    const was = latest.current.length > 0 && latest.current.length < POINTS ? latest.current : [50];
    if (was.length === 1) setChecked(null);
    const from = was[was.length - 1];
    const to = Math.min(100, Math.max(0, from + by));
    put([...was, ...Array.from({ length: 6 }, (_, i) => from + ((to - from) * (i + 1)) / 6)]);
    drawing.current = true;
    if (latest.current.length >= POINTS) finish();
  }

  function go(index: number) {
    setAt(index);
    setPlaying(null);
    setChecked(null);
    put([]);
  }

  function show() {
    drawing.current = false;
    setChecked(null);
    const full = smooth(challenge.example, POINTS);
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      put(full);
      setChecked("shown");
    } else setPlaying(full);
  }

  const color = candle ? (candle.c >= candle.o ? "var(--buy)" : "var(--sell)") : "var(--muted)";
  const line = path.map((p, i) => `${i ? "L" : "M"}${((i / (POINTS - 1)) * W).toFixed(1)} ${y(p).toFixed(1)}`).join("");

  return (
    <div>
      <ol className="flex flex-wrap gap-2" aria-label="Challenges">
        {CHALLENGES.map((c, i) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => go(i)}
              aria-current={i === at ? "step" : undefined}
              aria-label={`Challenge ${i + 1}${done.has(c.id) ? ", done" : ""}`}
              className={`tabular h-10 w-10 rounded-lg border text-sm font-semibold transition-colors ${
                i === at
                  ? "border-accent bg-accent-soft text-accent"
                  : done.has(c.id)
                    ? "border-buy/50 bg-buy/10 text-buy"
                    : "border-border text-muted hover:border-accent"
              }`}
            >
              {done.has(c.id) ? "✓" : i + 1}
            </button>
          </li>
        ))}
      </ol>

      <h2 className="mt-5 max-w-2xl font-display text-xl font-semibold sm:text-2xl">{challenge.ask}</h2>
      <p className="mt-1.5 text-sm text-muted">{challenge.hint}</p>

      <div className="card mt-5 grid grid-cols-[1fr_6.5rem] overflow-hidden sm:grid-cols-[1fr_13rem]">
        <div className="relative">
          <svg
            ref={board}
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            role="application"
            tabIndex={0}
            aria-label="Drawing area. Draw a price path from left to right, or press the up, down and right arrow keys: ten presses make a candle."
            onKeyDown={key}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={finish}
            onPointerCancel={finish}
            style={{ touchAction: "none" }}
            className="block h-72 w-full cursor-crosshair sm:h-96"
          >
            {[20, 40, 60, 80].map((p) => (
              <line key={p} x1={0} x2={W} y1={y(p)} y2={y(p)} stroke="var(--border)" vectorEffect="non-scaling-stroke" />
            ))}
            {candle && (
              <line x1={0} x2={W} y1={y(candle.o)} y2={y(candle.o)} stroke="var(--muted)" strokeDasharray="4 5" vectorEffect="non-scaling-stroke" />
            )}
            <path d={line} fill="none" stroke={color} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {path.length === 0 && (
            <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-6 text-center text-muted">
              Draw here, left to right, or use the arrow keys
            </p>
          )}
          <div className="pointer-events-none absolute inset-x-3 bottom-1.5 flex justify-between font-mono text-[11px] text-muted">
            <span>open</span>
            <span>5 minutes</span>
            <span>close</span>
          </div>
        </div>

        <div className="border-l border-border bg-surface-2">
          <svg viewBox={`0 0 130 ${H}`} preserveAspectRatio="none" role="img" aria-label={said ? `Your candle: ${said.name}` : "Your candle appears here"} className="block h-72 w-full sm:h-96">
            {candle && (
              <g>
                <line x1={65} x2={65} y1={y(candle.h)} y2={y(candle.l)} stroke={color} strokeWidth={3} vectorEffect="non-scaling-stroke" />
                <rect x={38} width={54} y={y(Math.max(candle.o, candle.c))} height={Math.max(2, Math.abs(y(candle.o) - y(candle.c)))} fill={color} />
              </g>
            )}
          </svg>
        </div>
      </div>

      <dl className="tabular mt-3 grid grid-cols-4 gap-2 text-center text-sm">
        {([["Open", candle?.o], ["High", candle?.h], ["Low", candle?.l], ["Close", candle?.c]] as const).map(([name, v]) => (
          <div key={name} className="rounded-lg border border-border bg-surface px-2 py-1.5">
            <dt className="text-xs text-muted">{name}</dt>
            <dd className="font-semibold">{v === undefined ? "–" : v.toFixed(0)}</dd>
          </div>
        ))}
      </dl>

      <div role="status" className="mt-5 min-h-24 max-w-2xl">
        {finished && said && checked && (
          <>
            <p className={`font-display text-lg font-semibold ${checked === "passed" ? "text-buy" : ""}`}>
              {checked === "passed" ? "That is it. " : checked === "shown" ? "Like this. " : "Not quite. "}
              You made: {said.name.toLowerCase()}.
            </p>
            <p className="mt-1 text-muted">{checked === "not yet" ? said.meaning : challenge.lesson}</p>
          </>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-3">
        {checked === "passed" && at < CHALLENGES.length - 1 && (
          <button type="button" onClick={() => go(at + 1)} className="rounded-xl bg-accent px-5 py-2.5 font-medium text-bg transition-transform duration-150 ease-out active:scale-[0.97]">
            Next challenge
          </button>
        )}
        <button type="button" onClick={show} disabled={playing !== null} className="rounded-xl border border-border px-5 py-2.5 font-medium transition-colors hover:border-accent hover:text-accent disabled:opacity-40">
          Show me one
        </button>
      </div>
      {done.size === CHALLENGES.length && (
        <p className="mt-5 font-display text-lg font-semibold">All six done. You can read any candle on a chart now.</p>
      )}
    </div>
  );
}
