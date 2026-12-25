// @vitest-environment happy-dom
/** The picture panel. The reader itself is measured in src/lib/chartReader. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PictureGrade from "./PictureGrade";
import { readChart, type ReadResult } from "@/lib/chartReader/client";
import { NOTHING_READ, type ChartReading, type ReadPrice } from "@/lib/chartReader/interpret";

vi.mock("@/lib/chartReader/client", () => ({
  READER_MEGABYTES: 30,
  readerSupported: () => true,
  readChart: vi.fn(),
}));

const rules = { maxRiskPct: 1, minRR: 2 };
/** 50.00 at the top of a 400-pixel picture, a cent a pixel. */
const scale = { slope: -0.01, offset: 50, log: false, labels: 5, decimals: 2, sure: true };
const at = (price: number, more: Partial<ReadPrice> = {}): ReadPrice => ({ price, y: (50 - price) * 100, source: "printed", ...more });
const reads = (r: Partial<ChartReading>) =>
  vi.mocked(readChart).mockResolvedValue({ reading: { ...NOTHING_READ, ...r }, width: 800, height: 400 } as ReadResult);

const onUse = vi.fn();
const show = async () => {
  render(<PictureGrade blob={new Blob(["x"])} rules={rules} accountSize={25_000} onUse={onUse} />);
  await act(async () => {});
};
beforeEach(() => {
  onUse.mockReset();
  vi.mocked(readChart).mockReset();
});
afterEach(cleanup);

describe("a chart with the trade marked on it", () => {
  beforeEach(() => reads({ scale, entry: at(48), stop: at(47.5), target: at(49), size: 100, symbol: "ABC" }));

  it("grades the plan with no typing at all", async () => {
    await show();
    expect(screen.getByLabelText("Grade A")).toBeTruthy();
    expect(screen.getByRole("slider", { name: "Stop line" }).getAttribute("aria-valuetext")).toBe("47.50");
  });
  it("puts nothing in the trade until the trader says so", async () => {
    await show();
    expect(onUse).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /these are right/i }));
    expect(onUse).toHaveBeenCalledWith({ direction: "long", entry: "48", stop: "47.5", target: "49", size: "100", symbol: "ABC" });
  });
  it("regrades as a line is moved", async () => {
    await show();
    const target = screen.getByRole("slider", { name: "Target line" });
    for (let i = 0; i < 6; i += 1) fireEvent.keyDown(target, { key: "PageDown" });
    expect(target.getAttribute("aria-valuetext")).toBe("48.40");
    expect(screen.queryByLabelText("Grade A")).toBeNull();
    expect(screen.getByLabelText("Grade D")).toBeTruthy();
  });
  it("fails the plan when a price typed over it puts the stop on the wrong side", async () => {
    await show();
    fireEvent.change(screen.getByLabelText(/stop price on your chart/i), { target: { value: "48.2" } });
    expect(screen.getByLabelText("Grade F")).toBeTruthy();
  });
});

describe("what it is not sure of", () => {
  it("says a hard-to-read price is hard to read", async () => {
    reads({ scale, entry: at(48), stop: at(47.5, { doubt: "The label is hard to read." }), target: at(49) });
    await show();
    expect(document.body.textContent).toMatch(/Stop: The label is hard to read/);
  });
  it("asks buy or sell instead of assuming it from the stop", async () => {
    reads({ scale, entry: at(48), stop: at(47.5) });
    await show();
    expect(screen.queryByLabelText(/^Grade/)).toBeNull();
    expect(document.body.textContent).toMatch(/say whether you bought or sold/i);
    await userEvent.click(screen.getByRole("button", { name: "I sold short" }));
    expect(screen.getByLabelText("Grade F")).toBeTruthy();
  });
  it("does not grade its own starting lines on an unmarked chart", async () => {
    reads({ scale });
    await show();
    expect(screen.getAllByRole("slider")).toHaveLength(3);
    expect(screen.queryByLabelText(/^Grade/)).toBeNull();
    expect((screen.getByRole("button", { name: /these are right/i }) as HTMLButtonElement).disabled).toBe(true);
    for (const n of ["Entry line", "Stop line", "Target line"]) fireEvent.keyDown(screen.getByRole("slider", { name: n }), { key: "ArrowUp" });
    expect(screen.getByLabelText(/^Grade/)).toBeTruthy();
  });
  it("says so when nothing could be read, and still grades typed prices", async () => {
    reads({});
    await show();
    expect(document.body.textContent).toMatch(/no prices could be read/i);
    for (const [n, v] of [["Entry", "48"], ["Stop", "47"], ["Target", "50"]]) {
      fireEvent.change(screen.getByLabelText(`${n} price on your chart`), { target: { value: v } });
    }
    expect(screen.getByLabelText("Grade A")).toBeTruthy();
  });
});

describe("when reading goes wrong", () => {
  it("explains, and can try again", async () => {
    vi.mocked(readChart).mockRejectedValueOnce(new Error("The reader could not be downloaded."));
    await show();
    expect(document.body.textContent).toMatch(/could not be downloaded.*still type the prices/i);
    reads({ scale, entry: at(48), stop: at(47.5), target: at(49) });
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByLabelText("Grade A")).toBeTruthy();
  });
  it("stops the reading when the picture is taken away", async () => {
    let signal: AbortSignal | undefined;
    vi.mocked(readChart).mockImplementation((_, o) => {
      signal = o?.signal;
      return new Promise(() => {});
    });
    await show();
    cleanup();
    expect(signal?.aborted).toBe(true);
  });
});
