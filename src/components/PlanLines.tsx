"use client";

import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

export type LineId = "entry" | "stop" | "target";

export const LINE_NAMES: Record<LineId, string> = {
  entry: "Entry",
  stop: "Stop",
  target: "Target",
};

const LOOK: Record<LineId, { line: string; tag: string }> = {
  entry: { line: "border-accent", tag: "bg-accent text-bg" },
  stop: { line: "border-sell", tag: "bg-sell text-bg" },
  target: { line: "border-buy", tag: "bg-buy text-bg" },
};

/**
 * Entry, stop and target as lines you drag up and down over any chart.
 *
 * It knows nothing about the chart underneath: the caller says what price is at
 * a height and what height a price is at (0 at the top, 1 at the bottom), so
 * the same lines work on a photo of a chart and on one the site draws.
 */
export default function PlanLines({
  values,
  heightOf,
  priceAt,
  step,
  format,
  onMove,
  locked = false,
  fixed = [],
  children,
}: {
  values: Partial<Record<LineId, number | null>>;
  heightOf: (price: number) => number;
  priceAt: (height: number) => number;
  /** How far one arrow-key press moves a line. */
  step: number;
  format: (price: number) => string;
  onMove?: (id: LineId, price: number) => void;
  locked?: boolean;
  /** Lines that are shown but cannot be moved. */
  fixed?: LineId[];
  children: ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const ids = (["target", "stop", "entry"] as LineId[]).filter(
    (id) => typeof values[id] === "number",
  );

  function drag(id: LineId, e: PointerEvent<HTMLDivElement>) {
    const box = frame.current?.getBoundingClientRect();
    if (!box || box.height === 0) return;
    onMove?.(id, priceAt(clamp((e.clientY - box.top) / box.height)));
  }

  function key(id: LineId, e: KeyboardEvent<HTMLDivElement>) {
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (!by) return;
    e.preventDefault();
    // stay on the chart, like a drag does
    const next = (values[id] as number) + by * step;
    onMove?.(id, Math.min(priceAt(0), Math.max(priceAt(1), next)));
  }

  const zone = (from: LineId, to: LineId, color: string) => {
    const a = values[from];
    const b = values[to];
    if (typeof a !== "number" || typeof b !== "number") return null;
    const top = clamp(Math.min(heightOf(a), heightOf(b)));
    const low = clamp(Math.max(heightOf(a), heightOf(b)));
    return (
      <div
        aria-hidden
        className={`pointer-events-none absolute inset-x-0 ${color}`}
        style={{ top: `${top * 100}%`, height: `${(low - top) * 100}%` }}
      />
    );
  };

  return (
    <div ref={frame} className="relative select-none overflow-hidden">
      {children}
      {zone("entry", "target", "bg-buy/10")}
      {zone("entry", "stop", "bg-sell/10")}
      {ids.map((id) => {
        const price = values[id] as number;
        const at = clamp(heightOf(price));
        const still = locked || fixed.includes(id);
        return (
          <div
            key={id}
            role="slider"
            tabIndex={still ? -1 : 0}
            aria-label={`${LINE_NAMES[id]} line`}
            aria-orientation="vertical"
            aria-valuemin={priceAt(1)}
            aria-valuemax={priceAt(0)}
            aria-valuenow={price}
            aria-valuetext={format(price)}
            aria-disabled={still || undefined}
            onKeyDown={still ? undefined : (e) => key(id, e)}
            onPointerDown={
              still
                ? undefined
                : (e) => {
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    drag(id, e);
                  }
            }
            onPointerMove={
              still
                ? undefined
                : (e) => {
                    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) drag(id, e);
                  }
            }
            style={{ top: `${at * 100}%`, touchAction: "none" }}
            className={`group absolute inset-x-0 -mt-4 flex h-8 items-center ${still ? "pointer-events-none" : "cursor-ns-resize"}`}
          >
            <span aria-hidden className={`absolute inset-x-0 top-1/2 border-t-2 ${LOOK[id].line} ${id === "entry" ? "" : "border-dashed"}`} />
            <span
              // Entry sits between the other two, so moving its tag along keeps
              // all three readable when the prices are close together.
              className={`tabular relative ${id === "entry" ? "ml-[38%]" : "ml-2"} flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold shadow-sm transition-transform duration-150 ease-out group-active:scale-105 ${LOOK[id].tag}`}
            >
              {!still && <span aria-hidden className="text-[10px] leading-none opacity-80">↕</span>}
              {LINE_NAMES[id]} {format(price)}
            </span>
          </div>
        );
      })}
    </div>
  );
}
