// @vitest-environment happy-dom
/**
 * The position-size calculator on the tools page: the number a trader is most
 * likely to copy straight into an order ticket.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import Calculator from "./Calculator";

afterEach(cleanup);

const set = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByRole("spinbutton", { name: label }), { target: { value } });
const answer = () => screen.getByRole("status").textContent;

describe("the position-size calculator", () => {
  it("shows the worked example's 250 shares", () => {
    render(<Calculator toolId="position-size" />);
    expect(answer()).toBe("250");
  });

  it("does not lose a share to floating point", () => {
    render(<Calculator toolId="position-size" />);
    set(/risk per trade/i, "0.5");
    set(/entry price/i, "10.30");
    set(/stop price/i, "10.10");
    // $125 of risk over a 20-cent stop is exactly 625 shares
    expect(answer()).toBe("625");
    expect(screen.queryByText(/exact figure/i)).toBeNull();
  });

  it("never suggests more shares than the account can buy, and says why", () => {
    render(<Calculator toolId="position-size" />);
    set(/stop price/i, "99.95"); // $250 over 5 cents is 5,000 shares of a $100 stock
    expect(answer()).toBe("250");
    expect(screen.getByText(/only buys/i)).toBeTruthy();
  });
});
