"use client";

import { useId, useMemo, type KeyboardEvent } from "react";
import { useChartBox } from "@/components/useChartBox";
import type { Bar } from "@/data/index";

/**
 * A candlestick chart, drawn as inline SVG.
 *
 * Shared by every interactive lesson on the site, so the candles a learner sees
 * while being taught what a wick is are the same ones they later mark up in a
 * drill.
 *
 * A fixed viewBox with non-scaling strokes means it scales to any width without
 * the line weights distorting, which is what keeps it legible on a phone.
 */

export interface PriceLine {
  price: number;
  label: string;
  /** buy = green, sell = red, plain = accent, muted = grey. */
  tone?: "buy" | "sell" | "plain" | "muted";
  dashed?: boolean;
}

export interface Marker {
  index: number;
  price: number;
  side: "buy" | "sell";
  label?: string;
}

const PAD = { top: 16, right: 64, bottom: 24, left: 10 };

export default function CandleChart({
  bars,
  dates,
  height = 340,
  lines = [],
  markers = [],
  /** Bars from this index on are drawn faded, for "the rest is hidden". */
  hideFrom,
  /** Highlight one bar, for teaching what a single candle is made of. */
  focusIndex,
  onFocus,
  ariaLabel,
  shadeBetween,
  slots,
  overlay,
}: {
  bars: Bar[];
  dates?: string[];
  height?: number;
  lines?: PriceLine[];
  markers?: Marker[];
  hideFrom?: number;
  focusIndex?: number;
  onFocus?: (index: number) => void;
  ariaLabel?: string;
  /** A shaded band, used to show the distance between two prices. */
  shadeBetween?: { from: number; to: number; tone: "buy" | "sell" };
  /**
   * Width of the chart in candles. With it, candles keep their place as more
   * appear on the right; without it, the given candles fill the width.
   */
  slots?: number;
  /** A line through one value per candle, such as a moving average. Drawn only as far as the candles go. */
  overlay?: { values: number[]; label: string };
}) {
  const clipId = useId();
  const { box, style, W, H } = useChartBox(height);

  const geom = useMemo(() => {
    const prices = bars.flatMap((b) => [b.h, b.l]);
    for (const l of lines) if (Number.isFinite(l.price)) prices.push(l.price);
    if (overlay) {
      for (const v of overlay.values.slice(0, bars.length)) if (Number.isFinite(v)) prices.push(v);
    }
    const lo = Math.min(...prices);
    const hi = Math.max(...prices);
    const span = hi - lo || 1;
    const yMin = lo - span * 0.08;
    const yMax = hi + span * 0.08;

    const innerW = W - PAD.left - PAD.right;
    const innerH = H - PAD.top - PAD.bottom;
    const step = innerW / Math.max(slots ?? bars.length, bars.length, 1);

    return {
      x: (i: number) => PAD.left + step * (i + 0.5),
      y: (v: number) =>
        PAD.top + innerH - ((v - yMin) / (yMax - yMin)) * innerH,
      barW: Math.max(1.5, Math.min(14, step * 0.66)),
      innerH,
      ticks: Array.from({ length: 5 }, (_, i) => yMin + ((yMax - yMin) * i) / 4),
    };
  }, [bars, lines, W, H, slots, overlay]);

  // Two lines close together would print their names on top of each other.
  const labelY = new Map<PriceLine, number>();
  let above = -Infinity;
  for (const l of lines.filter((l) => Number.isFinite(l.price)).sort((a, b) => b.price - a.price)) {
    above = Math.max(geom.y(l.price) - 6, above + 14);
    labelY.set(l, above);
  }

  const toneColour = (tone: PriceLine["tone"]) =>
    tone === "buy"
      ? "var(--buy)"
      : tone === "sell"
        ? "var(--sell)"
        : tone === "muted"
          ? "var(--muted)"
          : "var(--accent)";

  /**
   * When candles can be picked, the whole chart is one keyboard control: Tab to
   * it, then Left / Right (or Home / End) to move the pick. It is a slider so a
   * screen reader announces the new candle each time it moves.
   */
  const pickable = onFocus !== undefined;
  const last = bars.length - 1;
  const onKeyDown = (e: KeyboardEvent<SVGSVGElement>) => {
    if (!onFocus || last < 0) return;
    const at = focusIndex ?? -1;
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") next = at + 1;
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = at - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = last;
    if (next === null) return;
    e.preventDefault();
    onFocus(Math.min(last, Math.max(0, next)));
  };
  const picked = focusIndex !== undefined ? bars[focusIndex] : undefined;
  const valueText = picked
    ? `Candle ${focusIndex! + 1} of ${bars.length}` +
      `${dates?.[focusIndex!] ? `, ${dates[focusIndex!]}` : ""}. ` +
      `Opened at $${picked.o.toFixed(2)}, high $${picked.h.toFixed(2)}, ` +
      `low $${picked.l.toFixed(2)}, closed at $${picked.c.toFixed(2)}.`
    : "No candle picked. Press the left or right arrow key to pick one.";

  return (
    <div ref={box} style={style} className="chart-box overflow-hidden rounded-xl border border-border bg-surface">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        role={pickable ? "slider" : "img"}
        aria-label={ariaLabel ?? `Candlestick chart of ${bars.length} bars`}
        {...(pickable
          ? {
              tabIndex: 0,
              "aria-valuemin": 1,
              "aria-valuemax": bars.length,
              "aria-valuenow": focusIndex !== undefined ? focusIndex + 1 : undefined,
              "aria-valuetext": valueText,
              "aria-orientation": "horizontal" as const,
              onKeyDown,
              className:
                "rounded-xl focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent",
            }
          : {})}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={0} y={0} width={W - PAD.right} height={H} />
          </clipPath>
        </defs>

        {/* price gridlines */}
        {geom.ticks.map((v, i) => (
          <g key={i}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={geom.y(v)}
              y2={geom.y(v)}
              stroke="var(--border)"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
            <text
              x={W - PAD.right + 8}
              y={geom.y(v) + 4}
              fill="var(--muted)"
              fontSize="11"
              fontFamily="var(--font-mono)"
            >
              {v.toFixed(2)}
            </text>
          </g>
        ))}

        {/* the band between two prices, e.g. entry to stop */}
        {shadeBetween && Number.isFinite(shadeBetween.from) && Number.isFinite(shadeBetween.to) && (
          <rect
            x={PAD.left}
            width={W - PAD.right - PAD.left}
            y={Math.min(geom.y(shadeBetween.from), geom.y(shadeBetween.to))}
            height={Math.abs(geom.y(shadeBetween.from) - geom.y(shadeBetween.to))}
            fill={shadeBetween.tone === "buy" ? "var(--buy)" : "var(--sell)"}
            opacity="0.12"
          />
        )}

        {/* the hidden region */}
        {hideFrom !== undefined && hideFrom < bars.length && (
          <rect
            x={geom.x(hideFrom) - geom.barW}
            y={PAD.top}
            width={W - PAD.right - (geom.x(hideFrom) - geom.barW)}
            height={geom.innerH}
            fill="var(--muted)"
            opacity="0.1"
          />
        )}

        {/* candles */}
        <g clipPath={`url(#${clipId})`}>
          {bars.map((b, i) => {
            const up = b.c >= b.o;
            const colour = up ? "var(--buy)" : "var(--sell)";
            const hidden = hideFrom !== undefined && i >= hideFrom;
            const focused = focusIndex === i;
            const bodyTop = geom.y(Math.max(b.o, b.c));
            const bodyBottom = geom.y(Math.min(b.o, b.c));
            return (
              <g
                key={i}
                opacity={hidden ? 0.18 : focusIndex !== undefined && !focused ? 0.3 : 1}
                onClick={onFocus ? () => onFocus(i) : undefined}
                style={onFocus ? { cursor: "pointer" } : undefined}
              >
                {/* wick */}
                <line
                  x1={geom.x(i)}
                  x2={geom.x(i)}
                  y1={geom.y(b.h)}
                  y2={geom.y(b.l)}
                  stroke={colour}
                  strokeWidth={focused ? 2.5 : 1.25}
                  vectorEffect="non-scaling-stroke"
                />
                {/* body */}
                <rect
                  x={geom.x(i) - geom.barW / 2}
                  y={bodyTop}
                  width={geom.barW}
                  height={Math.max(1.5, bodyBottom - bodyTop)}
                  fill={colour}
                  stroke={focused ? "var(--fg)" : "none"}
                  strokeWidth={focused ? 1.5 : 0}
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            );
          })}
        </g>

        {overlay && bars.length > 1 && (
          <polyline
            data-overlay=""
            aria-hidden
            points={overlay.values
              .slice(0, bars.length)
              .map((v, i) => (Number.isFinite(v) ? `${geom.x(i).toFixed(1)},${geom.y(v).toFixed(1)}` : ""))
              .filter(Boolean)
              .join(" ")}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="1.75"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            clipPath={`url(#${clipId})`}
          />
        )}

        {/* horizontal price lines */}
        {lines
          .filter((l) => Number.isFinite(l.price))
          .map((l, i) => (
            <g key={i}>
              <line
                x1={PAD.left}
                x2={W - PAD.right}
                y1={geom.y(l.price)}
                y2={geom.y(l.price)}
                stroke={toneColour(l.tone)}
                strokeWidth="1.5"
                strokeDasharray={l.dashed === false ? undefined : "6 4"}
                vectorEffect="non-scaling-stroke"
              />
              <text
                x={PAD.left + 6}
                y={labelY.get(l)}
                fill={toneColour(l.tone)}
                stroke="var(--surface)"
                strokeWidth="3"
                paintOrder="stroke"
                fontSize="12"
                fontFamily="var(--font-mono)"
              >
                {l.label}
              </text>
            </g>
          ))}

        {/* trade markers */}
        {markers.map((m, i) => {
          const buy = m.side === "buy";
          const colour = buy ? "var(--buy)" : "var(--sell)";
          const cx = geom.x(m.index);
          const cy = geom.y(m.price);
          return (
            <g key={i}>
              <path
                d={`M${cx} ${cy + (buy ? 10 : -10)} l-5 ${buy ? 8 : -8} l10 0 Z`}
                fill={colour}
              />
              <title>{m.label ?? `${buy ? "Buy" : "Sell"} at ${m.price.toFixed(2)}`}</title>
            </g>
          );
        })}

        {/* dates */}
        {dates &&
          [0, bars.length - 1].map((i) =>
            dates[i] ? (
              <text
                key={i}
                x={geom.x(i)}
                y={H - 6}
                fill="var(--muted)"
                fontSize="11"
                fontFamily="var(--font-mono)"
                textAnchor={i === 0 ? "start" : "end"}
              >
                {dates[i]}
              </text>
            ) : null,
          )}
      </svg>
    </div>
  );
}
