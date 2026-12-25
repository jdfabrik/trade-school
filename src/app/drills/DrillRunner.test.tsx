// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import DrillRunner from "./DrillRunner";
import { progressStore } from "@/lib/clientStore";
import { QUESTIONS } from "@/content/questions";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
beforeEach(() => { window.localStorage.clear(); progressStore.reset(); });
afterEach(cleanup);

describe("today's five on the drills page", () => {
  it("starts a run of exactly five", async () => {
    render(<DrillRunner />);
    expect(screen.getByRole("heading", { name: /today.s five/i })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(document.body.textContent).toMatch(/1 \/ 5/);
  });
  it("says you are done once five are answered, and still offers more", () => {
    for (const q of QUESTIONS.slice(0, 5)) progressStore.record(q.id, true);
    render(<DrillRunner />);
    expect(screen.getByRole("heading", { name: /done for today/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /more anyway/i })).toBeTruthy();
    expect(screen.getAllByRole("img", { name: /: practised$/ })).toHaveLength(1);
  });
});
