"use client";

import { useEffect, useMemo, useState } from "react";
import PlanLines, { LINE_NAMES, type LineId } from "@/components/PlanLines";
import PlanVerdict from "@/components/PlanVerdict";
import { READER_MEGABYTES, readChart, readerSupported, type ReadResult, type Stage } from "@/lib/chartReader/client";
import { heightOf, nothingRead, priceAt, roundTo } from "@/lib/chartReader/interpret";
import { gradePlan } from "@/lib/planGrade";
import type { TradingRules } from "@/lib/rules";
import { affordableSize, type Direction } from "@/lib/trade";

export interface PicturePlan {
  direction: Direction;
  entry: string;
  stop: string | null;
  target: string | null;
  size?: string;
  symbol?: string;
}

const IDS: LineId[] = ["entry", "stop", "target"];
const COLOR: Record<LineId, string> = { entry: "text-accent", stop: "text-sell", target: "text-buy" };

function number(text: string): number | null {
  const n = Number(text);
  return text.trim() === "" || !Number.isFinite(n) || n <= 0 ? null : n;
}

/**
 * Drop in a picture, get the plan on it graded.
 *
 * The reading happens in this browser; nothing is sent. What it finds is drawn
 * back onto the picture as lines, because the quickest honest check of "did it
 * read this right" is to see the line sitting where you put it. Nothing reaches
 * the trade form until the trader says the lines are right.
 */
export default function PictureGrade({
  blob,
  rules,
  accountSize,
  onUse,
}: {
  blob: Blob;
  rules: TradingRules;
  accountSize: number;
  onUse: (plan: PicturePlan) => void;
}) {
  const [stage, setStage] = useState<Stage | null>(null);
  const [result, setResult] = useState<ReadResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [url, setUrl] = useState<string | null>(null);
  const [text, setText] = useState<Record<LineId, string>>({ entry: "", stop: "", target: "" });
  /** Lines put there as a starting point, not read off the picture. */
  const [placed, setPlaced] = useState<Set<LineId>>(new Set());
  const [chosen, setChosen] = useState<Direction | null>(null);
  const [used, setUsed] = useState(false);

  const showing = result?.straightened ?? blob;
  useEffect(() => {
    const made = URL.createObjectURL(showing);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address only exists once made, and must be released with it
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [showing]);

  useEffect(() => {
    const stop = new AbortController();
    readChart(blob, { signal: stop.signal, onStage: (s) => !stop.signal.aborted && setStage(s) }).then(
      (r) => {
        if (stop.signal.aborted) return;
        const { reading, height } = r;
        const s = reading.scale;
        const show = (n: number) => (s ? n.toFixed(s.decimals) : String(n));
        const next = { entry: "", stop: "", target: "" };
        for (const id of IDS) {
          const got = reading[id];
          if (got) next[id] = got.source === "printed" ? String(got.price) : show(got.price);
        }
        const start = new Set<LineId>();
        // The scale was read but no plan is drawn: put lines there to drag.
        if (s && !reading.entry && !reading.stop && !reading.target) {
          const at = { entry: 0.5, stop: 0.62, target: 0.26 };
          for (const id of IDS) {
            next[id] = show(priceAt(s, at[id] * height));
            start.add(id);
          }
        }
        setText(next);
        setPlaced(start);
        setChosen(reading.direction);
        setResult(r);
      },
      (e: unknown) => {
        if (!stop.signal.aborted) setError(e instanceof Error ? e.message : "The picture could not be read.");
      },
    );
    return () => stop.abort();
  }, [blob, attempt]);

  const reading = result?.reading ?? null;
  const scale = reading?.scale ?? null;
  const entry = number(text.entry);
  const stop = number(text.stop);
  const target = number(text.target);

  // A target says which way the trade was meant to go. The stop is never used
  // for this: "is the stop on the right side" could then never be answered no.
  const direction: Direction | null =
    chosen ?? (entry !== null && target !== null && entry !== target ? (target > entry ? "long" : "short") : null);
  const untouched = placed.size > 0;

  const grade = useMemo(
    () => (entry !== null && direction ? gradePlan({ direction, entry, stop, target }, rules) : null),
    [entry, stop, target, direction, rules],
  );
  const size =
    entry !== null && stop !== null && stop !== entry
      ? affordableSize(accountSize, rules.maxRiskPct, entry, stop, { explain: true })
      : null;

  function change(id: LineId, value: string) {
    setText((t) => ({ ...t, [id]: value }));
    setUsed(false);
    setPlaced((p) => {
      if (!p.has(id)) return p;
      const next = new Set(p);
      next.delete(id);
      return next;
    });
  }

  function confirm() {
    if (entry === null || !direction) return;
    onUse({
      direction,
      entry: text.entry.trim(),
      stop: stop === null ? null : text.stop.trim(),
      target: target === null ? null : text.target.trim(),
      ...(reading?.size ? { size: String(reading.size) } : {}),
      ...(reading?.symbol ? { symbol: reading.symbol } : {}),
    });
    setUsed(true);
  }

  const picture = url && (
    // eslint-disable-next-line @next/next/no-img-element -- a picture from this browser; there is no server to optimise it
    <img src={url} alt="Your chart" draggable={false} className="block w-full" />
  );

  /* ------------------------------- reading ------------------------------- */

  if (!result && !error) {
    const loading = stage?.kind === "loading" && stage.share < 1;
    const share = stage ? Math.round(stage.share * 100) : 0;
    return (
      <div className="mt-4 overflow-hidden rounded-xl border border-border">
        <div className="relative max-h-[28rem] overflow-hidden">
          <div className="opacity-50">{picture}</div>
          <div aria-hidden className="reader-sweep absolute inset-x-0 h-16" />
        </div>
        <div className="border-t border-border p-4">
          <p role="status" className="text-sm font-medium">
            {loading ? "Getting the chart reader ready" : "Reading your chart"}
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full origin-left rounded-full bg-accent transition-transform duration-200 ease-out" style={{ transform: `scaleX(${share / 100})` }} />
          </div>
          <p className="mt-2 text-xs text-muted">
            {loading
              ? `A one-time download of about ${READER_MEGABYTES} MB. After this it takes a few seconds.`
              : "This happens on your device. The picture is not sent anywhere."}
          </p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mt-4 rounded-xl border border-warn/30 bg-warn-soft p-4 text-sm text-warn">
        <p>{error} You can still type the prices in below.</p>
        {readerSupported() && (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setStage(null);
              setAttempt((n) => n + 1);
            }}
            className="mt-2 font-medium underline underline-offset-4"
          >
            Try again
          </button>
        )}
      </div>
    );
  }

  /* -------------------------------- result ------------------------------- */

  const blank = reading !== null && nothingRead(reading);
  const doubts = IDS.filter((id) => reading?.[id]?.doubt);
  const heightPx = result!.height;
  const intro = blank
    ? "No prices could be read on this picture. Type them in here and the plan is graded the same way."
    : untouched
      ? `Your chart's price scale was ${scale?.sure === false ? "hard to read, so check the prices as you go" : "read"}, but no trade is marked on it. Drag the three lines to where you got in, your stop and your target.`
      : scale
        ? "Check that each line sits where yours does. Drag any that do not, or type the price."
        : "The prices were read, but not the chart's price scale, so check each one against your chart.";

  return (
    <section aria-label="What your picture shows" className="mt-4 overflow-hidden rounded-xl border border-border">
      {scale ? (
        <PlanLines
          values={{ entry, stop, target }}
          heightOf={(p) => heightOf(scale, p) / heightPx}
          priceAt={(h) => priceAt(scale, h * heightPx)}
          step={10 ** -scale.decimals}
          format={(p) => p.toFixed(scale.decimals)}
          onMove={(id, p) => change(id, roundTo(Math.max(p, 10 ** -scale.decimals), scale.decimals).toFixed(scale.decimals))}
        >
          {picture}
        </PlanLines>
      ) : (
        <div className="max-h-[28rem] overflow-hidden">{picture}</div>
      )}

      <div className="border-t border-border p-4">
        <p className="text-sm text-muted">{intro}</p>
        {doubts.map((id) => (
          <p key={id} className="mt-2 rounded-lg border border-warn/40 bg-warn-soft px-3 py-2 text-sm text-warn">
            <strong className="font-semibold">{LINE_NAMES[id]}:</strong> {reading![id]!.doubt}
          </p>
        ))}

        <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
          {IDS.map((id) => (
            <label key={id} className="block text-sm">
              <span className={`font-medium ${COLOR[id]}`}>{LINE_NAMES[id]}</span>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                value={text[id]}
                placeholder="none"
                aria-label={`${LINE_NAMES[id]} price on your chart`}
                onChange={(e) => change(id, e.target.value)}
                className="plain-number tabular mt-1 w-full min-w-0 rounded-lg border border-border bg-surface px-2 py-2 text-base"
              />
            </label>
          ))}
        </div>

        <div role="group" aria-label="Did you buy or sell?" className="mt-3 flex gap-2">
          {([["long", "I bought"], ["short", "I sold short"]] as const).map(([d, name]) => (
            <button
              key={d}
              type="button"
              aria-pressed={direction === d}
              onClick={() => {
                setChosen(d);
                setUsed(false);
              }}
              className={`flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                direction === d ? "border-accent bg-accent-soft text-accent" : "border-border hover:border-accent"
              }`}
            >
              {name}
            </button>
          ))}
        </div>

        <div className="mt-5 border-t border-border pt-5">
          {untouched ? (
            <p className="text-sm font-medium">Your grade appears here once you have placed all three lines. No stop or no target? Clear its box instead.</p>
          ) : grade ? (
            <PlanVerdict grade={grade}>
              {size && size.size > 0 && grade.letter !== "F" && (
                <p className="mt-3 text-sm text-muted">
                  With this stop, risking {rules.maxRiskPct}% of your account means{" "}
                  <strong className="tabular text-fg">{size.size.toLocaleString("en-US")} shares</strong>
                  {size.limitedByCash ? ", which is all your account can pay for" : ""}.
                </p>
              )}
            </PlanVerdict>
          ) : (
            <p className="text-sm font-medium">
              {entry === null ? "Add your entry price to get a grade." : "Say whether you bought or sold to get a grade."}
              {reading?.ratio ? ` The boxes on your chart show a target ${reading.ratio.toFixed(1)}× the risk.` : ""}
            </p>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={entry === null || !direction || untouched}
            onClick={confirm}
            className="rounded-xl bg-accent px-5 py-3 font-medium text-bg transition-transform duration-150 ease-out active:scale-[0.97] disabled:opacity-40"
          >
            {used ? "Added to your trade" : "These are right, use them"}
          </button>
          <p className="min-w-0 flex-1 basis-52 text-xs text-muted">
            {used
              ? "They are filled in below. Answer the rest to grade the whole trade and save it."
              : "This grades the plan only. Size, timing and whether you stuck to it come next."}
          </p>
        </div>
      </div>
    </section>
  );
}
