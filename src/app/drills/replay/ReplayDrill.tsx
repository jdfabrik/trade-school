"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CandleChart, { type PriceLine } from "@/components/CandleChart";
import { Stat } from "@/components/ui";
import { DATA_NOTICE } from "@/data/index";
import { SCENARIOS, ruleRecord, FUTURE, type Scenario } from "@/lib/scenarios";
import { replay, rAt, type Plan } from "@/lib/replay";
import {
  ACCOUNT,
  RISK_PCT,
  scoreRound,
  markSpotting,
  type Decision,
  type Mark,
  type RoundResult,
} from "@/lib/replayDrill";
import { recordMarks } from "@/lib/skills";
import { plannedRR, wholeShares } from "@/lib/trade";
import { MIN_RR } from "@/lib/grade";

/* ------------------------------- small helpers ----------------------------- */

const POSITION_KEY = "ts:replay:position:v1";
const MODE_KEY = "ts:replay:mode:v1";
const STEP_MS = 450;
const SLOTS = 60 + FUTURE;

const usd = (n: number) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usd0 = (n: number) =>
  `${Math.round(n) < 0 ? "−" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
const rText = (r: number) => {
  const shown = Math.abs(r).toFixed(2);
  return Number(shown) === 0 ? "0.00R" : `${r > 0 ? "+" : "−"}${shown}R`;
};
/** Green above zero, red below, plain at what the screen shows as zero. */
const signTone = (n: number): "buy" | "sell" | "plain" => (n > 0 ? "buy" : n < 0 ? "sell" : "plain");
/** Two decimals, unless that would show a ratio that misses 2 : 1 as exactly 2.00. */
const ratioText = (rr: number) =>
  rr < MIN_RR - 1e-9 && Number(rr.toFixed(2)) >= MIN_RR ? (Math.floor(rr * 1000) / 1000).toFixed(3) : rr.toFixed(2);
const parse = (raw: string) => {
  const t = raw.trim();
  const v = Number(t);
  return t === "" || !Number.isFinite(v) ? null : v;
};

function readNumber(key: string, fallback: number): number {
  try {
    const v = Number(window.localStorage.getItem(key));
    return Number.isInteger(v) && v >= 0 ? v : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* fine: it just starts from the top next time */
  }
}

type Phase = "read" | "plan" | "replay" | "review";
type Action = "long" | "short";
type Mode = "full" | "quick";

/* ------------------------------- the component ----------------------------- */

export default function ReplayDrill({ scenarios = SCENARIOS }: { scenarios?: Scenario[] }) {
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState<Mode>("full");
  const [phase, setPhase] = useState<Phase>("read");
  const [action, setAction] = useState<Action | null>(null);
  const [stopText, setStopText] = useState("");
  const [targetText, setTargetText] = useState("");
  const [sharesText, setSharesText] = useState("");
  const [showSum, setShowSum] = useState(false);
  const [revealed, setRevealed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [result, setResult] = useState<RoundResult | null>(null);
  const [quickMark, setQuickMark] = useState<Mark | null>(null);
  const [session, setSession] = useState({ right: 0, total: 0, rounds: 0 });
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Each step replaces the buttons that led to it, so focus would fall back to
  // the page. Move it to the new step's heading instead (not on first load).
  // Compare with the last phase rather than counting renders: StrictMode runs
  // effects twice on mount, which would use up a "first time" flag.
  const lastPhase = useRef(phase);
  useEffect(() => {
    if (lastPhase.current === phase) return;
    lastPhase.current = phase;
    const id = requestAnimationFrame(() => headingRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [phase]);

  // Pick up where this browser left off, after mounting (the page is built
  // ahead of time without storage, so reading it during render would mismatch).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of storage after hydration
    setIndex(readNumber(POSITION_KEY, 0) % scenarios.length);
    try {
      if (window.localStorage.getItem(MODE_KEY) === "quick") setMode("quick");
    } catch {
      /* default mode */
    }
  }, [scenarios.length]);

  const s = scenarios[index];
  const stop = parse(stopText);
  const target = parse(targetText);
  const shares = parse(sharesText);

  /* ------------------------------ the plan check ----------------------------- */

  const planProblems = useMemo(() => {
    if (!action) return ["Choose buy or sell first."];
    const out: string[] = [];
    const long = action === "long";
    if (stop === null) out.push("Type a stop price.");
    else if (long ? stop >= s.entry : stop <= s.entry)
      out.push(`For a ${long ? "buy" : "short"}, the stop goes ${long ? "below" : "above"} the entry (${usd(s.entry)}).`);
    if (target === null) out.push("Type a target price.");
    else if (long ? target <= s.entry : target >= s.entry)
      out.push(`For a ${long ? "buy" : "short"}, the target goes ${long ? "above" : "below"} the entry.`);
    if (shares === null) out.push("Type how many shares.");
    else if (!Number.isInteger(shares) || shares <= 0) out.push("Shares has to be a whole number above zero.");
    return out;
  }, [action, stop, target, shares, s.entry]);

  const planReady = planProblems.length === 0;
  const plan = useMemo<Plan | null>(
    () =>
      planReady && action && stop !== null && target !== null
        ? { direction: action, entry: s.entry, stop, target }
        : null,
    [planReady, action, stop, target, s.entry],
  );

  const live = useMemo(() => {
    if (!action || stop === null) return null;
    const perShare = Math.abs(s.entry - stop);
    const rr = target === null ? NaN : plannedRR({ direction: action, entry: s.entry, stop, target });
    const risk = shares !== null && shares > 0 ? shares * perShare : null;
    return { perShare, rr, risk };
  }, [action, stop, target, shares, s.entry]);

  /* --------------------------------- replay --------------------------------- */

  const partial = useMemo(() => {
    if (!plan || revealed === 0) return null;
    return replay(s.future.slice(0, revealed), plan);
  }, [plan, revealed, s.future]);

  const finish = useCallback(
    (decision: Decision) => {
      const r = scoreRound(s, decision);
      setResult(r);
      setPhase("review");
      setPlaying(false);
      recordMarks(r.marks.map((m) => ({ skill: m.skill, correct: m.correct })));
      window.dispatchEvent(new Event("ts:skills"));
      setSession((p) => ({
        right: p.right + r.marks.filter((m) => m.correct).length,
        total: p.total + r.marks.length,
        rounds: p.rounds + 1,
      }));
    },
    [s],
  );

  // A fill or the last candle ends the replay by itself.
  useEffect(() => {
    if (phase !== "replay" || !partial || !plan) return;
    const k = partial.exit.kind;
    if (k === "stop" || k === "target" || revealed >= FUTURE) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the round ends when the replay reaches a fill
      finish({ action: plan.direction, stop: plan.stop, target: plan.target!, shares: shares! });
    }
  }, [partial, phase, plan, revealed, shares, finish]);

  const step = useCallback(() => setRevealed((n) => Math.min(FUTURE, n + 1)), []);

  useEffect(() => {
    if (!playing || phase !== "replay") return;
    const t = window.setInterval(step, STEP_MS);
    return () => window.clearInterval(t);
  }, [playing, phase, step]);

  useEffect(() => {
    if (phase !== "replay") return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
      // Space belongs to whatever control has focus (Close, Play, a link).
      const onControl = !!el?.closest("button, a, summary, select, [role='button']");
      if (e.key === "ArrowRight" || (e.key === " " && !onControl)) {
        e.preventDefault();
        setPlaying(false);
        step();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, step]);

  /* -------------------------------- actions --------------------------------- */

  function decide(choice: Action | "pass") {
    if (mode === "quick") {
      const m = markSpotting(s, choice);
      setQuickMark(m);
      recordMarks([{ skill: "spotting", correct: m.correct }]);
      window.dispatchEvent(new Event("ts:skills"));
      setSession((p) => ({ right: p.right + (m.correct ? 1 : 0), total: p.total + 1, rounds: p.rounds + 1 }));
      setPhase("review");
      return;
    }
    if (choice === "pass") {
      finish({ action: "pass" });
      return;
    }
    setAction(choice);
    setPhase("plan");
  }

  function closeNow() {
    if (!plan || revealed === 0) return;
    finish({
      action: plan.direction,
      stop: plan.stop,
      target: plan.target!,
      shares: shares!,
      exitAt: revealed - 1,
    });
  }

  function next() {
    const n = (index + 1) % scenarios.length;
    setIndex(n);
    write(POSITION_KEY, String(n));
    setPhase("read");
    setAction(null);
    setStopText("");
    setTargetText("");
    setSharesText("");
    setShowSum(false);
    setRevealed(0);
    setPlaying(false);
    setResult(null);
    setQuickMark(null);
    requestAnimationFrame(() => headingRef.current?.focus());
  }

  function switchMode(m: Mode) {
    setMode(m);
    write(MODE_KEY, m);
  }

  /* --------------------------------- chart ---------------------------------- */

  const shownFuture = phase === "review" ? FUTURE : phase === "replay" ? revealed : 0;
  const bars = useMemo(() => [...s.visible, ...s.future.slice(0, shownFuture)], [s, shownFuture]);

  const lines: PriceLine[] = [];
  const traded = phase === "plan" || phase === "replay" || (phase === "review" && result?.outcome);
  if (traded && action) {
    lines.push({ price: s.entry, label: `Entry ${usd(s.entry)}`, tone: "muted" });
    if (phase === "plan") {
      const ref = action === "long" ? s.recentLow : s.recentHigh;
      lines.push({ price: ref, label: `Recent ${action === "long" ? "low" : "high"}`, tone: "muted", dashed: true });
    }
    if (stop !== null) lines.push({ price: stop, label: `Stop ${usd(stop)}`, tone: "sell" });
    if (target !== null) lines.push({ price: target, label: `Target ${usd(target)}`, tone: "buy" });
  } else if (phase === "review" && result?.ruleTrade && s.answer.kind === "pullback") {
    const risk = Math.abs(s.entry - s.answer.stop);
    const t = s.answer.direction === "long" ? s.entry + 2 * risk : s.entry - 2 * risk;
    lines.push(
      { price: s.entry, label: `Entry ${usd(s.entry)}`, tone: "muted" },
      { price: s.answer.stop, label: "Rule's stop", tone: "sell", dashed: true },
      { price: t, label: "Rule's target", tone: "buy", dashed: true },
    );
  }

  const record = useMemo(() => ruleRecord(), []);
  const nowR = partial && plan ? rAt(plan, bars[bars.length - 1].c) : 0;

  /* --------------------------------- render --------------------------------- */

  return (
    <div>
      {/* ------------------------------ top strip ----------------------------- */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="tabular font-mono text-xs uppercase tracking-widest text-muted">
          Chart {index + 1} of {scenarios.length}
          {session.rounds > 0 && ` · this visit: ${session.right} of ${session.total} right`}
        </p>
        <div role="group" aria-label="Drill mode" className="flex gap-1 rounded-xl border border-border p-1 text-xs">
          {(["full", "quick"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              disabled={phase !== "read"}
              onClick={() => switchMode(m)}
              className={`rounded-lg px-3 py-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                mode === m ? "bg-accent-soft text-accent" : "text-muted hover:text-fg"
              }`}
            >
              {m === "full" ? "Full trade" : "Quick-fire"}
            </button>
          ))}
        </div>
      </div>

      <CandleChart
        bars={bars}
        dates={s.dates}
        slots={SLOTS}
        overlay={{ values: s.average.slice(0, bars.length), label: "20-day average" }}
        lines={lines}
        height={360}
        ariaLabel={`Practice chart ${index + 1}: ${bars.length} daily candles with their 20-day average${
          shownFuture ? `, including ${shownFuture} after your decision` : ""
        }. The last close before the decision was ${usd(s.entry)}.`}
      />
      <p className="mt-2 text-xs text-muted">
        <span className="mr-3 inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-0.5 w-4 bg-accent" /> 20-day average
        </span>
        {DATA_NOTICE}
      </p>

      {/* -------------------------------- read -------------------------------- */}
      {phase === "read" && (
        <section className="mt-6" aria-labelledby="q-heading">
          <h2 id="q-heading" ref={headingRef} tabIndex={-1} className="font-display text-xl font-semibold outline-none">
            Is this a pullback in a trend?
          </h2>
          <p className="mt-1 text-sm text-muted">
            You would get in at the last close, {usd(s.entry)}. Only trade it if it matches the setup.
            {mode === "quick" && " Quick-fire: decide, see the answer, next chart."}
          </p>
          <details className="mt-3 rounded-xl border border-border bg-surface-2 px-4 py-3 text-sm">
            <summary className="cursor-pointer font-medium">What counts as a pullback in a trend</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted">
              <li>The 20-day average is clearly rising (or falling, for a short).</li>
              <li>In the last two weeks price was well above it (below, for a short).</li>
              <li>Price has come back to the average.</li>
              <li>The last candle turned back in the trend&rsquo;s direction.</li>
            </ol>
            <p className="mt-2 text-muted">If any one is missing, it is not the setup. About half these charts are not.</p>
          </details>
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            <button type="button" onClick={() => decide("long")} className="rounded-xl border border-buy/50 bg-buy/10 px-4 py-3 font-medium text-buy transition-colors hover:bg-buy/20">
              Buy{" "}
              <span className="block text-xs font-normal opacity-80">pullback in an uptrend</span>
            </button>
            <button type="button" onClick={() => decide("short")} className="rounded-xl border border-sell/50 bg-sell/10 px-4 py-3 font-medium text-sell transition-colors hover:bg-sell/20">
              Sell short{" "}
              <span className="block text-xs font-normal opacity-80">pullback in a downtrend</span>
            </button>
            <button type="button" onClick={() => decide("pass")} className="rounded-xl border border-border px-4 py-3 font-medium transition-colors hover:border-accent hover:text-accent">
              No trade{" "}
              <span className="block text-xs font-normal text-muted">it does not match</span>
            </button>
          </div>
        </section>
      )}

      {/* -------------------------------- plan -------------------------------- */}
      {phase === "plan" && action && (
        <section className="mt-6" aria-labelledby="plan-heading">
          <h2 id="plan-heading" ref={headingRef} tabIndex={-1} className="font-display text-xl font-semibold outline-none">
            Plan the {action === "long" ? "buy" : "short"} before you&rsquo;re in it
          </h2>
          <p className="mt-1 text-sm text-muted">
            Entry {usd(s.entry)}. Recent {action === "long" ? "low" : "high"}{" "}
            {usd(action === "long" ? s.recentLow : s.recentHigh)}. A typical day moves about {usd(s.dailyRange)}.
            Account {usd0(ACCOUNT)}, risking {RISK_PCT}% a trade.
          </p>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {([
              ["Stop price ($)", stopText, setStopText, "Where the idea is proved wrong"],
              ["Target price ($)", targetText, setTargetText, `At least ${MIN_RR}× the risk`],
              ["Shares", sharesText, setSharesText, "So a loss costs 1%"],
            ] as const).map(([label, value, set, hint]) => (
              <label key={label} className="block text-sm">
                <span className="font-medium">{label}</span>
                <span className="block text-xs text-muted">{hint}</span>
                <input
                  type="text"
                  inputMode={label === "Shares" ? "numeric" : "decimal"}
                  autoComplete="off"
                  value={value}
                  onChange={(e) => set(e.target.value)}
                  className="tabular mt-1.5 w-full rounded-xl border border-border bg-surface-2 px-3 py-2 font-mono"
                />
              </label>
            ))}
          </div>

          {live && (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Risk per share" value={usd(live.perShare)} />
              <Stat label="Reward : risk" value={Number.isFinite(live.rr) ? `${ratioText(live.rr)} : 1` : "—"} tone={Number.isFinite(live.rr) ? (live.rr >= MIN_RR ? "buy" : "sell") : "plain"} />
              <Stat label="Money at risk" value={live.risk === null ? "—" : usd0(live.risk)} tone={live.risk !== null && live.risk > (ACCOUNT * RISK_PCT) / 100 + 0.005 ? "sell" : "plain"} />
              <Stat label="Of the account" value={live.risk === null ? "—" : `${((live.risk / ACCOUNT) * 100).toFixed(2)}%`} />
            </div>
          )}

          <div className="mt-3 text-sm">
            <button type="button" onClick={() => setShowSum((v) => !v)} aria-expanded={showSum} className="text-accent underline underline-offset-4">
              How do I work out shares?
            </button>
            {showSum && (
              <p className="mt-2 rounded-xl border border-border bg-surface-2 px-4 py-3 text-muted">
                Money you are willing to lose ÷ risk per share. Here that is {usd0((ACCOUNT * RISK_PCT) / 100)} ÷{" "}
                {live ? usd(live.perShare) : "(your stop distance)"} = ? Round down to a whole share. Then check you can afford it:{" "}
                {usd0(ACCOUNT)} ÷ {usd(s.entry)} = {wholeShares(ACCOUNT / s.entry).toLocaleString("en-US")} shares at most.
              </p>
            )}
          </div>

          {!planReady && (stopText || targetText || sharesText) && (
            <ul className="mt-3 list-disc pl-5 text-sm text-warn">
              {planProblems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}

          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!planReady}
              onClick={() => {
                setPhase("replay");
                setRevealed(0);
              }}
              className="rounded-xl bg-accent px-5 py-2.5 font-medium text-bg disabled:cursor-not-allowed disabled:opacity-40"
            >
              Place the trade and replay
            </button>
            <button type="button" onClick={() => setPhase("read")} className="rounded-xl border border-border px-5 py-2.5 font-medium transition-colors hover:border-accent hover:text-accent">
              Back
            </button>
          </div>
        </section>
      )}

      {/* ------------------------------- replay ------------------------------- */}
      {phase === "replay" && plan && (
        <section className="mt-6" aria-labelledby="replay-heading">
          <h2 id="replay-heading" ref={headingRef} tabIndex={-1} className="font-display text-xl font-semibold outline-none">
            You&rsquo;re in. One candle at a time.
          </h2>
          <p className="mt-1 text-sm text-muted">
            The stop and target will close it for you. Press Next (or the right arrow) to see each day.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3" aria-live="polite">
            <Stat label="Day" value={`${revealed} of ${FUTURE}`} />
            <Stat label="Open result" value={revealed ? rText(nowR) : "—"} tone={revealed ? signTone(Number(nowR.toFixed(2))) : "plain"} />
            <Stat label="In dollars" value={revealed && live?.risk ? usd0(nowR * live.risk) : "—"} tone={revealed ? signTone(Number(nowR.toFixed(2))) : "plain"} />
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" onClick={() => { setPlaying(false); step(); }} className="rounded-xl bg-accent px-5 py-2.5 font-medium text-bg">
              Next day &rarr;
            </button>
            <button type="button" onClick={() => setPlaying((p) => !p)} aria-pressed={playing} className="rounded-xl border border-border px-5 py-2.5 font-medium transition-colors hover:border-accent hover:text-accent">
              {playing ? "Pause" : "Play"}
            </button>
            <button type="button" onClick={closeNow} disabled={revealed === 0} className="rounded-xl border border-sell/50 px-5 py-2.5 font-medium text-sell transition-colors hover:bg-sell/10 disabled:cursor-not-allowed disabled:opacity-40">
              Close the trade now
            </button>
          </div>
        </section>
      )}

      {/* ------------------------------- review ------------------------------- */}
      {phase === "review" && (quickMark || result) && (
        <section className="mt-6" aria-labelledby="review-heading">
          <h2 id="review-heading" ref={headingRef} tabIndex={-1} className="font-display text-xl font-semibold outline-none">
            {(quickMark ?? result!.marks[0]).headline}
          </h2>

          {result?.outcome && (
            <p className="mt-2 text-lg">
              Result:{" "}
              <span className={`tabular font-semibold ${result.outcome.taken.r >= 0 ? "text-buy" : "text-sell"}`}>
                {rText(result.outcome.taken.r)} ({usd0(result.outcome.taken.r * result.outcome.riskDollars)})
              </span>
              <span className="text-sm text-muted">
                {" "}
                · {result.outcome.taken.exit.kind === "stop" ? "stopped out" : result.outcome.taken.exit.kind === "target" ? "target hit" : result.outcome.taken.exit.kind === "manual" ? "closed by hand" : "closed at the last day shown"}
                {result.outcome.taken.exit.gapped &&
                  (result.outcome.taken.exit.kind === "target"
                    ? ", and the price jumped past your target overnight, so the fill was better than planned"
                    : ", and the price jumped past your stop overnight, so the fill was worse than planned")}
                {result.outcome.taken.exit.ambiguous && " (that day touched both levels; we count the stop, because a daily candle can’t say which came first)"}
              </span>
            </p>
          )}
          {result?.outcome && (
            <p className="mt-1 text-sm text-muted">The result is shown, not marked. Only your decisions are marked below.</p>
          )}

          <ul className="mt-4 space-y-3">
            {(quickMark ? [quickMark] : result!.marks).map((m, i) => (
              <li key={m.skill + i} className={`rounded-xl border px-4 py-3 ${m.correct ? "border-buy/40 bg-buy/5" : "border-sell/40 bg-sell/5"}`}>
                <p className="font-medium">
                  <span aria-hidden className={m.correct ? "text-buy" : "text-sell"}>{m.correct ? "✓ " : "✗ "}</span>
                  <span className="sr-only">{m.correct ? "Right: " : "Wrong: "}</span>
                  {m.headline}
                </p>
                <p className="mt-1 text-sm text-muted">{m.detail}</p>
              </li>
            ))}
          </ul>

          {result?.ruleTrade && (
            <p className="mt-4 text-sm text-muted">
              The rule&rsquo;s own trade ({s.answer.kind === "pullback" && s.answer.direction === "short" ? "stop above the bounce" : "stop under the dip"}, target at twice the risk) finished at{" "}
              <strong className={result.ruleTrade.r >= 0 ? "text-buy" : "text-sell"}>{rText(result.ruleTrade.r)}</strong>. Dashed lines on the chart.
            </p>
          )}

          <div className="mt-4 rounded-xl border border-border bg-surface-2 px-4 py-3 text-sm text-muted">
            <p>
              This was the &ldquo;{s.regimeLabel}&rdquo; practice market. Traded its own way through all of this practice data, one trade at a time, the pullback rule took{" "}
              {record.trades} trades: {record.wins} won and it averaged {rText(record.averageR)} a trade.
            </p>
            <p className="mt-1">
              That is a small sample from made-up prices. It shows what a written rule with a fixed plan looks like over many trades — not that this one works on a real market.
            </p>
          </div>

          <button type="button" onClick={next} className="mt-5 rounded-xl bg-accent px-5 py-2.5 font-medium text-bg">
            Next chart &rarr;
          </button>
        </section>
      )}
    </div>
  );
}
