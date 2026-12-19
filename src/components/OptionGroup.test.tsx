// @vitest-environment happy-dom
/**
 * The one set of option buttons every widget uses.
 *
 * Four widgets each built their own with role="radio" and no arrow keys, so a
 * keyboard user could Tab into the group and then not move within it. These are
 * the behaviours a radio group owes a keyboard user.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import OptionGroup from "./OptionGroup";

afterEach(cleanup);

function Harness({ initial = 100 }: { initial?: number }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <OptionGroup
        label="Trades to run"
        value={value}
        onChange={setValue}
        options={[50, 100, 250].map((n) => ({ value: n, label: `${n} trades` }))}
      />
      <output>{value}</output>
    </>
  );
}

describe("an option group a keyboard can drive", () => {
  it("exposes one radiogroup with its options checked correctly", () => {
    render(<Harness />);
    const group = screen.getByRole("radiogroup", { name: "Trades to run" });
    expect(group).toBeTruthy();
    expect(screen.getByRole("radio", { name: "100 trades" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "50 trades" }).getAttribute("aria-checked")).toBe("false");
  });

  it("puts only the chosen option in the tab order", () => {
    render(<Harness />);
    const tabbable = screen.getAllByRole("radio").map((r) => r.getAttribute("tabindex"));
    expect(tabbable).toEqual(["-1", "0", "-1"]);
  });

  it("moves and selects with the arrow keys, wrapping at the ends", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    screen.getByRole("radio", { name: "100 trades" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(document.querySelector("output")!.textContent).toBe("250");
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "250 trades" }));
    await user.keyboard("{ArrowRight}");
    expect(document.querySelector("output")!.textContent).toBe("50");
    await user.keyboard("{ArrowLeft}");
    expect(document.querySelector("output")!.textContent).toBe("250");
    await user.keyboard("{Home}");
    expect(document.querySelector("output")!.textContent).toBe("50");
    await user.keyboard("{End}");
    expect(document.querySelector("output")!.textContent).toBe("250");
  });

  it("still works with a click", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("radio", { name: "50 trades" }));
    expect(document.querySelector("output")!.textContent).toBe("50");
  });
});
