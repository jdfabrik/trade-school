// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import StreakSimulator from "./StreakSimulator";

afterEach(cleanup);

const group = () => screen.getByRole("radiogroup", { name: "Starting account size" });
const checked = () =>
  Array.from(group().querySelectorAll('[role="radio"]')).find(
    (r) => r.getAttribute("aria-checked") === "true",
  )?.textContent;

describe("StreakSimulator", () => {
  it("renders with the defaults: $25,000, 10 losses at 2%", () => {
    render(<StreakSimulator />);
    expect(screen.getByRole("heading", { name: "What a losing streak costs" })).toBeTruthy();
    expect(checked()).toBe("$25,000");
    expect(screen.getByText(/To get back to \$25,000/)).toBeTruthy();
    expect(screen.getAllByText("+22%").length).toBeGreaterThan(0);
  });

  it("arrow keys move the chosen account and change what is shown", async () => {
    const user = userEvent.setup();
    render(<StreakSimulator />);
    await user.click(screen.getByRole("radio", { name: "$25,000" }));
    await user.keyboard("{ArrowRight}");
    expect(checked()).toBe("$100,000");
    expect(screen.getByText(/To get back to \$100,000/)).toBeTruthy();
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(checked()).toBe("$5,000");
    expect(screen.getByText(/To get back to \$5,000/)).toBeTruthy();
  });

  it("only the chosen account is a tab stop", () => {
    render(<StreakSimulator />);
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("tabindex"))).toEqual(["-1", "0", "-1"]);
  });
});
