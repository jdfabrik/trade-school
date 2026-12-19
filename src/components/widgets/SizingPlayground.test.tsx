// @vitest-environment happy-dom
/**
 * The position-sizing playground, read the way a beginner reads it.
 *
 * Every test here is a defect that shipped in this widget. A wrong number on
 * this screen teaches a new trader something false, so the checks are on what
 * is printed, not on the arithmetic behind it:
 *
 *   - on first load it told a $25,000 account to buy 250 shares costing $25,004
 *   - at 3% with the tightest stop it said 3,749 shares — $374,962 of stock
 *   - floating-point dust turned 625 shares into 624 ("625.0 shares, which you
 *     round down to 624")
 *   - the account buttons announced themselves as radios but ignored the arrows
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import SizingPlayground from "./SizingPlayground";

afterEach(cleanup);

/** "$25,004" or "1,250" → 25004 / 1250. */
function num(text: string | null | undefined): number {
  const n = Number((text ?? "").replace(/[$,\s]/g, ""));
  if (!Number.isFinite(n)) throw new Error(`not a number on screen: "${text}"`);
  return n;
}

/** The big number under one of the four answer boxes. */
function stat(label: string): number {
  const el = screen.getByText(label, { selector: "div" });
  return num(el.nextElementSibling?.textContent);
}

/** The buy price as printed in the intro ("You are buying at $100.02"). */
function shownEntry(): number {
  const m = document.body.textContent?.match(/You are buying at \$([\d.,]+)/);
  if (!m) throw new Error("buy price not on screen");
  return num(m[1]);
}

function setStop(distance: number) {
  fireEvent.change(screen.getByRole("slider", { name: /how far below the buy/i }), {
    target: { value: String(distance) },
  });
}

function setRisk(pct: number) {
  fireEvent.change(screen.getByRole("slider", { name: /share of the account/i }), {
    target: { value: String(pct) },
  });
}

function setAccount(label: string) {
  fireEvent.click(screen.getByRole("radio", { name: label }));
}

/** The worked sum under the answer boxes ("$250 of risk ÷ $1.00 a share = …"). */
function sumSentence(): string {
  const p = Array.from(document.querySelectorAll("p")).find((el) =>
    el.textContent?.includes("of risk ÷"),
  );
  if (!p) throw new Error("worked sum not on screen");
  return (p.textContent ?? "").replace(/\s+/g, " ");
}

/** Shares and at-risk figures from every row of the comparison table. */
function tableRows(): { shares: number; atRisk: number }[] {
  const table = screen.getByRole("table");
  return within(table)
    .getAllByRole("row")
    .slice(1)
    .map((row) => {
      const cells = within(row).getAllByRole("cell");
      // the shares cell may carry a short note after the number
      const shares = num(cells[0].textContent?.match(/^[\d,]+/)?.[0]);
      return { shares, atRisk: num(cells[1].textContent) };
    });
}

describe("the share count never costs more than the account holds", () => {
  it("on first load, the position costs no more than the $25,000 account", () => {
    render(<SizingPlayground />);
    expect(screen.getByRole("radio", { name: "$25,000" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    const cost = stat("Position would cost");
    expect(cost).toBeLessThanOrEqual(25000);
    expect(stat("Shares to buy") * shownEntry()).toBeLessThanOrEqual(25000);
  });

  it("on first load, the rule works uncapped: $1.25 stop, 200 shares, no cash note", () => {
    render(<SizingPlayground />);
    expect(screen.getByRole("slider", { name: /how far below the buy/i })).toHaveProperty(
      "value",
      "1.25",
    );
    expect(stat("Shares to buy")).toBe(200);
    expect(stat("If the stop is hit")).toBe(250);
    expect(screen.queryByText(/only buys/i)).toBeNull();
    expect(sumSentence()).toMatch(/= exactly 200 shares\./);
    expect(tableRows().map((r) => r.shares)).toEqual([249, 200, 50]);
  });

  it("at a $1.00 stop it says plainly that the cash is what limits the size", () => {
    render(<SizingPlayground />);
    setStop(1);
    // $25,000 at $100.0166 buys 249 whole shares, one short of what 1% at $1 asks for
    expect(stat("Shares to buy")).toBe(249);
    const note = screen.getByText(/only buys 249 shares/i);
    expect(note.textContent).toMatch(/less than the \$250/i);
  });

  it("3% with the tightest stop is capped at what $25,000 can buy, and says so", () => {
    render(<SizingPlayground />);
    setRisk(3);
    setStop(0.2);
    expect(stat("Shares to buy")).toBe(249);
    expect(stat("Position would cost")).toBeLessThanOrEqual(25000);
    // 249 shares × $0.20 is all this trade can lose, well under the $750 budget
    expect(stat("If the stop is hit")).toBeLessThan(750);
    expect(screen.getByText(/only buys 249 shares/i).textContent).toMatch(/less than the \$750/i);
  });

  /*
   * Whole-dollar rounding made the note read "risks $25 — less than the $25
   * your rule allows". Each of these states loses 50 cents or less to the cap.
   */
  it.each([
    ["$5,000", 0.5, 0.5, 25],
    ["$25,000", 0.5, 0.5, 125],
    ["$100,000", 0.25, 0.25, 250],
    ["$100,000", 0.5, 0.5, 500],
  ] as const)(
    "%s at %s percent risk, stop %s: the cash note's two amounts visibly differ",
    (account, risk, d, budget) => {
      render(<SizingPlayground />);
      setAccount(account);
      setRisk(risk);
      setStop(d);
      const note = screen.getByText(/only buys/i).textContent ?? "";
      const m = note.match(/risks (\$[\d,]+(?:\.\d+)?) — less than the (\$[\d,]+(?:\.\d+)?)/);
      expect(m, note).not.toBeNull();
      const [, risked, allowed] = m!;
      expect(risked, note).not.toBe(allowed);
      expect(num(risked), note).toBeLessThan(num(allowed));
      expect(num(allowed), note).toBe(budget);
      // the answer box and the worked sum must not round it back up to the budget
      expect(stat("If the stop is hit")).toBeLessThan(budget);
      const costs = sumSentence().match(/stopped out costs (\$[\d,]+(?:\.\d+)?)/);
      expect(costs, sumSentence()).not.toBeNull();
      expect(num(costs![1])).toBeLessThan(budget);
    },
  );

  it("the comparison table is capped by cash too", () => {
    render(<SizingPlayground />);
    setRisk(3);
    const entry = shownEntry();
    for (const row of tableRows()) {
      expect(row.shares * entry).toBeLessThanOrEqual(25000);
      expect(row.atRisk).toBeLessThanOrEqual(750);
    }
  });

  it("an ordinary trade that the cash can afford carries no cash note", () => {
    render(<SizingPlayground />);
    setStop(2);
    expect(stat("Shares to buy")).toBe(125);
    expect(screen.queryByText(/only buys/i)).toBeNull();
  });

  it("holds for every account, risk and stop the controls can reach", () => {
    render(<SizingPlayground />);
    const entry = shownEntry();
    for (const [label, account] of [
      ["$5,000", 5000],
      ["$25,000", 25000],
      ["$100,000", 100000],
    ] as const) {
      setAccount(label);
      for (const risk of [0.25, 1, 2, 3]) {
        setRisk(risk);
        const budget = (account * risk) / 100;
        for (const d of [0.2, 0.35, 0.5, 1, 1.25, 2.4, 6]) {
          setStop(d);
          const where = `${label} @ ${risk}% stop $${d}`;
          expect(stat("Position would cost"), where).toBeLessThanOrEqual(account);
          expect(stat("Shares to buy") * entry, where).toBeLessThanOrEqual(account);
          expect(stat("If the stop is hit"), where).toBeLessThanOrEqual(Math.round(budget));
          for (const row of tableRows()) {
            expect(row.shares * entry, where).toBeLessThanOrEqual(account);
            expect(row.atRisk, where).toBeLessThanOrEqual(Math.round(budget));
          }
        }
      }
    }
  });
});

describe("no share is lost to rounding error", () => {
  /*
   * $100,000 × 0.25% = $250 of risk; $250 ÷ $0.40 is exactly 625 shares. The
   * computer gets 624.99999999999 and a plain round-down printed 624.
   */
  it("$100,000 at 0.25% with a $0.40 stop shows 625 shares, not 624", () => {
    render(<SizingPlayground />);
    setAccount("$100,000");
    setRisk(0.25);
    setStop(0.4);
    expect(stat("Shares to buy")).toBe(625);
    expect(document.body.textContent).not.toMatch(/round down to\s*624/);
  });

  it("when the sum comes out whole, the sentence says exactly that and rounds nothing", () => {
    render(<SizingPlayground />);
    setAccount("$100,000");
    setRisk(0.25);
    setStop(0.4);
    const text = sumSentence();
    expect(text).toMatch(/= exactly 625 shares\./);
    expect(text).not.toMatch(/just over|just under|round down/);
  });

  it("when the sum is a fraction, it shows the fraction and the smaller whole count", () => {
    render(<SizingPlayground />);
    setAccount("$5,000");
    setRisk(1.5);
    setStop(4.4);
    // $75 ÷ $4.40 = 17.045… shares
    const text = sumSentence();
    expect(text).not.toMatch(/= exactly/);
    const m = text.match(/= ([\d,.]+) shares, which you round down to ([\d,]+)\./);
    expect(m, text).not.toBeNull();
    const [, fraction, whole] = m!;
    expect(fraction).toBe("17.05");
    expect(whole).toBe("17");
    expect(num(fraction)).not.toBe(num(whole));
    expect(stat("Shares to buy")).toBe(17);
  });

  it("never says a whole number of shares gets rounded down", () => {
    render(<SizingPlayground />);
    for (const label of ["$5,000", "$25,000", "$100,000"]) {
      setAccount(label);
      for (const risk of [0.25, 0.75, 1.5, 2, 2.75]) {
        setRisk(risk);
        for (const d of [0.4, 0.5, 1, 1.2, 2.4, 3.2, 4.4]) {
          setStop(d);
          const where = `${label} @ ${risk}% stop $${d}`;
          const text = document.body.textContent ?? "";
          expect(text, where).not.toMatch(/[\d,]+\.0 shares, which you round down/);
          // every rounded-down sum must show a real fraction that floors to the count
          const m = sumSentence().match(
            /= ([\d,]+\.\d+) shares, which you round down to ([\d,]+)\./,
          );
          if (m) {
            expect(m[1], where).not.toMatch(/\.0+$/);
            expect(Math.floor(num(m[1])), where).toBe(num(m[2]));
          } else {
            expect(sumSentence(), where).toMatch(/= exactly [\d,]+ shares\./);
          }
        }
      }
    }
  });
});

describe("the printed sums add up as printed", () => {
  /*
   * $5,000 at 0.25% is $12.50 of risk. Printed in whole dollars it read
   * "$13 of risk ÷ $0.50 a share = exactly 25 shares" — and 13 ÷ 0.5 is 26.
   */
  it("$5,000 at 0.25% with a $0.50 stop prints $12.50 of risk, not $13", () => {
    render(<SizingPlayground />);
    setAccount("$5,000");
    setRisk(0.25);
    setStop(0.5);
    expect(sumSentence()).toMatch(/^\$12\.50 of risk ÷ \$0\.50 a share = exactly 25 shares\./);
    expect(document.body.textContent).not.toMatch(/\$13\b/);
  });

  it("risk ÷ stop gives the shares shown, and shares × stop gives the table's at-risk", () => {
    render(<SizingPlayground />);
    for (const label of ["$5,000", "$25,000", "$100,000"]) {
      setAccount(label);
      for (const risk of [0.25, 0.75, 1.25, 1.75, 2.25, 2.75]) {
        setRisk(risk);
        for (const d of [0.5, 1.25, 2.4, 5]) {
          setStop(d);
          const where = `${label} @ ${risk}% stop $${d}`;
          const text = sumSentence();
          const m = text.match(
            /^(\$[\d,]+(?:\.\d+)?) of risk ÷ (\$[\d,]+(?:\.\d+)?) a share = (?:exactly ([\d,]+)|([\d,]+\.\d+))/,
          );
          expect(m, `${where}: ${text}`).not.toBeNull();
          // Exact arithmetic in whole cents, so the check has no float error of
          // its own: risk ÷ stop, as hundredths of a share, rounded half up.
          const riskCents = Math.round(num(m![1]) * 100);
          const stopCents = Math.round(num(m![2]) * 100);
          if (m![3]) {
            expect(riskCents % stopCents, `${where}: ${text}`).toBe(0);
            expect(riskCents / stopCents, `${where}: ${text}`).toBe(num(m![3]));
          } else {
            expect(riskCents % stopCents, `${where}: ${text}`).not.toBe(0);
            const hundredths = Math.floor((200 * riskCents + stopCents) / (2 * stopCents));
            expect(Math.round(num(m![4]) * 100), `${where}: ${text}`).toBe(hundredths);
          }

          const rows = tableRows();
          [0.5, 1.25, 5].forEach((stop, i) => {
            // at-risk to the cent: within half a cent of shares × stop
            expect(Math.abs(rows[i].atRisk - rows[i].shares * stop), where).toBeLessThan(0.005);
          });
        }
      }
    }
  });
});

describe("the account choice works from the keyboard", () => {
  it("Tab lands on the chosen account and the arrow keys move the choice", async () => {
    const user = userEvent.setup();
    render(<SizingPlayground />);

    const picked = () =>
      screen
        .getAllByRole("radio")
        .filter((r) => r.getAttribute("aria-checked") === "true")
        .map((r) => r.textContent);

    // Tab forward until focus reaches the account buttons
    for (let i = 0; i < 20 && document.activeElement?.getAttribute("role") !== "radio"; i++) {
      await user.tab();
    }
    expect(document.activeElement?.textContent).toBe("$25,000");
    expect(picked()).toEqual(["$25,000"]);

    await user.keyboard("{ArrowRight}");
    expect(picked()).toEqual(["$100,000"]);
    expect(document.activeElement?.textContent).toBe("$100,000");

    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(picked()).toEqual(["$5,000"]);
    // the numbers follow the choice: $5,000 at 1% is $50 of risk
    expect(stat("If the stop is hit")).toBeLessThanOrEqual(50);
  });

  it("only the chosen account is a Tab stop", () => {
    render(<SizingPlayground />);
    const group = screen.getByRole("radiogroup", { name: /account size/i });
    const stops = within(group)
      .getAllByRole("radio")
      .filter((r) => r.getAttribute("tabindex") !== "-1");
    expect(stops.map((r) => r.textContent)).toEqual(["$25,000"]);
  });
});
