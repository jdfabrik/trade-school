// @vitest-environment happy-dom
/**
 * The screenshot reader, as a trader uses it. The provider is never called:
 * reading and image preparation are replaced, and everything else is real.
 * Canvas resizing (prepareImage) is driven in a real browser separately.
 */
import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const prepared = new Map<Blob, { tag: string }>();
vi.mock("@/lib/vision", async (orig) => {
  const real = await orig<typeof import("@/lib/vision")>();
  return {
    ...real,
    prepareImage: vi.fn(async (b: Blob) => {
      const tag = await b.text();
      const img = { tag, dataUrl: "data:image/jpeg;base64,AA", base64: "AA" + tag, mediaType: "image/jpeg", width: 900, height: 480, bytes: tag.length, estimatedTokens: 600 };
      prepared.set(b, img);
      return img;
    }),
    readTradeFromImage: vi.fn(),
  };
});

import ScreenshotReader from "./ScreenshotReader";
import { readTradeFromImage, prepareImage, clearKey } from "@/lib/vision";

const read = vi.mocked(readTradeFromImage);
const prep = vi.mocked(prepareImage);

const obs = (value: number | string, sawText: string) => ({ status: "visible" as const, value, confidence: 0.95, sawText });
const missing = { status: "missing" as const, confidence: 1 };
const extraction = (entry: number) => ({
  trade: { symbol: obs("ABC", "ABC"), direction: missing, entry: obs(entry, `ENTRY ${entry}`), stop: missing, target: missing, exit: missing, size: missing, pnl: missing },
  issues: [],
  provider: "OpenAI",
  model: "gpt-6.1-terra",
  usage: { inputTokens: 1, outputTokens: 1, estimatedCents: 0.1 },
}) as unknown as Awaited<ReturnType<typeof readTradeFromImage>>;

const blobA = new Blob(["A"], { type: "image/png" });
const blobB = new Blob(["B"], { type: "image/png" });

async function openWithKey(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Set this up" }));
  await user.type(document.querySelector('input[type="password"]') as HTMLInputElement, "sk-test" + "k".repeat(40));
}

beforeEach(() => {
  read.mockReset();
  prep.mockClear();
});
afterEach(() => {
  cleanup();
  clearKey();
});

describe("the screenshot reader", () => {
  it("shows what a read will cost before anything is sent", async () => {
    const user = userEvent.setup();
    render(<ScreenshotReader blob={blobA} onUse={() => {}} />);
    await openWithKey(user);
    expect(await screen.findByText(/per read/i)).toBeTruthy();
    expect(read).not.toHaveBeenCalled();
  });

  it("reads the new screenshot after the picture is replaced, and drops the old result", async () => {
    const user = userEvent.setup();
    read.mockResolvedValueOnce(extraction(48.6));
    const { rerender } = render(<ScreenshotReader blob={blobA} onUse={() => {}} />);
    await openWithKey(user);
    await user.click(screen.getByRole("button", { name: /read my screenshot/i }));
    expect(await screen.findByText(/check what it read/i)).toBeTruthy();

    rerender(<ScreenshotReader blob={blobB} onUse={() => {}} />);
    expect(screen.queryByText(/check what it read/i)).toBeNull();

    read.mockResolvedValueOnce(extraction(12.3));
    await user.click(await screen.findByRole("button", { name: /read my screenshot/i }));
    await screen.findByText(/check what it read/i);
    const sent = read.mock.calls.at(-1)![1] as unknown as { tag: string };
    expect(sent.tag).toBe("B");
  });

  it("never shows a result that arrives for a picture that has since been replaced", async () => {
    const user = userEvent.setup();
    let resolve!: (v: Awaited<ReturnType<typeof readTradeFromImage>>) => void;
    read.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    const { rerender } = render(<ScreenshotReader blob={blobA} onUse={() => {}} />);
    await openWithKey(user);
    await user.click(screen.getByRole("button", { name: /read my screenshot/i }));
    rerender(<ScreenshotReader blob={blobB} onUse={() => {}} />);
    await act(async () => resolve(extraction(48.6)));
    expect(screen.queryByText(/check what it read/i)).toBeNull();
  });

  it("lets the trader stop a read that is taking too long", async () => {
    const user = userEvent.setup();
    read.mockImplementationOnce(
      (_p, _i, opts) =>
        new Promise((_r, reject) =>
          opts?.signal?.addEventListener("abort", () => reject(new Error("Stopped. Nothing from this read was used."))),
        ),
    );
    render(<ScreenshotReader blob={blobA} onUse={() => {}} />);
    await openWithKey(user);
    await user.click(screen.getByRole("button", { name: /read my screenshot/i }));
    await user.click(await screen.findByRole("button", { name: /^stop$/i }));
    expect(await screen.findByText(/stopped/i)).toBeTruthy();
    expect((screen.getByRole("button", { name: /read my screenshot/i }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("Astra's second-round findings", () => {
  it("does not let a read start before the cost is on screen", async () => {
    const user = userEvent.setup();
    let finishPrep!: () => void;
    prep.mockImplementationOnce(
      (b: Blob) =>
        new Promise((r) => {
          finishPrep = () => r({ tag: "A", dataUrl: "data:,", base64: "AA", mediaType: "image/jpeg", width: 900, height: 480, bytes: 1, estimatedTokens: 600 } as never);
          void b;
        }),
    );
    render(<ScreenshotReader blob={blobA} onUse={() => {}} />);
    await openWithKey(user);
    const button = screen.getByRole("button", { name: /read my screenshot/i }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.queryByText(/per read/i)).toBeNull();
    await act(async () => finishPrep());
    expect(await screen.findByText(/per read/i)).toBeTruthy();
    expect(button.disabled).toBe(false);
    expect(read).not.toHaveBeenCalled();
  });

  it("does not stay stuck on 'Reading…' after the provider is switched mid-read", async () => {
    const user = userEvent.setup();
    read.mockImplementationOnce(
      (_p, _i, opts) => new Promise((_r, reject) => opts?.signal?.addEventListener("abort", () => reject(new Error("Stopped.")))),
    );
    render(<ScreenshotReader blob={blobA} onUse={() => {}} />);
    await openWithKey(user);
    await user.click(screen.getByRole("button", { name: /read my screenshot/i }));
    expect(screen.getByRole("button", { name: /reading/i })).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: /anthropic/i }));
    expect(screen.queryByRole("button", { name: /reading/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^stop$/i })).toBeNull();
  });

  it("'Read it again' really asks again", async () => {
    const user = userEvent.setup();
    read.mockResolvedValue(extraction(48.6));
    render(<ScreenshotReader blob={blobA} onUse={() => {}} />);
    await openWithKey(user);
    await user.click(screen.getByRole("button", { name: /read my screenshot/i }));
    await user.click(await screen.findByRole("button", { name: /read it again/i }));
    expect(read).toHaveBeenCalledTimes(2);
    expect(read.mock.calls[1][2]).toMatchObject({ fresh: true });
  });
});

describe("with the site's own reader", () => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_READER_URL", "https://reader.example"));
  afterEach(() => vi.unstubAllEnvs());

  it("reads in one click, with no key, after saying where the picture goes", async () => {
    const user = userEvent.setup();
    read.mockResolvedValueOnce(extraction(48.6));
    render(<ScreenshotReader blob={blobA} onUse={() => {}} />);
    expect(document.body.textContent).toMatch(/sends this screenshot to Anthropic/i);
    expect(document.querySelector('input[type="password"]')).toBeNull();
    await user.click(screen.getByRole("button", { name: /read my screenshot/i }));
    expect(await screen.findByText(/check what it read/i)).toBeTruthy();
    expect(read.mock.calls[0][0]).toBe("site");
  });

  it("still lets a trader use their own key instead", async () => {
    const user = userEvent.setup();
    render(<ScreenshotReader blob={blobA} onUse={() => {}} />);
    await user.click(screen.getByRole("button", { name: /use your own api key/i }));
    expect(document.querySelector('input[type="password"]')).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: /provider/i })).toBeTruthy();
  });
});

describe("with the site's own reader, the key controls stay out of the way", () => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_READER_URL", "https://reader.example"));
  afterEach(() => vi.unstubAllEnvs());
  it("does not offer to forget a key the trader never gave", async () => {
    const user = userEvent.setup();
    read.mockResolvedValueOnce(extraction(48.6));
    render(<ScreenshotReader blob={blobA} onUse={() => {}} />);
    await user.click(screen.getByRole("button", { name: /read my screenshot/i }));
    await screen.findByText(/check what it read/i);
    expect(screen.queryByRole("button", { name: /forget my key/i })).toBeNull();
  });
});

describe("Astra's third-round finding: a slow preparation cannot swap the pictures", () => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_READER_URL", "https://reader.example"));
  afterEach(() => vi.unstubAllEnvs());

  it("sends picture B after A's slow preparation finishes late", async () => {
    const user = userEvent.setup();
    // every preparation still waiting, per picture — A is prepared more than once
    const pending = new Map<string, (() => void)[]>();
    const finish = (tag: string) => {
      const list = pending.get(tag) ?? [];
      pending.set(tag, []);
      list.forEach((f) => f());
    };
    prep.mockImplementation(
      (b: Blob) =>
        new Promise((resolve) => {
          void b.text().then((tag) =>
            pending.set(tag, [
              ...(pending.get(tag) ?? []),
              () => resolve({ tag, dataUrl: "data:,", base64: "AA" + tag, mediaType: "image/jpeg", width: 900, height: 480, bytes: 1, estimatedTokens: 600 } as never),
            ]),
          );
        }),
    );
    read.mockImplementation(async () => extraction(1));
    const { rerender } = render(<ScreenshotReader blob={blobA} onUse={() => {}} />);
    await user.click(screen.getByRole("button", { name: /read my screenshot/i })); // A starts preparing
    rerender(<ScreenshotReader blob={blobB} onUse={() => {}} />);
    await vi.waitFor(() => expect((pending.get("A") ?? []).length).toBeGreaterThan(0));
    await user.click(await screen.findByRole("button", { name: /read my screenshot/i }));
    await vi.waitFor(() => expect((pending.get("B") ?? []).length).toBeGreaterThan(0));
    await act(async () => finish("B"));
    await act(async () => finish("A"));
    await vi.waitFor(() => expect(read).toHaveBeenCalled());
    for (const call of read.mock.calls) expect((call[1] as unknown as { tag: string }).tag).toBe("B");
    // and a later read still uses B
    read.mockClear();
    await user.click(await screen.findByRole("button", { name: /read it again|read my screenshot/i }));
    await vi.waitFor(() => expect(read).toHaveBeenCalled());
    expect((read.mock.calls[0][1] as unknown as { tag: string }).tag).toBe("B");
    prep.mockReset();
  });
});
