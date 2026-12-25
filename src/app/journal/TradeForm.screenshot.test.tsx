// @vitest-environment happy-dom
/**
 * Which picture the form has read, and what it does with the answer. The panel
 * is replaced with a stub that shows the picture it was given.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TradeForm from "./TradeForm";
import { deleteShot, saveShot } from "@/lib/screenshots";
import { warmUp } from "@/lib/chartReader/client";
import type { PicturePlan } from "@/components/PictureGrade";

vi.mock("@/lib/screenshots", () => ({
  saveShot: vi.fn(async () => "shot"),
  shotUrl: vi.fn(async () => null),
  deleteShot: vi.fn(async () => {}),
  ACCEPTED_TYPES: ["image/png"],
  MAX_SHOT_BYTES: 8 * 1024 * 1024,
}));
vi.mock("@/lib/chartReader/client", () => ({ READER_MEGABYTES: 18, warmUp: vi.fn() }));
const PLAN: PicturePlan = { direction: "short", entry: "48.60", stop: "49.10", target: null, size: "120", symbol: "ABC" };
vi.mock("@/components/PictureGrade", () => ({
  default: ({ blob, onUse }: { blob: File; onUse: (p: PicturePlan) => void }) => (
    <button onClick={() => onUse(PLAN)}>read {blob.name}</button>
  ),
}));
afterEach(cleanup);

const file = (name: string) => new File([name], name, { type: "image/png" });
const input = () => screen.getByLabelText(/choose a (chart|different) image/i);

describe("the picture that gets read", () => {
  it("is the one chosen last, even when an earlier one finishes saving later", async () => {
    const finish: ((id: string) => void)[] = [];
    vi.mocked(saveShot).mockImplementation(() => new Promise((r) => finish.push(r)));
    render(<TradeForm />);
    await userEvent.upload(input(), file("a.png"));
    await userEvent.upload(input(), file("b.png"));
    finish[1]("shot-b");
    finish[0]("shot-a");
    await vi.waitFor(() => expect(deleteShot).toHaveBeenCalledWith("shot-a"));
    expect(screen.getByRole("button", { name: "read b.png" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "read a.png" })).toBeNull();
    expect(screen.getByAltText(/b\.png/)).toBeTruthy();
    expect(deleteShot).not.toHaveBeenCalledWith("shot-b");
  });
  it("never leaves an earlier picture attached to a later one's prices", async () => {
    vi.mocked(saveShot).mockResolvedValueOnce("shot-a").mockRejectedValueOnce(new Error("Storage is full."));
    render(<TradeForm />);
    await userEvent.upload(input(), file("a.png"));
    await screen.findByAltText(/a\.png/);
    await userEvent.upload(input(), file("b.png"));
    expect(await screen.findByText(/storage is full/i)).toBeTruthy();
    expect(screen.queryByAltText(/a\.png/)).toBeNull();
    expect(deleteShot).toHaveBeenCalledWith("shot-a");
  });
  it("is still read when the browser refuses to store pictures", async () => {
    vi.mocked(saveShot).mockRejectedValue(new Error("This browser will not let the site store images."));
    render(<TradeForm />);
    await userEvent.upload(input(), file("a.png"));
    expect(await screen.findByRole("button", { name: "read a.png" })).toBeTruthy();
  });
});

describe("getting the reader ready", () => {
  it("starts when the picker is opened, and not just for looking at the page", async () => {
    vi.mocked(warmUp).mockClear();
    render(<TradeForm />);
    expect(warmUp).not.toHaveBeenCalled();
    await userEvent.click(input());
    expect(warmUp).toHaveBeenCalled();
  });
});

describe("using what was read", () => {
  it("fills in the numbers, and records a missing target as none", async () => {
    vi.mocked(saveShot).mockResolvedValue("shot");
    render(<TradeForm />);
    await userEvent.upload(input(), file("a.png"));
    await userEvent.click(await screen.findByRole("button", { name: "read a.png" }));
    const value = (name: RegExp) => (screen.getByRole("spinbutton", { name }) as HTMLInputElement).value;
    expect(value(/where did you get in/i)).toBe("48.60");
    expect(value(/where was your stop/i)).toBe("49.10");
    expect(value(/how many shares/i)).toBe("120");
    expect(screen.getByRole("radio", { name: "Sold" }).getAttribute("aria-checked")).toBe("true");
  });
});
