"use client";

import { useEffect, useMemo, useRef } from "react";
import CandleChart from "@/components/CandleChart";
import { DATA_NOTICE } from "@/data/index";
import { workedExample } from "@/lib/workedExample";
import { WORDS } from "@/lib/scenarios";

const usd = (n: number) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usd0 = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const count = (n: number) => n.toLocaleString("en-US");
const one = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

/**
 * One real setup, walked through before a first round: why it is a trend,
 * where the pullback is, where the stop and target go, and the share sum.
 * Every number is computed from the chart by {@link workedExample}.
 */
export default function WorkedExample({
  onDone,
  autoFocus = false,
}: {
  onDone: () => void;
  /** Move focus to the heading on mount, when opened from the drill. */
  autoFocus?: boolean;
}) {
  const ex = useMemo(() => workedExample(), []);
  const s = ex.scenario;
  const words = WORDS.intraday;
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!autoFocus) return;
    const id = requestAnimationFrame(() => headingRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [autoFocus]);

  return (
    <section aria-labelledby="example-heading">
      <p className="font-mono text-xs uppercase tracking-widest text-accent">Before your first round</p>
      <h2 id="example-heading" ref={headingRef} tabIndex={-1} className="mt-1 font-display text-xl font-semibold outline-none">
        A worked example: one day trade, step by step
      </h2>
      <p className="mt-1 text-sm text-muted">
        A practice session up to the {ex.time} candle. This is the setup the drill asks you to spot — a pullback in a
        trend — and the plan it asks you to make. Open each step to see how it was worked out.
      </p>

      <div className="mt-4">
        <CandleChart
          bars={s.visible}
          dates={s.dates}
          slots={s.visible.length + s.future.length}
          overlay={{ values: s.average.slice(0, s.visible.length), label: words.average }}
          lines={[
            { price: ex.target, label: `Target ${usd(ex.target)}`, tone: "buy" },
            { price: ex.entry, label: `Entry ${usd(ex.entry)}`, tone: "muted" },
            { price: ex.stop, label: `Stop ${usd(ex.stop)}`, tone: "sell" },
          ]}
          height={360}
          ariaLabel={`Worked example chart: ${s.visible.length} ${words.candles} from ${s.dates[0]} to ${ex.time} with their ${words.average}, and the plan's entry, stop and target drawn on it. The recent low, ${usd(ex.recentLow)}, is just above the stop.`}
        />
        <p className="mt-2 text-xs text-muted">
          <span className="mr-3 inline-flex items-center gap-1.5">
            <span aria-hidden className="inline-block h-0.5 w-4 bg-accent" /> {words.average}
          </span>
          {DATA_NOTICE}
        </p>
      </div>

      <ol className="mt-5 space-y-2">
        <li><details name="worked-example" className="card p-4" open>
          <summary className="flex cursor-pointer items-baseline justify-between gap-3">
            <h3 className="font-display font-semibold">1. Is there a trend?</h3>
            <span className="tabular shrink-0 font-mono text-sm text-accent">Yes, up</span>
          </summary>
          <p className="mt-1 text-sm text-muted">
            The {words.average} rose from {usd(ex.averageEarlier)} at {ex.earlierTime} to {usd(ex.averageNow)} at {ex.time}: up{" "}
            {usd(ex.rise)} in 50 minutes, about {one(ex.riseInRanges)} times a typical 5-minute candle&rsquo;s range ({usd(ex.typicalRange)}).
            Rising by at least one typical candle&rsquo;s range in ten candles is what &ldquo;clearly rising&rdquo; means here. So yes: an uptrend.
          </p>
        </details></li>
        <li><details name="worked-example" className="card p-4">
          <summary className="flex cursor-pointer items-baseline justify-between gap-3">
            <h3 className="font-display font-semibold">2. Where is the pullback?</h3>
            <span className="tabular shrink-0 font-mono text-sm text-accent">{`${ex.peakTime} to ${ex.time}`}</span>
          </summary>
          <p className="mt-1 text-sm text-muted">
            At {ex.peakTime} price closed at {usd(ex.peakClose)}, well above the average ({usd(ex.peakAverage)}). Since then it has come back
            down to {usd(ex.entry)}, next to the average at {usd(ex.averageNow)}. And the {ex.time} candle turned back up: it opened at{" "}
            {usd(ex.open)} and closed higher, at {usd(ex.entry)}. Trend, stretch, back to the average, a turn: all four conditions. You would buy
            at that close, {usd(ex.entry)}.
          </p>
        </details></li>
        <li><details name="worked-example" className="card p-4">
          <summary className="flex cursor-pointer items-baseline justify-between gap-3">
            <h3 className="font-display font-semibold">3. Where does the stop go?</h3>
            <span className="tabular shrink-0 font-mono text-sm text-accent">{usd(ex.stop)}</span>
          </summary>
          <p className="mt-1 text-sm text-muted">
            The lowest low of the last six candles ({ex.recentFrom} to {ex.time}) is {usd(ex.recentLow)}. If price goes below the low of the dip,
            the idea was wrong. So the stop goes just beyond it, {usd(ex.buffer)} under, at {usd(ex.stop)} — not on the low itself, where an
            ordinary wiggle can take you out.
          </p>
        </details></li>
        <li><details name="worked-example" className="card p-4">
          <summary className="flex cursor-pointer items-baseline justify-between gap-3">
            <h3 className="font-display font-semibold">4. Where does the target go?</h3>
            <span className="tabular shrink-0 font-mono text-sm text-accent">{usd(ex.target)}</span>
          </summary>
          <p className="mt-1 text-sm text-muted">
            Risk per share is entry minus stop: {usd(ex.entry)} &minus; {usd(ex.stop)} = {usd(ex.risk)}. The target is twice that above the entry:{" "}
            {usd(ex.entry)} + 2 &times; {usd(ex.risk)} = {usd(ex.target)}. At 2 : 1 you only need to win one trade in three to break even.
          </p>
        </details></li>
        <li><details name="worked-example" className="card p-4">
          <summary className="flex cursor-pointer items-baseline justify-between gap-3">
            <h3 className="font-display font-semibold">5. How many shares?</h3>
            <span className="tabular shrink-0 font-mono text-sm text-accent">{count(ex.shares)}</span>
          </summary>
          <p className="mt-1 text-sm text-muted">
            The practice account is $25,000 and a loss may cost 1% of it: {usd0(ex.budget)}. {usd0(ex.budget)} &divide; {usd(ex.risk)} a share ={" "}
            {count(ex.byRisk)} shares, rounded down. Check the account can pay for them: $25,000 &divide; {usd(ex.entry)} = {count(ex.byCash)}{" "}
            shares at most.{" "}
            {ex.limitedByCash
              ? `So the cash, not the risk, sets the size: ${count(ex.shares)} shares.`
              : `So ${count(ex.shares)} shares. If the stop is hit, you lose about ${usd0(ex.shares * ex.risk)}.`}
          </p>
        </details></li>
        <li><details name="worked-example" className="card p-4">
          <summary className="flex cursor-pointer items-baseline justify-between gap-3">
            <h3 className="font-display font-semibold">6. Then leave it alone</h3>
            <span className="tabular shrink-0 font-mono text-sm text-accent">To the bell</span>
          </summary>
          <p className="mt-1 text-sm text-muted">
            The stop or the target ends the trade. If neither is reached, it is closed at the 16:00 bell, because day traders don&rsquo;t hold
            overnight. Whether this one won or lost is not the lesson; the plan is.
          </p>
        </details></li>
      </ol>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" onClick={onDone} className="rounded-xl bg-accent px-5 py-2.5 font-medium text-bg">
          Your turn &rarr;
        </button>
        <p className="text-sm text-muted">The drill&rsquo;s charts are different sessions; about half have no setup at all.</p>
      </div>
    </section>
  );
}
