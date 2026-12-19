// @vitest-environment happy-dom
/**
 * The chart-markup drill's size suggestion.
 *
 * It used the risk formula alone, so a tight stop told a $10,000 account to buy
 * far more stock than $10,000 pays for — the same bug the trade form and the
 * sizing lesson both had.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import ChartDrill from "./ChartDrill";

afterEach(cleanup);

const field = (name: string) => screen.getByRole("spinbutton", { name: new RegExp(`^${name}`, "i") });

function statValue(label: RegExp): string {
  const el = screen.getByText(label);
  return el.parentElement!.querySelector("div:last-child")!.textContent!;
}

describe("the size the chart drill suggests", () => {
  it("is never more than the account can buy", () => {
    render(<ChartDrill />);
    const entry = Number((field("Entry") as HTMLInputElement).value);
    fireEvent.change(field("Stop"), { target: { value: (entry - 0.05).toFixed(2) } });
    fireEvent.change(field("Target"), { target: { value: (entry + 1).toFixed(2) } });
    const shares = Number(statValue(/shares the 1% rule allows/i).replace(/,/g, ""));
    expect(shares * entry).toBeLessThanOrEqual(10_000);
    expect(screen.getByText(/only buys/i)).toBeTruthy();
  });

  it("does not lose a share to floating point", () => {
    render(<ChartDrill />);
    fireEvent.change(field("Entry"), { target: { value: "10.30" } });
    fireEvent.change(field("Stop"), { target: { value: "10.10" } });
    fireEvent.change(field("Target"), { target: { value: "11.00" } });
    // $100 of risk over a 20-cent stop is exactly 500 shares
    expect(statValue(/shares the 1% rule allows/i)).toBe("500");
  });
});
