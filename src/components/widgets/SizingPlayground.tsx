"use client";

import { useId, useMemo, useState } from "react";
import CandleChart from "@/components/CandleChart";
import OptionGroup from "@/components/OptionGroup";
import { Stat } from "@/components/ui";
import { REGIMES, type Bar } from "@/data/index";
import { affordableSize, wholeShares } from "@/lib/trade";

/**
 * "Put the stop somewhere" — position sizing, felt rather than read.
 *
 * The formula is four seconds of arithmetic and almost nobody believes it until
 * they have watched it run. So the stop is the thing under the learner's hand,
 * and the two numbers to watch sit side by side: the share count, which swings
 * wildly, and the money at risk, which never moves at all.
 *
 * The comparison rows at the bottom are the same three distances printed in the
 * position-sizing lesson. The lesson's sum gives 500, 200 and 50 shares at the
 * default account and risk; here the $0.50 row reads 249, because 500 shares at
 * $100 is $50,000 and the account holds $25,000. Every count on this screen is
 * capped by the cash (affordableSize), and the screen says so when it is.
 */

const REGIME = REGIMES.find((r) => r.id === "choppy") ?? REGIMES[0];
const ENTRY_INDEX = 65;
const COUNT = 45;
const BARS: Bar[] = REGIME.bars.slice(ENTRY_INDEX - COUNT + 1, ENTRY_INDEX + 1);
const DATES: string[] = REGIME.dates.slice(ENTRY_INDEX - COUNT + 1, ENTRY_INDEX + 1);
const ENTRY = BARS[BARS.length - 1].c;

const ACCOUNTS = [5000, 25000, 100000];
const COMPARE = [0.5, 1.25, 5];

const money0 = (n: number) =>
  `$${Math.round(n).toLocaleString("en-US")}`;
const money2 = (n: number) => `$${n.toFixed(2)}`;
/** Dollars and cents with thousands commas: $24.50, $1,249.75. */
const cents = (n: number) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/**
 * Whole dollars when the amount is whole dollars, cents when it is not. A
 * $12.50 budget printed as "$13" makes the worked sum on screen wrong.
 */
const money = (n: number) =>
  Math.abs(n - Math.round(n)) < 0.005 ? money0(n) : cents(n);
const shares = (n: number) => `${n.toLocaleString("en-US")}`;
/** A share count that is not whole, printed so it never looks whole. */
const fraction = (n: number) => {
  // Strip float dust first: $37.50 ÷ $2.40 is 15.625, which the computer
  // holds as 15.6249999… and would print as 15.62.
  const two = Number(n.toPrecision(12)).toFixed(2);
  if (!two.endsWith(".00")) return two;
  return `${n < Math.round(n) ? "just under" : "just over"} ${shares(Math.round(n))}`;
};

export default function SizingPlayground() {
  const headingId = useId();
  const stopId = useId();
  const riskId = useId();

  const [distance, setDistance] = useState(1.25);
  const [riskPct, setRiskPct] = useState(1);
  const [account, setAccount] = useState(25000);

  const sums = useMemo(() => {
    const stop = ENTRY - distance;
    const budget = account * (riskPct / 100);
    const sized = affordableSize(account, riskPct, ENTRY, stop, { explain: true });
    const whole = Number.isFinite(sized.size) ? sized.size : 0;
    // What the rule alone asks for, before the cash cap, in whole shares.
    const ruleWhole = Number.isFinite(sized.byRisk) ? wholeShares(sized.byRisk) : 0;
    return {
      stop,
      budget,
      byRisk: sized.byRisk,
      ruleWhole,
      // The rule's answer is a whole number of shares when it is one up to float
      // dust (249.9999999 is 250) — the same tolerance wholeShares uses. Then
      // there is nothing to round down, and the sentence must not say there is.
      ruleIsWhole:
        Number.isFinite(sized.byRisk) &&
        Math.abs(sized.byRisk - Math.round(sized.byRisk)) <
          1e-9 * Math.max(1, Math.abs(sized.byRisk)),
      limitedByCash: sized.limitedByCash,
      whole,
      risked: whole * distance,
      cost: whole * ENTRY,
    };
  }, [distance, riskPct, account]);

  const chartLabel =
    `Made-up practice prices with a buy marked at ${money2(ENTRY)} on the last bar and ` +
    `a stop drawn ${money2(distance)} below it at ${money2(sums.stop)}. The shaded band ` +
    `between the two is what one share can cost you.`;

  return (
    <section className="card p-5 sm:p-6" aria-labelledby={headingId}>
      <h2 id={headingId} className="font-display text-lg font-semibold">
        Put the stop somewhere
      </h2>
      <p className="mt-1 text-sm text-muted">
        You are buying at {money2(ENTRY)}, the last price on the chart. Decide how far
        below that you would admit the idea was wrong, and the size follows from it.
        You never pick the size first.
      </p>

      {/* -------------------------------- chart ------------------------------ */}
      <div className="mt-5">
        <CandleChart
          bars={BARS}
          dates={DATES}
          height={280}
          lines={[
            { price: ENTRY, label: `buy ${money2(ENTRY)}`, tone: "plain", dashed: false },
            { price: sums.stop, label: `stop ${money2(sums.stop)}`, tone: "sell" },
          ]}
          markers={[
            {
              index: BARS.length - 1,
              price: ENTRY,
              side: "buy",
              label: `Buy at ${money2(ENTRY)}`,
            },
          ]}
          shadeBetween={{ from: ENTRY, to: sums.stop, tone: "sell" }}
          ariaLabel={chartLabel}
        />
      </div>

      {/* ------------------------------ controls ----------------------------- */}
      <div className="mt-5 grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor={stopId} className="flex items-baseline justify-between text-sm">
            <span className="text-muted">How far below the buy your stop sits</span>
            <span className="tabular font-mono text-fg">{money2(distance)}</span>
          </label>
          <input
            id={stopId}
            type="range"
            min={0.2}
            max={6}
            step={0.05}
            value={distance}
            onChange={(e) => setDistance(Number(e.target.value))}
            className="mt-2 h-7 w-full cursor-pointer"
          />
          <p className="mt-1 text-xs text-muted">
            The distance from where you get in to where you get out if you are wrong.
            On a real chart this is decided by the chart, not by what you fancy — it
            goes beyond the level that would prove the idea wrong.
          </p>
        </div>

        <div>
          <label htmlFor={riskId} className="flex items-baseline justify-between text-sm">
            <span className="text-muted">Share of the account you will risk</span>
            <span className="tabular font-mono text-fg">{riskPct.toFixed(2)}%</span>
          </label>
          <input
            id={riskId}
            type="range"
            min={0.25}
            max={3}
            step={0.25}
            value={riskPct}
            onChange={(e) => setRiskPct(Number(e.target.value))}
            className="mt-2 h-7 w-full cursor-pointer"
          />
          <p className="mt-1 text-xs text-muted">
            What one loss is allowed to cost — {money(sums.budget)} here. Set this
            once and leave it alone; it is not meant to move trade by trade.
          </p>
        </div>
      </div>

      <div className="mt-5">
        <p
          aria-hidden="true"
          className="font-mono text-xs uppercase tracking-widest text-muted"
        >
          Account
        </p>
        <OptionGroup
          label="Account size"
          value={account}
          onChange={setAccount}
          options={ACCOUNTS.map((size) => ({ value: size, label: money0(size) }))}
          columns={3}
          className="mt-2"
        />
      </div>

      {/* ------------------------------- answers ----------------------------- */}
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Risk per share" value={money2(distance)} />
        <Stat label="Shares to buy" value={shares(sums.whole)} tone="buy" />
        <Stat
          label="If the stop is hit"
          // Capped by cash, the loss is a little under the budget; whole dollars
          // would round it straight back up to the budget and hide the difference.
          value={sums.limitedByCash ? cents(sums.risked) : money(sums.risked)}
          tone="sell"
        />
        <Stat label="Position would cost" value={money0(sums.cost)} />
      </div>

      <div className="mt-3 rounded-xl border border-border bg-surface-2 px-4 py-3 text-sm">
        <p>
          <span className="tabular font-mono">{money(sums.budget)}</span> of risk ÷{" "}
          <span className="tabular font-mono">{money2(distance)}</span> a share ={" "}
          {sums.ruleIsWhole ? (
            <>
              exactly{" "}
              <strong className="tabular font-mono text-fg">
                {shares(sums.ruleWhole)}
              </strong>{" "}
              shares.
            </>
          ) : (
            <>
              <span className="tabular font-mono">{fraction(sums.byRisk)}</span> shares,
              which you round down to{" "}
              <strong className="tabular font-mono text-fg">
                {shares(sums.ruleWhole)}
              </strong>
              .
            </>
          )}{" "}
          {sums.limitedByCash ? (
            <>
              You buy{" "}
              <strong className="tabular font-mono text-fg">{shares(sums.whole)}</strong>,
              so being stopped out costs{" "}
              <strong className="tabular font-mono text-sell">{cents(sums.risked)}</strong>.
            </>
          ) : (
            <>
              Being stopped out then costs{" "}
              <strong className="tabular font-mono text-sell">{money(sums.risked)}</strong>{" "}
              — near enough exactly the {riskPct.toFixed(2)}% you set, and never more.
            </>
          )}
        </p>
        <p className="mt-2 text-muted">
          Round down, never up. Rounding up risks more than you decided to, and the
          extra profit it buys is not worth the habit.
        </p>
      </div>

      {sums.limitedByCash && (
        <p className="mt-3 rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm text-warn">
          Your {money0(account)} only buys {shares(sums.whole)} shares at {money2(ENTRY)},
          so this trade risks {cents(sums.risked)} — less than the{" "}
          {cents(sums.budget)} your rule allows.
        </p>
      )}

      {/* ----------------------------- comparison ---------------------------- */}
      <div className="mt-5 overflow-hidden rounded-xl border border-border">
        <table className="w-full border-collapse text-sm">
          <caption className="border-b border-border bg-surface-2 px-3 py-2 text-left text-xs text-muted">
            The same {money(sums.budget)} of risk, at three different stop distances
          </caption>
          <thead>
            <tr className="bg-surface-2 text-left font-mono text-[11px] uppercase tracking-wide text-muted">
              <th scope="col" className="px-3 py-2 font-normal">
                Stop
              </th>
              <th scope="col" className="px-3 py-2 text-right font-normal">
                Shares
              </th>
              <th scope="col" className="px-3 py-2 text-right font-normal">
                At risk
              </th>
            </tr>
          </thead>
          <tbody>
            {COMPARE.map((d) => {
              const row = affordableSize(account, riskPct, ENTRY, ENTRY - d, {
                explain: true,
              });
              const whole = Number.isFinite(row.size) ? row.size : 0;
              const mine = Math.abs(d - distance) < 1e-9;
              return (
                <tr
                  key={d}
                  className={`border-t border-border ${mine ? "bg-accent-soft" : ""}`}
                >
                  <th
                    scope="row"
                    className="tabular px-3 py-2 text-left font-mono font-normal"
                  >
                    {money2(d)} away
                    {mine && <span className="ml-1.5 text-xs text-accent">yours</span>}
                  </th>
                  <td className="tabular px-3 py-2 text-right font-mono">
                    {shares(whole)}
                    {row.limitedByCash && (
                      <span className="ml-1.5 text-xs text-warn">all the cash buys</span>
                    )}
                  </td>
                  <td className="tabular px-3 py-2 text-right font-mono text-sell">
                    {money(whole * d)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-4 rounded-xl border border-accent bg-accent-soft px-4 py-3 text-sm">
        <p className="font-mono text-[11px] uppercase tracking-wide text-muted">
          What to notice
        </p>
        <p className="mt-1.5">
          Drag the stop from wide to tight. The share count climbs as the stop gets
          closer, and the money in the third box barely moves. Those two facts are the
          same fact, and it is why a wide stop is not a bigger risk — it is a smaller
          position.
        </p>
        <p className="mt-2">
          Keep dragging and the shares soon cost more than the account holds. From
          there your cash, not your rule, sets the size, and the trade risks less than
          you allowed.
        </p>
        <p className="mt-2 text-muted">
          A trade with a tight stop feels smaller because the position is bigger. It is
          not smaller. It is the same bet, and the tight stop is the one more likely to
          be reached by nothing in particular.
        </p>
      </div>

      <p className="mt-3 text-xs text-muted">
        These are made-up prices for practice, not a real market. The arithmetic is the
        same one the position-size calculator uses.
      </p>
    </section>
  );
}
