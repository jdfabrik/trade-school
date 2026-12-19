// @vitest-environment happy-dom
/**
 * The expectancy widget, used the way a visitor uses it.
 *
 * Covers: the heading names the real number of trades, a setting that pays
 * nothing on average is not called a loss (and shows no sign), and the
 * trade-count choices answer to the arrow keys.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import ExpectancySimulator from "./ExpectancySimulator";

afterEach(cleanup);

function setSlider(name: RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
}

/** The sentence under the sliders that says what the settings pay on average. */
function paperSentence() {
  const p = screen.getByText(/just to end level/i).closest("p");
  if (!p) throw new Error("paper sentence not found");
  return p.textContent ?? "";
}

/** Only the verdict half: what the settings pay, without the break-even line. */
function verdict() {
  const t = paperSentence();
  return t.slice(t.indexOf("You are set"));
}

describe("the run label", () => {
  it("starts at 100 trades", () => {
    render(<ExpectancySimulator />);
    expect(screen.getByRole("heading", { name: "Run 100 trades" })).toBeTruthy();
  });

  it("says 250 after choosing 250, and 50 after choosing 50", async () => {
    const user = userEvent.setup();
    render(<ExpectancySimulator />);
    await user.click(screen.getByRole("radio", { name: "250" }));
    expect(screen.getByRole("heading", { name: "Run 250 trades" })).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "50" }));
    expect(screen.getByRole("heading", { name: "Run 50 trades" })).toBeTruthy();
  });
});

describe("a setting that pays nothing on average", () => {
  it("is called break-even, not a loss, with no sign", () => {
    render(<ExpectancySimulator />);
    // 40% wins at 1.5 : 1 is exactly level.
    setSlider(/what a win pays/i, "1.5");
    const text = paperSentence();
    expect(text).toMatch(/about zero|break-?even|level/i);
    expect(text).not.toMatch(/lose/i);
    expect(text).not.toMatch(/[+−-]0\.0R/);
    expect(text).toMatch(/0\.0R/);
  });

  it("calls a small real edge a small edge, with the right sign", () => {
    render(<ExpectancySimulator />);
    // 21% at 4 : 1 earns +0.05R a trade: small, but not nothing.
    setSlider(/how often you win/i, "21");
    setSlider(/what a win pays/i, "4");
    const text = verdict();
    expect(text).toMatch(/small edge/i);
    expect(text).toMatch(/\+0\.05R/);
    expect(text).not.toMatch(/level|nowhere|lose/i);
    expect(screen.queryByText(/no real edge/i)).toBeNull();
  });

  it("calls a small real loss a loss, with the right sign", () => {
    render(<ExpectancySimulator />);
    // 20% at 3.8 : 1 loses 0.04R a trade.
    setSlider(/how often you win/i, "20");
    setSlider(/what a win pays/i, "3.8");
    const text = verdict();
    // "lose −0.04R" would be a double negative: the word already says which way.
    expect(text).toMatch(/lose\s*0\.04R a trade/);
    expect(text).not.toMatch(/lose\s*[−-]/);
    expect(text).not.toMatch(/level|nowhere|edge/i);
  });

  it("never shows a signed zero anywhere on the page", () => {
    // Includes 17% at 3.9 : 1, whose chart axis used to print "−0R".
    const settings: [string, string][] = [
      ["40", "1.5"],
      ["17", "3.9"],
      ["20", "4"],
      ["50", "1"],
      ["90", "0.5"],
    ];
    for (const [win, rr] of settings) {
      const { container, unmount } = render(<ExpectancySimulator />);
      setSlider(/how often you win/i, win);
      setSlider(/what a win pays/i, rr);
      expect(container.textContent, `${win}% at ${rr}`).not.toMatch(
        /[+−-]\s?0(\.0*)?R/,
      );
      const label = container.querySelector("svg")?.getAttribute("aria-label") ?? "";
      expect(label, `${win}% at ${rr}`).not.toMatch(/[+−-]\s?0(\.0*)?R/);
      unmount();
    }
  });

  it("still calls a real loss a loss and a real edge an edge", () => {
    render(<ExpectancySimulator />);
    expect(paperSentence()).toMatch(/make[\s\S]*\+0\.2R/);
    setSlider(/how often you win/i, "30");
    expect(paperSentence()).toMatch(/lose\s*0\.1R a trade/);
    expect(paperSentence()).not.toMatch(/lose\s*[−-]/);
  });
});

describe("the trade-count choices", () => {
  it("move and select with the arrow keys, wrapping at the ends", async () => {
    const user = userEvent.setup();
    render(<ExpectancySimulator />);
    screen.getByRole("radio", { name: "100" }).focus();

    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "250" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("heading", { name: "Run 250 trades" })).toBeTruthy();

    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "50" }).getAttribute("aria-checked")).toBe("true");

    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("radio", { name: "250" }).getAttribute("aria-checked")).toBe("true");
  });

  it("let Tab land only on the chosen one", () => {
    render(<ExpectancySimulator />);
    expect(screen.getByRole("radio", { name: "100" }).getAttribute("tabindex")).toBe("0");
    expect(screen.getByRole("radio", { name: "50" }).getAttribute("tabindex")).toBe("-1");
  });
});
