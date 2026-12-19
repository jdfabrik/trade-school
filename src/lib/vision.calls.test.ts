/**
 * The network calls themselves, driven end to end with the network stubbed.
 *
 * Nothing here talks to a real provider. Every response below is shaped like
 * the provider's documented reply, including the parts that break naive code:
 * a reply that starts with a thinking block, a refusal that arrives as HTTP 200,
 * and a reply cut off by the token limit.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readTradeFromImage, setKey, clearKey, PROVIDERS, type PreparedImage } from "./vision";

// A fake key in the right shape; it never leaves the stubbed fetch.
const KEY = "sk-ant-test-" + "x".repeat(40);

let n = 0;
function image(): PreparedImage {
  n += 1; // a fresh image per test, so the per-image cache never answers
  return {
    base64: "AAAA" + String(n).padStart(8, "0"),
    dataUrl: "data:image/jpeg;base64,AAAA",
    mediaType: "image/jpeg",
    width: 1200,
    height: 800,
    bytes: 1000 + n,
  } as PreparedImage;
}

const field = (value: unknown, sawText: string) => ({ status: "visible", value, confidence: 0.95, sawText });
const READING = JSON.stringify({
  platform: "Practice",
  issues: [],
  trade: {
    symbol: field("ABC", "ABC"),
    direction: field("long", "BUY"),
    entry: field(48.6, "ENTRY 48.60"),
    stop: field(47.9, "STOP 47.90"),
    target: field(50, "TP 50.00"),
    exit: { status: "missing", confidence: 1 },
    size: field(100, "100 sh"),
    pnl: { status: "missing", confidence: 1 },
  },
});

type Captured = { url: string; headers: Record<string, string>; body: Record<string, unknown> };
let calls: Captured[] = [];

function reply(status: number, body: unknown) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const headers: Record<string, string> = {};
    req.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
    calls.push({ url: req.url, headers, body: JSON.parse(await req.text()) });
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json", "request-id": "req_test" },
    });
  });
}

const message = (content: unknown[], stop_reason = "end_turn", extra: Record<string, unknown> = {}) => ({
  id: "msg_test",
  type: "message",
  role: "assistant",
  model: "claude-haiku-5-5",
  content,
  stop_reason,
  stop_sequence: null,
  usage: { input_tokens: 1600, output_tokens: 300 },
  ...extra,
});

beforeEach(() => {
  calls = [];
  setKey("anthropic", KEY);
});
afterEach(() => {
  vi.unstubAllGlobals();
  clearKey();
});

describe("reading with Anthropic", () => {
  it("asks the current, cheapest Haiku, with the headers a browser call needs", async () => {
    vi.stubGlobal("fetch", reply(200, message([{ type: "text", text: READING }])));
    await readTradeFromImage("anthropic", image());
    expect(calls).toHaveLength(1);
    const c = calls[0];
    expect(c.url).toBe("https://api.anthropic.com/v1/messages");
    expect(c.body.model).toBe("claude-haiku-5-5");
    // The SDK sends the key as a bearer token; either way it is this key, to this host only.
    expect(c.headers["authorization"] ?? `Bearer ${c.headers["x-api-key"]}`).toBe(`Bearer ${KEY}`);
    // Set by the SDK (2026-10-21 for this release); this request uses nothing that version removed.
    expect(c.headers["anthropic-version"]).toMatch(/^20\d\d-\d\d-\d\d$/);
    expect(c.headers["anthropic-dangerous-direct-browser-access"]).toBe("true");
    const content = (c.body.messages as { content: { type: string; source?: { type: string; media_type: string } }[] }[])[0].content;
    expect(content[0]).toMatchObject({ type: "image", source: { type: "base64", media_type: "image/jpeg" } });
    // Thinking shares the token limit with the answer; a short limit can be spent before any JSON.
    expect(c.body.max_tokens as number).toBeGreaterThanOrEqual(4000);
  });

  it("reads the answer even when the reply starts with a thinking block", async () => {
    vi.stubGlobal(
      "fetch",
      reply(200, message([{ type: "thinking", thinking: "", signature: "sig" }, { type: "text", text: READING }])),
    );
    const out = await readTradeFromImage("anthropic", image());
    expect(out.trade.entry).toMatchObject({ status: "visible", value: 48.6 });
    expect(out.trade.direction).toMatchObject({ status: "visible", value: "long" });
  });

  it("prices the estimate at Haiku 5.5's rates", async () => {
    vi.stubGlobal("fetch", reply(200, message([{ type: "text", text: READING }])));
    const out = await readTradeFromImage("anthropic", image());
    // 1,600 in at $0.10/M + 300 out at $0.50/M = $0.00031
    expect(PROVIDERS.anthropic.price).toEqual({ input: 0.1, output: 0.5 });
    expect(out.usage?.estimatedCents).toBeCloseTo(0.03, 2);
  });

  it("says plainly when the model declines, instead of returning an empty reading", async () => {
    vi.stubGlobal(
      "fetch",
      reply(200, message([], "refusal", { stop_details: { type: "refusal", category: "general_harms", explanation: "x" } })),
    );
    await expect(readTradeFromImage("anthropic", image())).rejects.toThrow(/declined/i);
  });

  it("says the reply was cut off rather than half-reading it", async () => {
    vi.stubGlobal("fetch", reply(200, message([{ type: "text", text: READING.slice(0, 80) }], "max_tokens")));
    await expect(readTradeFromImage("anthropic", image())).rejects.toThrow(/cut off/i);
  });

  it("turns a rejected key into a sentence a trader understands", async () => {
    vi.stubGlobal(
      "fetch",
      reply(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }),
    );
    await expect(readTradeFromImage("anthropic", image())).rejects.toThrow(/rejected that key/i);
  });

  it("says when the account is out of credit", async () => {
    vi.stubGlobal(
      "fetch",
      reply(400, { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } }),
    );
    await expect(readTradeFromImage("anthropic", image())).rejects.toThrow(/credit/i);
  });
});

describe("the key only ever goes to the provider", () => {
  it("sends it to api.anthropic.com even if a base URL is set in the environment", async () => {
    vi.stubEnv("ANTHROPIC_BASE_URL", "https://example.invalid");
    vi.stubGlobal("fetch", reply(200, message([{ type: "text", text: READING }])));
    await readTradeFromImage("anthropic", image());
    vi.unstubAllEnvs();
    expect(new URL(calls[0].url).host).toBe("api.anthropic.com");
  });
});

const OPENAI_KEY = "sk-test" + "y".repeat(40);
const completion = (content: string | null, finish_reason = "stop", extra: Record<string, unknown> = {}) => ({
  id: "c",
  object: "chat.completion",
  choices: [{ index: 0, finish_reason, message: { role: "assistant", content, refusal: null, ...extra } }],
  usage: { prompt_tokens: 1500, completion_tokens: 300 },
});

describe("reading with OpenAI", () => {
  beforeEach(() => setKey("openai", OPENAI_KEY));

  it("does not ask for a model OpenAI has shut down", async () => {
    vi.stubGlobal("fetch", reply(200, completion(READING)));
    await readTradeFromImage("openai", image());
    expect(calls[0].body.model).not.toBe("gpt-5-mini");
    expect(calls[0].body.model).toBe("gpt-6.1-terra");
    // reasoning shares this limit with the answer
    expect(calls[0].body.max_completion_tokens as number).toBeGreaterThanOrEqual(4000);
  });

  it("says the reply was cut off, and lets the trader try again rather than replaying the failure", async () => {
    const f = reply(200, completion("", "length"));
    vi.stubGlobal("fetch", f);
    const img = image();
    await expect(readTradeFromImage("openai", img)).rejects.toThrow(/cut off/i);
    await expect(readTradeFromImage("openai", img)).rejects.toThrow(/cut off/i);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("says plainly when the model declines", async () => {
    vi.stubGlobal("fetch", reply(200, completion(null, "stop", { refusal: "I can't help with that." })));
    await expect(readTradeFromImage("openai", image())).rejects.toThrow(/declined/i);
  });
});

describe("a failed reading is never cached", () => {
  it("an unreadable reply is billed once but asked again on the next click", async () => {
    const f = reply(200, message([{ type: "text", text: "sorry, no JSON here" }]));
    vi.stubGlobal("fetch", f);
    const img = image();
    const first = await readTradeFromImage("anthropic", img);
    expect(first.issues.join(" ")).toMatch(/could not be read/i);
    await readTradeFromImage("anthropic", img);
    expect(f).toHaveBeenCalledTimes(2);
  });
});

describe("a read can be stopped", () => {
  it("rejects with a plain message when the trader stops it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_i: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_res, rej) => {
            init?.signal?.addEventListener("abort", () => rej(new DOMException("Aborted", "AbortError")));
          }),
      ),
    );
    setKey("openai", OPENAI_KEY);
    const ctl = new AbortController();
    const p = readTradeFromImage("openai", image(), { signal: ctl.signal });
    ctl.abort();
    await expect(p).rejects.toThrow(/stopped/i);
  });
});

describe("the site's own reader (no key needed)", () => {
  beforeEach(() => {
    clearKey();
    vi.stubEnv("NEXT_PUBLIC_READER_URL", "https://reader.example/");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("sends only the image to the site's reader, with no key, and reads the reply", async () => {
    vi.stubGlobal("fetch", reply(200, { text: READING, usage: { inputTokens: 1600, outputTokens: 300 }, model: "claude-haiku-5-5" }));
    const out = await readTradeFromImage("site", image());
    expect(calls[0].url).toBe("https://reader.example/read");
    expect(Object.keys(calls[0].body).sort()).toEqual(["data", "mediaType"]);
    expect(calls[0].headers["authorization"]).toBeUndefined();
    expect(calls[0].headers["x-api-key"]).toBeUndefined();
    expect(out.trade.entry).toMatchObject({ status: "visible", value: 48.6 });
    expect(out.usage?.estimatedCents).toBeCloseTo(0.03, 2);
  });

  it("passes on the reader's own plain message when it says no", async () => {
    vi.stubGlobal("fetch", reply(429, { error: "The free reader has used up today's reads. It resets at midnight UTC — or use your own API key." }));
    await expect(readTradeFromImage("site", image())).rejects.toThrow(/today's reads/);
  });

  it("says so plainly when the reader cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(readTradeFromImage("site", image())).rejects.toThrow(/could not reach/i);
  });

  it("is not offered when the site was built without one", async () => {
    const { hostedReaderAvailable } = await import("./vision");
    vi.stubEnv("NEXT_PUBLIC_READER_URL", "");
    expect(hostedReaderAvailable()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_READER_URL", "https://reader.example");
    expect(hostedReaderAvailable()).toBe(true);
  });
});

describe("the reading cache", () => {
  it("never mistakes two different pictures for one", async () => {
    const f = reply(200, message([{ type: "text", text: READING }]));
    vi.stubGlobal("fetch", f);
    // same size, same byte count, same first 64 characters — different pictures
    const head = "H".repeat(64);
    const a = { ...image(), base64: head + "AAAA", bytes: 500, width: 900, height: 480 };
    const b = { ...a, base64: head + "BBBB" };
    await readTradeFromImage("anthropic", a);
    await readTradeFromImage("anthropic", b);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("does not keep a reading that found nothing usable", async () => {
    const nonsense = JSON.stringify({ issues: [], trade: { entry: { status: "visible", value: "nonsense", confidence: 0.9 } } });
    const f = reply(200, message([{ type: "text", text: nonsense }]));
    vi.stubGlobal("fetch", f);
    const img = image();
    await readTradeFromImage("anthropic", img);
    await readTradeFromImage("anthropic", img);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("asks again when the trader asks for a fresh read", async () => {
    const f = reply(200, message([{ type: "text", text: READING }]));
    vi.stubGlobal("fetch", f);
    const img = image();
    await readTradeFromImage("anthropic", img);
    await readTradeFromImage("anthropic", img); // cached
    await readTradeFromImage("anthropic", img, { fresh: true });
    expect(f).toHaveBeenCalledTimes(2);
  });
});
