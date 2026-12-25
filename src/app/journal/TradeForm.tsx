"use client";

import Link from "next/link";
import { useId, useMemo, useRef, useState, useSyncExternalStore } from "react";

import ScreenshotInput from "@/components/ScreenshotInput";
import GradeReport, { money } from "@/components/GradeReport";
import { Callout } from "@/components/ui";
import { gradeTrade } from "@/lib/grade";
import { addTrade, blankTrade, newTradeId } from "@/lib/journal";
import { journalStore, rulesStore } from "@/lib/clientStore";
import { loadAccountSize, saveAccountSize } from "@/lib/rules";
import {
  affordableSize,
  hasCosts,
  numberProblems,
  profitLoss,
  riskPercent,
  riskPerUnit,
  plannedRR,
  wholeShares,
} from "@/lib/trade";
import { SETUP_NAMES } from "@/content/setups";
import PictureGrade, { type PicturePlan } from "@/components/PictureGrade";
import type { Trade } from "@/lib/trade";

/* ------------------------------ small pieces ------------------------------ */

/**
 * One question: a big label, a plain explanation, and the control. `labelId`
 * names the heading so the control can be labelled by it; `error`, when set,
 * is shown under the question with `errorId`, for the control to point at.
 */
function Ask({
  label,
  labelId,
  why,
  children,
  hint,
  error,
  errorId,
  layout = "stack",
}: {
  label: string;
  labelId?: string;
  why: string;
  children: React.ReactNode;
  hint?: React.ReactNode;
  error?: string | null;
  errorId?: string;
  /** `half` sits two to a row, for the numbers; `row` keeps the answer beside the question. */
  layout?: "stack" | "half" | "row";
}) {
  const problem = error && (
    <p id={errorId} className="mt-2 text-sm font-medium text-warn">
      {error}
    </p>
  );
  if (layout === "half") {
    return (
      <div className="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-2">
        <h3 id={labelId} className="self-end font-display text-sm font-semibold sm:text-base">
          {label}
        </h3>
        <div>{children}</div>
        <div className="text-xs text-muted sm:text-sm">
          <p>{why}</p>
          {hint && <div className="mt-1.5">{hint}</div>}
          {problem}
        </div>
      </div>
    );
  }
  return (
    <div className="border-t border-border py-4 first:border-t-0 first:pt-0">
      <div
        className={
          layout === "row"
            ? "grid grid-cols-[1fr_8.5rem] items-center gap-4 sm:grid-cols-[1fr_14rem] sm:gap-6"
            : "grid gap-3 sm:grid-cols-[1fr_auto] sm:items-start sm:gap-6"
        }
      >
        <div className="min-w-0">
          <h3 id={labelId} className="font-display text-base font-semibold">
            {label}
          </h3>
          <p className="mt-1 text-sm text-muted">{why}</p>
        </div>
        <div className={layout === "row" ? "" : "sm:w-56 sm:shrink-0"}>{children}</div>
      </div>
      {hint && <div className="mt-2 text-sm">{hint}</div>}
      {problem}
    </div>
  );
}

const priceInput =
  "tabular w-full rounded-xl border border-border bg-surface px-4 py-3 text-lg font-mono";

function Price({
  value,
  onChange,
  placeholder = "0.00",
  disabled,
  labelledBy,
  id,
  describedBy,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
  labelledBy?: string;
  id?: string;
  /** Set when the field has an error to point at; also marks it invalid. */
  describedBy?: string;
}) {
  return (
    <input
      id={id}
      type="number"
      inputMode="decimal"
      step="0.01"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-invalid={describedBy ? true : undefined}
      value={value}
      disabled={disabled}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className={`${priceInput} ${disabled ? "opacity-40" : ""}`}
    />
  );
}

/**
 * A two-option answer. Big enough to tap without thinking.
 *
 * It may start with nothing chosen ("" as the value): a question the grade
 * depends on must be answered, not assumed. Keyboard behaviour is the radio
 * group pattern: Tab reaches the chosen option, or the first when none is
 * chosen yet; the arrow keys move and select, wrapping; Home and End jump.
 * (The shared OptionGroup always shows its first option as chosen, so it
 * cannot ask a question that has no answer yet.)
 */
function Choice({
  value,
  onChange,
  options,
  labelledBy,
  describedBy,
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { id: string; label: string }[];
  labelledBy?: string;
  describedBy?: string;
  id?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const chosen = options.findIndex((o) => o.id === value);
  const tabStop = chosen === -1 ? 0 : chosen;

  function select(index: number) {
    const n = options.length;
    const i = ((index % n) + n) % n;
    onChange(options[i].id);
    refs.current[i]?.focus();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const to =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? index + 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? index - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? options.length - 1
              : null;
    if (to === null) return;
    e.preventDefault();
    select(to);
  }

  return (
    <div
      id={id}
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-invalid={describedBy ? true : undefined}
      className="flex gap-2"
    >
      {options.map((o, i) => {
        const active = value === o.id;
        return (
          <button
            key={o.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={i === tabStop ? 0 : -1}
            onClick={() => onChange(o.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={`flex-1 rounded-xl border px-3 py-3 text-sm font-medium transition-colors ${
              active
                ? "border-accent bg-accent-soft text-accent"
                : "border-border hover:border-accent"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* --------------------------------- form ---------------------------------- */

const YES_NO = [
  { id: "yes", label: "Yes" },
  { id: "no", label: "No" },
];

/** The setup answer for "I did not have a named setup". Saved as blank. */
const NO_SETUP = "none";

/**
 * The setup answer for a pattern not on the list. The trader then names it,
 * and the name is what is saved and graded: choosing the option alone once
 * earned full setup credit with nothing named at all.
 */
const OTHER_SETUP = "Something else";

const UNANSWERED = "Answer this one before the trade can be graded.";

/** A typed number, or null when the field is blank or not a number. */
function num(text: string): number | null {
  const n = Number(text);
  return text.trim() === "" || !Number.isFinite(n) ? null : n;
}

/**
 * Each "Grade another trade" mounts a brand-new form, so every field — and
 * whatever the screenshot reader was holding — starts exactly as it did the
 * first time. The account size is the one thing that carries over, because it
 * is read from what was remembered, the same way it is on first load.
 */
export default function TradeForm() {
  const [round, setRound] = useState(0);
  return <OneTrade key={round} onAnother={() => setRound((n) => n + 1)} />;
}

function OneTrade({ onAnother }: { onAnother: () => void }) {
  const rules = useSyncExternalStore(
    rulesStore.subscribe,
    rulesStore.snapshot,
    rulesStore.serverSnapshot,
  );

  const [shot, setShot] = useState<string | null>(null);
  const [shotBlob, setShotBlob] = useState<Blob | null>(null);
  /** Counts pictures chosen, so each new one gets a fresh reading. */
  const [pictureCount, setPictureCount] = useState(0);
  const [direction, setDirection] = useState<"long" | "short">("long");
  const [entry, setEntry] = useState("");
  const [stop, setStop] = useState("");
  const [noStop, setNoStop] = useState(false);
  const [target, setTarget] = useState("");
  const [noTarget, setNoTarget] = useState(false);
  const [exit, setExit] = useState("");
  const [stillIn, setStillIn] = useState(false);
  const [size, setSize] = useState("");

  const [fees, setFees] = useState("");

  // No answer is chosen for the trader. Starting on the flattering one graded
  // anyone who skipped these as though they had followed the plan.
  const [plannedStop, setPlannedStop] = useState("");
  const [movedStop, setMovedStop] = useState("");
  const [wroteReason, setWroteReason] = useState("");
  const [setup, setSetup] = useState("");
  const [otherSetup, setOtherSetup] = useState("");
  const [tried, setTried] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [account, setAccount] = useState<number | null>(null);
  const [editingAccount, setEditingAccount] = useState(false);
  const [accountText, setAccountText] = useState("");

  const [showMore, setShowMore] = useState(false);
  const [symbol, setSymbol] = useState("");
  const [note, setNote] = useState("");
  // The day so far is asked like the other honest questions, never assumed:
  // defaulting to "trade 1, no earlier loss" once awarded "taken calmly" to
  // every trader who left the section closed.
  const [tradesToday, setTradesToday] = useState("");
  const [lostEarlier, setLostEarlier] = useState("");
  const [minutesSince, setMinutesSince] = useState("");

  const [saved, setSaved] = useState<Trade | null>(null);

  const uid = useId();
  // In page order: the first problem found is the one focused.
  const ids = {
    entry: `${uid}-entry`,
    stop: `${uid}-stop`,
    size: `${uid}-size`,
    target: `${uid}-target`,
    exit: `${uid}-exit`,
    fees: `${uid}-fees`,
    planned: `${uid}-planned`,
    moved: `${uid}-moved`,
    wrote: `${uid}-wrote`,
    note: `${uid}-note`,
    setup: `${uid}-setup`,
    otherSetup: `${uid}-other-setup`,
    count: `${uid}-count`,
    lost: `${uid}-lost`,
    minutes: `${uid}-minutes`,
  };
  const label = (k: keyof typeof ids) => `${ids[k]}-label`;
  const errorId = (k: keyof typeof ids) => `${ids[k]}-error`;

  // Read the remembered account lazily; loadAccountSize is safe on the server
  // (it catches the missing window) and this render is the first that has one.
  const accountSize = account ?? loadAccountSize();

  const draft: Trade = useMemo(() => {
    const entryNum = num(entry) ?? 0;
    const exitNum = stillIn ? null : num(exit);
    const feesNum = num(fees);

    return {
      ...blankTrade(),
      id: saved?.id ?? newTradeId(),
      symbol: symbol.trim() || "—",
      direction,
      accountSize,
      entry: entryNum,
      stop: noStop ? null : num(stop),
      target: noTarget ? null : num(target),
      size: num(size) ?? 0,
      exit: exitNum,
      exitReason: stillIn ? "open" : exitNum === null ? "open" : "manual",
      // "did you plan the stop before entering" is the honest version of the
      // stop check: a stop added afterwards is not the same thing
      // "No named setup" is an honest answer, saved blank so it grades as a miss
      setup:
        setup === NO_SETUP ? "" : setup === OTHER_SETUP ? otherSetup.trim() : setup.trim(),
      // Only the trader's own words. The site used to fill in a sentence of its
      // own here, which the grader then failed as too short.
      planNote: wroteReason === "yes" ? note.trim() : "",
      stopMovedAgainst: movedStop === "yes",
      stopPlannedBeforeEntry: plannedStop === "yes",
      // Never graded or saved until answered and valid; see `blockers`.
      tradesToday: num(tradesToday) ?? 0,
      minutesSincePriorLoss: lostEarlier === "yes" ? num(minutesSince) : null,
      screenshotId: shot ?? undefined,
      // round-trip costs; blank means not recorded. A negative figure blocks
      // the save (see `problems`) rather than being dropped without a word.
      ...(feesNum !== null ? { fees: feesNum } : {}),
    };
  }, [
    accountSize, direction, entry, stop, noStop, target, noTarget, exit, stillIn,
    size, setup, otherSetup, note, wroteReason, movedStop, plannedStop, tradesToday,
    lostEarlier, minutesSince, shot, symbol, saved, fees,
  ]);

  // gradeTrade handles the stop-timing answer itself, because it is part of the
  // trade. Patching the returned Grade here previously desynced the headline
  // from the letter, and the answer was lost the moment the trade was saved.
  const graded = useMemo(() => gradeTrade(draft, rules), [draft, rules]);

  const perUnit = riskPerUnit(draft);
  const riskPct = riskPercent(draft);
  const rr = plannedRR(draft);
  // Capped by what the account can actually buy. The risk rule alone once
  // recommended 24,999 shares — $2.5m of stock — on a $25,000 account, because
  // a very tight stop makes the formula ask for a very large position.
  const sizing =
    !noStop && Number.isFinite(perUnit) && draft.entry > 0
      ? affordableSize(accountSize, rules.maxRiskPct, draft.entry, draft.stop as number, {
          explain: true,
        })
      : null;
  const suggested = sizing ? sizing.size : NaN;

  const ready = draft.entry > 0 && draft.size > 0;

  // Numbers that cannot be real — a stop at −1, a size of 0, fees of −2, trade
  // −3 of the day. Shown at the field as soon as they are typed, and nothing is
  // graded or saved until they are fixed.
  const problems = numberProblems({
    entry: num(entry),
    stop: noStop ? null : num(stop),
    size: num(size),
    target: noTarget ? null : num(target),
    exit: stillIn ? null : num(exit),
    fees: num(fees),
    tradesToday: num(tradesToday),
    minutesSincePriorLoss: lostEarlier === "yes" ? num(minutesSince) : null,
  });
  const problemFor: Partial<Record<keyof typeof ids, string | undefined>> = {
    entry: problems.entry,
    stop: problems.stop,
    size: problems.size,
    target: problems.target,
    exit: problems.exit,
    fees: problems.fees,
    count: problems.tradesToday,
    minutes: problems.minutesSincePriorLoss,
  };
  const valid = Object.keys(problems).length === 0;

  // What still has to be answered before the trade can be graded, in page order.
  const missing: { key: keyof typeof ids; message: string }[] = [
    ...(plannedStop === "" ? [{ key: "planned" as const, message: UNANSWERED }] : []),
    ...(movedStop === "" ? [{ key: "moved" as const, message: UNANSWERED }] : []),
    ...(wroteReason === "" ? [{ key: "wrote" as const, message: UNANSWERED }] : []),
    ...(wroteReason === "yes" && note.trim() === ""
      ? [
          {
            key: "note" as const,
            message:
              "You said yes, so copy what you wrote here before the trade can be graded.",
          },
        ]
      : []),
    ...(setup === "" ? [{ key: "setup" as const, message: UNANSWERED }] : []),
    ...(setup === OTHER_SETUP && otherSetup.trim().length < 3
      ? [
          {
            key: "otherSetup" as const,
            message:
              "Name the setup in a few words (3 letters or more), or choose “No named setup”.",
          },
        ]
      : []),
    ...(tradesToday.trim() === "" ? [{ key: "count" as const, message: UNANSWERED }] : []),
    ...(lostEarlier === "" ? [{ key: "lost" as const, message: UNANSWERED }] : []),
    ...(lostEarlier === "yes" && minutesSince.trim() === ""
      ? [
          {
            key: "minutes" as const,
            message: "You said yes, so say roughly how many minutes after the loss this was.",
          },
        ]
      : []),
  ];
  const answered = missing.length === 0;
  const errorFor = (k: keyof typeof ids) =>
    problemFor[k] ?? (tried ? (missing.find((m) => m.key === k)?.message ?? null) : null);
  const describedBy = (k: keyof typeof ids) => (errorFor(k) ? errorId(k) : undefined);

  // Everything stopping a save, in page order, so the first can be focused.
  const order = Object.keys(ids) as (keyof typeof ids)[];
  const blockers = order.filter(
    (k) => problemFor[k] !== undefined || missing.some((m) => m.key === k),
  );

  function focusQuestion(k: keyof typeof ids) {
    const el = document.getElementById(ids[k]);
    // a radio group takes focus on its tab stop, like Tab would land
    const target =
      el?.getAttribute("role") === "radiogroup"
        ? el.querySelector<HTMLElement>('[tabindex="0"]')
        : el;
    target?.focus();
  }

  function save() {
    if (!ready) return;
    setSaveError(null);
    if (blockers.length > 0) {
      setTried(true);
      focusQuestion(blockers[0]);
      return;
    }
    saveAccountSize(accountSize);
    try {
      journalStore.refresh(addTrade(draft));
    } catch (e) {
      // Nothing was stored. Say so, and keep every value on screen so the
      // trader loses nothing and can try again.
      setSaveError(e instanceof Error ? e.message : "Could not save this trade.");
      return;
    }
    setSaved(draft);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function choosePicture(file: Blob | null) {
    setShotBlob(file);
    setPictureCount((n) => n + 1);
  }

  /** The trader has checked these against the lines on their own chart. */
  function fillFromPicture(plan: PicturePlan) {
    setDirection(plan.direction);
    setEntry(plan.entry);
    setStop(plan.stop ?? "");
    setNoStop(plan.stop === null);
    setTarget(plan.target ?? "");
    setNoTarget(plan.target === null);
    if (plan.size) setSize(plan.size);
    if (plan.symbol) setSymbol(plan.symbol);
  }

  function again() {
    onAnother();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /** Says whether the money result is before or after costs. */
  const costsNote =
    draft.exit === null ? null : hasCosts(draft) ? (
      <p className="mt-3 text-sm text-muted">
        {`Money result is after ${money(draft.fees as number)} in fees and commissions. Before costs it was ${money(profitLoss(draft))}.`}
      </p>
    ) : (
      <p className="mt-3 text-sm text-muted">
        Money result is before fees and commissions. Add them in part 2 to see
        what you actually kept.
      </p>
    );

  /* ------------------------------ saved view ------------------------------ */

  if (saved) {
    return (
      <div className="space-y-6">
        <Callout tone="note">
          Saved to your journal, in this browser.
        </Callout>
        <div>
          <GradeReport grade={graded} title="How you traded" />
          {costsNote}
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={again}
            className="rounded-xl bg-accent px-5 py-3 font-medium text-bg"
          >
            Grade another trade
          </button>
          <Link
            href="/journal/history/"
            className="rounded-xl border border-border px-5 py-3 font-medium transition-colors hover:border-accent hover:text-accent"
          >
            See all your trades
          </Link>
        </div>
      </div>
    );
  }

  /* ------------------------------- the form ------------------------------- */

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_22rem] lg:items-start">
      <div>
        {/* 1. the picture */}
        <section className="card p-5">
          <h2 className="font-display text-lg font-semibold">
            1. Drop in your chart
          </h2>
          <p className="mt-1 text-sm text-muted">
            A screenshot from any charting platform. The site reads the prices,
            draws your trade back onto the chart, and grades the plan.
          </p>
          <div className="mt-4">
            <ScreenshotInput value={shot} onChange={setShot} onFile={choosePicture} />
            {shotBlob && (
              <PictureGrade
                key={pictureCount}
                blob={shotBlob}
                rules={rules}
                accountSize={accountSize}
                onUse={fillFromPicture}
              />
            )}
          </div>
        </section>

        {/* 2. the numbers */}
        <section className="card mt-5 p-5">
          <h2 className="font-display text-lg font-semibold">2. The numbers</h2>
          <p className="mt-1 text-sm text-muted">
            Anything your picture gave is already filled in. Add the rest from
            your broker.
          </p>

          <div className="mt-4">
            <Ask
              layout="row"
              label="Did you buy or sell?"
              labelId={`${uid}-direction`}
              why="Buying first is a long. Selling first is a short."
            >
              <Choice
                labelledBy={`${uid}-direction`}
                value={direction}
                onChange={(v) => setDirection(v as "long" | "short")}
                options={[
                  { id: "long", label: "Bought" },
                  { id: "short", label: "Sold" },
                ]}
              />
            </Ask>

            <div className="grid grid-cols-2 gap-x-4 gap-y-6 border-t border-border pt-4 sm:gap-x-6">
            <Ask
              layout="half"
              label="Where did you get in?"
              labelId={label("entry")}
              why="The price you actually got."
              error={errorFor("entry")}
              errorId={errorId("entry")}
            >
              <Price
                id={ids.entry}
                labelledBy={label("entry")}
                describedBy={describedBy("entry")}
                value={entry}
                onChange={setEntry}
              />
            </Ask>

            <Ask
              layout="half"
              label="Where was your stop?"
              labelId={label("stop")}
              error={errorFor("stop")}
              errorId={errorId("stop")}
              why="Where you would admit the idea was wrong."
              hint={
                noStop ? (
                  <span className="text-warn">
                    Without a stop this trade had no defined risk — the loss was
                    whatever the market decided. You can still log it.
                  </span>
                ) : (
                  Number.isFinite(perUnit) ? (
                    <span className="block text-muted">
                      That is {money(perUnit)} a share at risk.
                    </span>
                  ) : null
                )
              }
            >
              <Price
                id={ids.stop}
                labelledBy={label("stop")}
                describedBy={describedBy("stop")}
                value={stop}
                onChange={setStop}
                disabled={noStop}
              />
              <button
                type="button"
                onClick={() => setNoStop((v) => !v)}
                className={`mt-2 w-full rounded-lg border px-3 py-2 text-xs transition-colors ${
                  noStop ? "border-warn text-warn" : "border-border text-muted hover:text-fg"
                }`}
              >
                {noStop ? "I did have a stop" : "I did not have a stop"}
              </button>
            </Ask>

            <Ask
              layout="half"
              label="How many shares?"
              labelId={label("size")}
              error={errorFor("size")}
              errorId={errorId("size")}
              why="The size of your position."
              hint={
                Number.isFinite(suggested) ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-muted">
                      {sizing?.limitedByCash ? (
                        <>
                          Your {rules.maxRiskPct}% limit would allow{" "}
                          <strong className="tabular text-fg">
                            {wholeShares(sizing.byRisk).toLocaleString()}
                          </strong>
                          , but {money(accountSize)} only buys{" "}
                          <strong className="tabular text-fg">
                            {suggested.toLocaleString()}
                          </strong>
                          . The stop is too tight for the risk rule to set the size.
                        </>
                      ) : (
                        <>
                          Your {rules.maxRiskPct}% limit allows{" "}
                          <strong className="tabular text-fg">
                            {suggested.toLocaleString()}
                          </strong>
                          .
                        </>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSize(String(suggested))}
                      className="rounded-lg border border-border px-2 py-1 text-xs transition-colors hover:border-accent hover:text-accent"
                    >
                      Use that
                    </button>
                  </span>
                ) : null
              }
            >
              <Price
                id={ids.size}
                labelledBy={label("size")}
                describedBy={describedBy("size")}
                value={size}
                onChange={setSize}
                placeholder="0"
              />
            </Ask>

            <Ask
              layout="half"
              label="Where were you aiming to get out?"
              labelId={label("target")}
              error={errorFor("target")}
              errorId={errorId("target")}
              why="Your target, set beforehand."
              hint={
                noTarget ? (
                  <span className="text-warn">
                    With no target you had no way to know if the reward justified
                    the risk before you took it.
                  </span>
                ) : (
                  Number.isFinite(rr) ? (
                    <span
                      className={`block ${rr >= rules.minRR ? "text-buy" : "text-warn"}`}
                    >
                      That is {rr.toFixed(2)} to 1 against your stop
                      {rr < rules.minRR
                        ? `, below the ${rules.minRR} to 1 you set.`
                        : "."}
                    </span>
                  ) : null
                )
              }
            >
              <Price
                id={ids.target}
                labelledBy={label("target")}
                describedBy={describedBy("target")}
                value={target}
                onChange={setTarget}
                disabled={noTarget}
              />
              <button
                type="button"
                onClick={() => setNoTarget((v) => !v)}
                className={`mt-2 w-full rounded-lg border px-3 py-2 text-xs transition-colors ${
                  noTarget ? "border-warn text-warn" : "border-border text-muted hover:text-fg"
                }`}
              >
                {noTarget ? "I did have a target" : "I had no target"}
              </button>
            </Ask>

            <Ask
              layout="half"
              label="Where did you get out?"
              labelId={label("exit")}
              error={errorFor("exit")}
              errorId={errorId("exit")}
              why="Leave blank if you are still holding."
            >
              <Price
                id={ids.exit}
                labelledBy={label("exit")}
                describedBy={describedBy("exit")}
                value={exit}
                onChange={setExit}
                disabled={stillIn}
              />
              <button
                type="button"
                onClick={() => setStillIn((v) => !v)}
                className={`mt-2 w-full rounded-lg border px-3 py-2 text-xs transition-colors ${
                  stillIn ? "border-accent text-accent" : "border-border text-muted hover:text-fg"
                }`}
              >
                {stillIn ? "I have closed it" : "I am still in it"}
              </button>
            </Ask>

            <Ask
              layout="half"
              label="Fees and commissions ($)"
              labelId={label("fees")}
              why="Optional, both sides added together. Never changes your grade."
              error={errorFor("fees")}
              errorId={errorId("fees")}
            >
              <Price
                id={ids.fees}
                value={fees}
                onChange={setFees}
                labelledBy={label("fees")}
                describedBy={describedBy("fees")}
                placeholder="optional"
              />
            </Ask>
            </div>
          </div>

          {/* account, remembered */}
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4 text-sm">
            {editingAccount ? (
              <>
                <label htmlFor="acct" className="text-muted">
                  Account size
                </label>
                <input
                  id="acct"
                  type="number"
                  value={accountText}
                  onChange={(e) => setAccountText(e.target.value)}
                  className="tabular w-32 rounded-lg border border-border bg-surface px-3 py-1.5 font-mono"
                />
                <button
                  type="button"
                  onClick={() => {
                    const n = Number(accountText);
                    if (Number.isFinite(n) && n > 0) {
                      setAccount(n);
                      saveAccountSize(n);
                    }
                    setEditingAccount(false);
                  }}
                  className="rounded-lg border border-accent px-3 py-1.5 text-xs text-accent"
                >
                  Save
                </button>
              </>
            ) : (
              <>
                <span className="text-muted">
                  Account size: <strong className="tabular text-fg">{money(accountSize)}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAccountText(String(accountSize));
                    setEditingAccount(true);
                  }}
                  className="rounded-lg border border-border px-2 py-1 text-xs text-muted transition-colors hover:text-fg"
                >
                  Change
                </button>
                <span className="text-xs text-muted">Remembered for next time.</span>
              </>
            )}
          </div>
        </section>

        {/* 3. the honest bit */}
        <section className="card mt-5 p-5">
          <h2 className="font-display text-lg font-semibold">3. The honest questions</h2>
          <p className="mt-1 text-sm text-muted">
            Six quick ones, and nobody else sees them. Nothing is filled in for you, because these habits decide more than the chart does.
          </p>

          <div className="mt-4">
            <Ask
              layout="row"
              label="Did you decide the stop before you got in?"
              labelId={label("planned")}
              why="A stop worked out afterwards is a reaction."
              error={errorFor("planned")}
              errorId={errorId("planned")}
            >
              <Choice
                id={ids.planned}
                labelledBy={label("planned")}
                describedBy={describedBy("planned")}
                value={plannedStop}
                onChange={setPlannedStop}
                options={YES_NO}
              />
            </Ask>

            <Ask
              layout="row"
              label="Did you move your stop further away?"
              labelId={label("moved")}
              why="Moving it toward profit is fine. This is about moving it away."
              error={errorFor("moved")}
              errorId={errorId("moved")}
            >
              <Choice
                id={ids.moved}
                labelledBy={label("moved")}
                describedBy={describedBy("moved")}
                value={movedStop}
                onChange={setMovedStop}
                options={YES_NO}
              />
            </Ask>

            <Ask
              layout="row"
              label="Did you write down why, before entering?"
              labelId={label("wrote")}
              why="If yes, you copy it in here. The grade checks what you wrote."
              error={errorFor("wrote")}
              errorId={errorId("wrote")}
            >
              <Choice
                id={ids.wrote}
                labelledBy={label("wrote")}
                describedBy={describedBy("wrote")}
                value={wroteReason}
                onChange={setWroteReason}
                options={YES_NO}
              />
            </Ask>

            {wroteReason === "yes" && (
              <div className="pb-5">
                <label htmlFor={ids.note} className="block text-sm">
                  <span className="font-medium">Copy in what you wrote</span>
                  <span className="mt-0.5 block text-muted">
                    Why this trade, why now, and what would prove you wrong. Six
                    words or more counts as a reason.
                  </span>
                </label>
                <textarea
                  id={ids.note}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={2}
                  aria-describedby={describedBy("note")}
                  aria-invalid={errorFor("note") ? true : undefined}
                  className="mt-2 w-full rounded-lg border border-border bg-surface px-3 py-2"
                />
                {errorFor("note") && (
                  <p id={errorId("note")} className="mt-2 text-sm font-medium text-warn">
                    {errorFor("note")}
                  </p>
                )}
              </div>
            )}

            <Ask
              label="Which setup were you trading?"
              labelId={label("setup")}
              why="If you did not have one, say so. It counts against the grade."
              error={errorFor("setup")}
              errorId={errorId("setup")}
            >
              <select
                id={ids.setup}
                aria-labelledby={label("setup")}
                aria-describedby={describedBy("setup")}
                aria-invalid={errorFor("setup") ? true : undefined}
                value={setup}
                onChange={(e) => setSetup(e.target.value)}
                className="w-full rounded-xl border border-border bg-surface px-3 py-3 text-sm"
              >
                <option value="">Choose one…</option>
                {SETUP_NAMES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
                <option value={OTHER_SETUP}>Something else</option>
                <option value={NO_SETUP}>No named setup</option>
              </select>
            </Ask>

            {setup === OTHER_SETUP && (
              <div className="pb-5">
                <label htmlFor={ids.otherSetup} className="block text-sm">
                  <span className="font-medium">Name the setup you were trading</span>
                  <span className="mt-0.5 block text-muted">
                    A few words, like “gap fade”. This name is what gets saved and
                    graded — “something else” on its own is not a name.
                  </span>
                </label>
                <input
                  id={ids.otherSetup}
                  value={otherSetup}
                  onChange={(e) => setOtherSetup(e.target.value)}
                  aria-describedby={describedBy("otherSetup")}
                  aria-invalid={errorFor("otherSetup") ? true : undefined}
                  className="mt-2 w-full rounded-lg border border-border bg-surface px-3 py-2"
                />
                {errorFor("otherSetup") && (
                  <p id={errorId("otherSetup")} className="mt-2 text-sm font-medium text-warn">
                    {errorFor("otherSetup")}
                  </p>
                )}
              </div>
            )}

            <Ask
              layout="row"
              label="Which trade of the day was this?"
              labelId={label("count")}
              why="1 if it was your first today."
              error={errorFor("count")}
              errorId={errorId("count")}
            >
              <input
                id={ids.count}
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                aria-labelledby={label("count")}
                aria-describedby={describedBy("count")}
                aria-invalid={errorFor("count") ? true : undefined}
                value={tradesToday}
                onChange={(e) => setTradesToday(e.target.value)}
                className={priceInput}
              />
            </Ask>

            <Ask
              layout="row"
              label="Had you already lost a trade today?"
              labelId={label("lost")}
              why="Trades straight after a loss are often about the loss."
              error={errorFor("lost")}
              errorId={errorId("lost")}
            >
              <Choice
                id={ids.lost}
                labelledBy={label("lost")}
                describedBy={describedBy("lost")}
                value={lostEarlier}
                onChange={setLostEarlier}
                options={YES_NO}
              />
            </Ask>

            {lostEarlier === "yes" && (
              <Ask
                layout="row"
              label="How many minutes after that loss did you take this one?"
                labelId={label("minutes")}
                why="Roughly is fine. Under five minutes counts as revenge trading."
                error={errorFor("minutes")}
                errorId={errorId("minutes")}
              >
                <input
                  id={ids.minutes}
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="1"
                  aria-labelledby={label("minutes")}
                  aria-describedby={describedBy("minutes")}
                  aria-invalid={errorFor("minutes") ? true : undefined}
                  value={minutesSince}
                  onChange={(e) => setMinutesSince(e.target.value)}
                  className={priceInput}
                />
              </Ask>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            aria-expanded={showMore}
            className="mt-4 rounded-lg border border-border px-3 py-2 text-sm text-muted transition-colors hover:border-accent hover:text-fg"
          >
            {showMore ? "Hide the symbol" : "Add symbol (optional)"}
          </button>

          {showMore && (
            <div className="mt-4 grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="text-muted">Symbol</span>
                <input
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                  placeholder="AAPL"
                  className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2"
                />
              </label>
            </div>
          )}
        </section>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={save}
            disabled={!ready}
            className="rounded-xl bg-accent px-6 py-3 font-medium text-bg transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
          >
            Save this trade
          </button>
          {!ready ? (
            <span className="text-sm text-muted">
              Add where you got in and how many shares, then answer the questions
              in part 3, and the grade appears.
            </span>
          ) : !valid ? (
            <span className="text-sm text-warn">
              A number above can&apos;t be right. Fix the one marked, and the grade
              appears.
            </span>
          ) : tried && !answered ? (
            <span className="text-sm text-warn">
              {missing.length === 1
                ? "One question still needs an answer."
                : `${missing.length} questions still need an answer.`}
            </span>
          ) : null}
          {saveError && (
            <p role="alert" className="w-full text-sm font-medium text-warn">
              {saveError}
            </p>
          )}
        </div>
      </div>

      {/* live grade, alongside */}
      <aside className="lg:sticky lg:top-24">
        {ready && answered && valid ? (
          <>
            <GradeReport grade={graded} title="Your grade so far" />
            {costsNote}
            {Number.isFinite(riskPct) && (
              <p
                className={`mt-3 text-sm ${
                  riskPct > rules.maxRiskPct ? "text-warn" : "text-muted"
                }`}
              >
                This trade put <strong className="tabular">{money(perUnit * draft.size)}</strong> at
                risk, which is {riskPct.toFixed(2)}% of your account.{" "}
                {riskPct > rules.maxRiskPct
                  ? `That is above the ${rules.maxRiskPct}% limit you set.`
                  : "That is within the limit you set."}
              </p>
            )}
            <p className="mt-3 text-xs text-muted">
              Not the grade you expected?{" "}
              <Link href="/settings/" className="underline underline-offset-4">
                These thresholds are yours to set.
              </Link>
            </p>
          </>
        ) : (
          <div className="card p-5">
            <h2 className="font-display text-lg font-semibold">Your full grade appears here</h2>
            <p className="mt-2 text-sm text-muted">
              It scores the decisions you made, not whether the trade made money —
              those are two separate results, and treating them as one is how a
              lucky win teaches the wrong lesson.
            </p>
            <p className="mt-2 text-sm text-muted">
              {!ready
                ? "Start with where you got in and how many shares."
                : !valid
                  ? "One of the numbers can't be right. Fix the one marked, and the grade appears."
                  : "Now answer the questions in part 3. Each one counts toward the grade, so none is answered for you."}
            </p>
          </div>
        )}
      </aside>
    </div>
  );
}
