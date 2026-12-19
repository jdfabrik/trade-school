// @vitest-environment happy-dom
/**
 * Which screenshot the form hands to the reader.
 *
 * The bug: the form asked storage for each image as it was chosen and applied
 * the answers in whatever order they came back. Choosing chart A and then
 * chart B quickly could leave A's image with the reader while B was the one on
 * screen and saved with the trade — so "read my chart" read the wrong chart.
 *
 * The reader is replaced with a stub that prints the image it was given; its
 * own behaviour is tested in its own file.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import TradeForm from "./TradeForm";
import { getShot, saveShot, type StoredShot } from "@/lib/screenshots";

vi.mock("@/lib/screenshots", () => ({
  saveShot: vi.fn(),
  getShot: vi.fn(),
  shotUrl: vi.fn(async () => null),
  deleteShot: vi.fn(async () => {}),
  ACCEPTED_TYPES: ["image/png"],
  MAX_SHOT_BYTES: 8 * 1024 * 1024,
}));

vi.mock("@/components/ScreenshotReader", () => ({
  default: ({ blob }: { blob: Blob | null }) => (
    <p data-testid="reader-image">{blob ? blob.type : "no image"}</p>
  ),
}));

afterEach(cleanup);

function stored(id: string, type: string): StoredShot {
  return { id, blob: new Blob([id], { type }), type, bytes: 1, savedAt: "2026-01-01" };
}

describe("the reader gets the screenshot that is currently chosen", () => {
  it("ignores a late answer for an image that has since been replaced", async () => {
    const pending = new Map<string, (s: StoredShot) => void>();
    vi.mocked(saveShot).mockResolvedValueOnce("shot-a").mockResolvedValueOnce("shot-b");
    vi.mocked(getShot).mockImplementation(
      (id: string) => new Promise<StoredShot | undefined>((resolve) => pending.set(id, resolve)),
    );

    const user = userEvent.setup();
    render(<TradeForm />);
    const input = screen.getByLabelText(/choose a chart image/i);

    await user.upload(input, new File(["a"], "a.png", { type: "image/png" }));
    await vi.waitFor(() => expect(pending.has("shot-a")).toBe(true));
    await user.upload(
      screen.getByLabelText(/choose a different image/i),
      new File(["b"], "b.png", { type: "image/png" }),
    );
    await vi.waitFor(() => expect(pending.has("shot-b")).toBe(true));

    // B comes back first, then A's slower answer arrives
    await act(async () => pending.get("shot-b")!(stored("shot-b", "image/b")));
    expect(screen.getByTestId("reader-image").textContent).toBe("image/b");
    await act(async () => pending.get("shot-a")!(stored("shot-a", "image/a")));

    expect(screen.getByTestId("reader-image").textContent).toBe("image/b");
  });

  it("drops the image from the reader as soon as the screenshot is removed", async () => {
    vi.mocked(saveShot).mockResolvedValueOnce("shot-c");
    vi.mocked(getShot).mockResolvedValueOnce(stored("shot-c", "image/c"));
    const user = userEvent.setup();
    render(<TradeForm />);
    await user.upload(
      screen.getByLabelText(/choose a chart image/i),
      new File(["c"], "c.png", { type: "image/png" }),
    );
    expect(await screen.findByText("image/c")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /remove this image/i }));
    expect(screen.getByTestId("reader-image").textContent).toBe("no image");
  });
});
