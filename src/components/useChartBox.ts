"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

const FULL = 900;
/** Below this a chart is drawn taller, and `globals.css` agrees. */
const NARROW = 600;

/**
 * The size to draw a chart at, so its writing is the size it says it is.
 *
 * Charts used to be drawn 900 wide and shrunk to fit. On a phone that turned
 * 11-pixel prices into 4-pixel ones. Now the drawing is as wide as the space it
 * has. The shape is also set in CSS, so nothing on the page moves when the
 * width becomes known. Put `box` and `style` on a `chart-box` around the svg.
 */
export function useChartBox(fullHeight: number) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(FULL);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(() => {
      const width = Math.round(el.clientWidth);
      if (width > 0) setW(Math.min(FULL, Math.max(280, width)));
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const H = W < NARROW ? Math.round(W * 0.75) : Math.round((W * fullHeight) / FULL);
  const style = { "--chart-shape": `${FULL} / ${fullHeight}` } as CSSProperties;
  return { box, style, W, H };
}
