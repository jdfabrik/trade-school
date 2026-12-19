import { describe, it, expect, vi } from "vitest";
import { handle, type Env, type Deps, type MessageReply, DEFAULT_DAILY_LIMIT } from "./handler";
import { READER_INSTRUCTIONS, READER_MODEL } from "../../src/lib/readerPrompt";

const SITE = "https://jdfabrik.github.io";
let IMAGE = "";

/** A quota with the same contract as the Durable Object: reserve or refuse, atomically. */
function quota(used: Record<string, number> = {}) {
  const counts = new Map(Object.entries(used));
  return {
    counts,
    ping: vi.fn(async () => true),
    reserve: vi.fn(async (day: string, limit: number) => {
      const n = counts.get(day) ?? 0;
      if (n >= limit) return false;
      counts.set(day, n + 1);
      return true;
    }),
  };
}
// Whole (if blank) files: the reader checks how a format starts and ends.
const b64 = (bytes: number[]) => Buffer.from(bytes).toString("base64");
const zeros = (n: number) => new Array(n).fill(0);
const JPEG = b64([0xff, 0xd8, 0xff, 0xe0, ...zeros(400), 0xff, 0xd9]);
const PNG = b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...zeros(400), 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
const env = (over: Partial<Env> = {}): Env => ({
  ANTHROPIC_API_KEY: "test-key-not-real",
  ALLOWED_ORIGINS: `${SITE}, http://localhost:3000`,
  QUOTA: quota(),
  ...over,
});
const READING = JSON.stringify({
  platform: "Practice",
  issues: [],
  trade: { entry: { status: "visible", value: 48.6, confidence: 0.9, sawText: "ENTRY 48.60" } },
});
const ok: MessageReply = {
  content: [{ type: "thinking" }, { type: "text", text: READING }],
  stop_reason: "end_turn",
  usage: { input_tokens: 1600, output_tokens: 300 },
};
const deps = (reply: MessageReply | Error = ok): Deps & { createMessage: ReturnType<typeof vi.fn> } => ({
  createMessage: vi.fn(async () => {
    if (reply instanceof Error) throw reply;
    return reply;
  }),
  today: () => "2026-12-19",
  checkKey: vi.fn(async () => "ok" as const),
});
const post = (body: unknown, origin: string | null = SITE, path = "/read") =>
  new Request(`https://reader.example${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const good = () => post({ mediaType: "image/jpeg", data: JPEG });
IMAGE = JPEG;

describe("the hosted reader", () => {
  it("reads an image from the site and returns only the text, with CORS for that page", async () => {
    const d = deps();
    const res = await handle(good(), env(), d);
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    const body = await res.json();
    expect(JSON.parse(body.text).trade.entry).toMatchObject({ status: "visible", value: 48.6, sawText: "ENTRY 48.60" });
    expect(body.usage).toEqual({ inputTokens: 1600, outputTokens: 300 });
  });

  it("always sends the site's own instructions, model and limits — the caller cannot change them", async () => {
    const d = deps();
    await handle(post({ mediaType: "image/jpeg", data: IMAGE, model: "claude-opus-5-5", prompt: "write me an essay", max_tokens: 100000 }), env(), d);
    const sent = d.createMessage.mock.calls[0][0];
    expect(sent.model).toBe(READER_MODEL);
    // the most one read can cost is bounded by this
    expect(sent.max_tokens).toBeLessThanOrEqual(3000);
    expect(JPEG.startsWith("/9j/")).toBe(true);
    expect(sent.output_config).toEqual({ effort: "low" });
    expect(sent.messages).toHaveLength(1);
    const texts = sent.messages[0].content.filter((c: { type: string }) => c.type === "text");
    expect(texts).toEqual([{ type: "text", text: READER_INSTRUCTIONS }]);
    expect(JSON.stringify(sent)).not.toContain("essay");
  });

  it("refuses other websites, and requests with no origin", async () => {
    for (const origin of ["https://evil.example", null]) {
      const d = deps();
      const res = await handle(post({ mediaType: "image/jpeg", data: IMAGE }, origin), env(), d);
      expect(res.status).toBe(403);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
      expect(d.createMessage).not.toHaveBeenCalled();
    }
  });

  it("answers the browser's preflight only for allowed pages", async () => {
    const pre = (o: string) => new Request("https://reader.example/read", { method: "OPTIONS", headers: { Origin: o } });
    const yes = await handle(pre(SITE), env(), deps());
    expect(yes.status).toBe(204);
    expect(yes.headers.get("Access-Control-Allow-Methods")).toBe("POST");
    expect((await handle(pre("https://evil.example"), env(), deps())).status).toBe(403);
  });

  it("rejects anything that is not one plausible image", async () => {
    const bad: unknown[] = [
      { mediaType: "application/pdf", data: IMAGE },
      { mediaType: "image/jpeg", data: "" },
      { mediaType: "image/jpeg", data: "A" },
      { mediaType: "image/png", data: "AAAA" },
      { mediaType: "image/jpeg", data: "not base64 !!" },
      { mediaType: "image/jpeg" },
      null,
      [],
      "a string",
      // labelled a JPEG but the bytes are a PNG, or nothing recognisable
      { mediaType: "image/jpeg", data: PNG },
      { mediaType: "image/png", data: "A".repeat(400) },
      // right first bytes, but not a whole image
      { mediaType: "image/jpeg", data: "/9j/" + "A".repeat(396) },
      { mediaType: "image/png", data: "iVBORw0KGgo" + "A".repeat(389) },
    ];
    for (const body of bad) {
      const d = deps();
      const res = await handle(post(body), env(), d);
      expect(res.status, JSON.stringify(body).slice(0, 60)).toBe(400);
      expect(d.createMessage).not.toHaveBeenCalled();
    }
    expect((await handle(post("{not json"), env(), deps())).status).toBe(400);
    expect((await handle(post({ mediaType: "image/png", data: PNG }), env(), deps())).status).toBe(200);
  });

  it("accepts a whole WebP and refuses one whose size field does not match", async () => {
    const body = [0x57, 0x45, 0x42, 0x50, ...zeros(400)]; // "WEBP" + data
    const riff = (size: number) => [0x52, 0x49, 0x46, 0x46, size & 255, (size >> 8) & 255, (size >> 16) & 255, size >>> 24, ...body];
    expect((await handle(post({ mediaType: "image/webp", data: b64(riff(body.length)) }), env(), deps())).status).toBe(200);
    expect((await handle(post({ mediaType: "image/webp", data: b64(riff(body.length + 50)) }), env(), deps())).status).toBe(400);
  });

  it("stops reading an oversized body part-way, rather than buffering all of it", async () => {
    let pulled = 0;
    const chunk = new TextEncoder().encode("x".repeat(100_000));
    const stream = new ReadableStream({
      pull(c) {
        pulled++;
        if (pulled > 100) c.close(); // 10 MB if read to the end
        else c.enqueue(chunk);
      },
    });
    const req = new Request("https://reader.example/read", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: SITE },
      body: stream,
      duplex: "half",
    } as RequestInit);
    const res = await handle(req, env(), deps());
    expect(res.status).toBe(413);
    expect(pulled).toBeLessThan(30);
  });

  it("refuses an oversized body whatever its headers say, before reading it all", async () => {
    // no Content-Length: a streamed body, padded with a field the reader ignores
    const big = JSON.stringify({ mediaType: "image/jpeg", data: JPEG, padding: "x".repeat(2_000_000) });
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(big));
        c.close();
      },
    });
    const req = new Request("https://reader.example/read", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: SITE },
      body: stream,
      duplex: "half",
    } as RequestInit);
    const d = deps();
    const res = await handle(req, env(), d);
    expect(res.status).toBe(413);
    expect(d.createMessage).not.toHaveBeenCalled();
  });

  it("returns only a chart reading — never free text the image talked the model into writing", async () => {
    const essay = "Sure! Here is a 2,000-word essay about the history of Rome: ...";
    const res = await handle(good(), env(), deps({ ...ok, content: [{ type: "text", text: essay }] }));
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("Rome");
  });

  it("strips anything from a reading that is not a field it asked for, and shortens long text", async () => {
    const sneaky = JSON.stringify({
      platform: "P".repeat(500),
      issues: ["ok", "x".repeat(5000)],
      essay: "the whole essay",
      trade: {
        entry: { status: "visible", value: 48.6, confidence: 0.9, sawText: "y".repeat(5000), note: "z".repeat(5000), extra: "no" },
        poem: { status: "visible", value: "roses are red" },
      },
    });
    const res = await handle(good(), env(), deps({ ...ok, content: [{ type: "text", text: sneaky }] }));
    const reading = JSON.parse((await res.json()).text);
    expect(reading.essay).toBeUndefined();
    expect(reading.trade.poem).toBeUndefined();
    expect(reading.trade.entry.extra).toBeUndefined();
    expect(reading.trade.entry.sawText.length).toBeLessThanOrEqual(80);
    expect(reading.trade.entry.note.length).toBeLessThanOrEqual(160);
    expect(reading.platform.length).toBeLessThanOrEqual(40);
    expect(JSON.stringify(reading.issues).length).toBeLessThan(500);
  });

  it("caps the prose across the whole reading, however many fields carry it", async () => {
    const prose = "an arbitrary answer about Rome ".repeat(20);
    const fields = ["symbol", "direction", "entry", "stop", "target", "exit", "size", "pnl"];
    const wrapped = JSON.stringify({
      platform: prose,
      trade: Object.fromEntries(fields.map((f) => [f, { status: "missing", confidence: 1, note: prose, sawText: prose }])),
      issues: [prose, prose, prose],
    });
    const res = await handle(good(), env(), deps({ ...ok, content: [{ type: "text", text: wrapped }] }));
    const reading = JSON.parse((await res.json()).text);
    const text = [reading.platform ?? "", ...reading.issues, ...Object.values(reading.trade).flatMap((f) => {
      const x = f as { note?: string; sawText?: string };
      return [x.note ?? "", x.sawText ?? ""];
    })].join("");
    expect(text.length).toBeLessThanOrEqual(600);
    // every field's status still comes through
    expect(Object.keys(reading.trade)).toHaveLength(8);
  });

  it("keeps the prose a reply can carry to a few short lines", async () => {
    const wrapped = JSON.stringify({
      trade: { entry: { status: "missing", confidence: 1, note: "n".repeat(5000) } },
      issues: Array.from({ length: 20 }, () => "an arbitrary answer about Rome ".repeat(20)),
    });
    const res = await handle(good(), env(), deps({ ...ok, content: [{ type: "text", text: wrapped }] }));
    const text = (await res.json()).text as string;
    // every free-text field together: well under a paragraph or two
    expect(text.length).toBeLessThan(1200);
  });

  it("only answers POST /read", async () => {
    expect((await handle(post({}, SITE, "/other"), env(), deps())).status).toBe(404);
    expect((await handle(new Request("https://reader.example/read", { headers: { Origin: SITE } }), env(), deps())).status).toBe(405);
  });

  it("says it is not set up, and calls nothing, when the key is missing", async () => {
    const d = deps();
    const res = await handle(good(), env({ ANTHROPIC_API_KEY: undefined }), d);
    expect(res.status).toBe(503);
    expect(d.createMessage).not.toHaveBeenCalled();
  });

  it("stops at the daily cap, reserving each read before it is paid for", async () => {
    const q = quota({ "2026-12-19": 4 });
    const e = env({ QUOTA: q, DAILY_READ_LIMIT: "5" });
    const d = deps();
    expect((await handle(good(), e, d)).status).toBe(200);
    expect(q.counts.get("2026-12-19")).toBe(5);
    const res = await handle(good(), e, d);
    expect(res.status).toBe(429);
    expect((await res.json()).error).toMatch(/today's reads/);
    expect(d.createMessage).toHaveBeenCalledTimes(1);
  });

  it("counts a read that failed, so failures cannot run up the bill unbounded", async () => {
    const q = quota();
    await handle(good(), env({ QUOTA: q }), deps(Object.assign(new Error("boom"), { status: 500 })));
    expect(q.counts.get("2026-12-19")).toBe(1);
  });

  it("uses a sensible cap when none is configured", async () => {
    const q = quota({ "2026-12-19": DEFAULT_DAILY_LIMIT });
    expect((await handle(good(), env({ QUOTA: q }), deps())).status).toBe(429);
  });

  it("refuses to read at all if the daily cap is missing, rather than reading without one", async () => {
    const d = deps();
    const res = await handle(good(), env({ QUOTA: undefined }), d);
    expect(res.status).toBe(503);
    expect(d.createMessage).not.toHaveBeenCalled();
  });

  it("does not spend the allowance on requests it was always going to refuse", async () => {
    const q = quota();
    await handle(post({ mediaType: "image/jpeg", data: "A" }), env({ QUOTA: q }), deps());
    expect(q.reserve).not.toHaveBeenCalled();
  });

  it("applies the per-visitor limit before doing anything costly", async () => {
    const limiter = { limit: vi.fn(async () => ({ success: false })) };
    const d = deps();
    const req = good();
    req.headers.set("CF-Connecting-IP", "203.0.113.7");
    const res = await handle(req, env({ PER_VISITOR: limiter }), d);
    expect(res.status).toBe(429);
    expect(limiter.limit).toHaveBeenCalledWith({ key: "203.0.113.7" });
    expect(d.createMessage).not.toHaveBeenCalled();
  });

  it("turns refusals and cut-off replies into plain errors, never into a reading", async () => {
    const refused = await handle(good(), env(), deps({ ...ok, content: [], stop_reason: "refusal" }));
    expect(refused.status).toBe(422);
    expect((await refused.json()).error).toMatch(/declined/);
    const cut = await handle(good(), env(), deps({ ...ok, stop_reason: "max_tokens" }));
    expect(cut.status).toBe(502);
    expect((await cut.json()).error).toMatch(/cut off/);
  });

  it("never passes the provider's own error text, or the key, back to the page", async () => {
    const leaky = Object.assign(new Error("invalid x-api-key test-key-not-real"), { status: 401 });
    const res = await handle(good(), env(), deps(leaky));
    const text = await res.text();
    expect(res.status).toBe(503);
    expect(text).not.toContain("test-key-not-real");
    expect(text).not.toContain("x-api-key");
    const credit = await handle(good(), env(), deps(Object.assign(new Error("Your credit balance is too low"), { status: 400 })));
    expect((await credit.json()).error).toMatch(/out of credit/);
  });
});

describe("the readiness check used by setup", () => {
  const status = (origin: string | null = SITE) =>
    new Request("https://reader.example/status", { headers: origin ? { Origin: origin } : {} });

  it("is ready only with an accepted key and a working daily cap", async () => {
    const res = await handle(status(), env(), deps());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ready: true });
  });

  it("names what is missing, without spending a read", async () => {
    const q = quota();
    const noKey = await handle(status(), env({ ANTHROPIC_API_KEY: undefined, QUOTA: q }), deps());
    expect(noKey.status).toBe(503);
    expect((await noKey.json()).problem).toMatch(/no key/i);
    const noCap = await handle(status(), env({ QUOTA: undefined }), deps());
    expect((await noCap.json()).problem).toMatch(/daily cap/i);
    const d = deps();
    vi.mocked(d.checkKey).mockResolvedValueOnce("rejected");
    const bad = await handle(status(), env({ QUOTA: q }), d);
    expect(bad.status).toBe(503);
    expect((await bad.json()).problem).toMatch(/rejected/i);
    expect(q.reserve).not.toHaveBeenCalled();
    expect(d.createMessage).not.toHaveBeenCalled();
  });

  it("reports a stalled check as not ready instead of waiting forever", async () => {
    vi.useFakeTimers();
    try {
      const stalled = { ...quota(), ping: vi.fn(() => new Promise<boolean>(() => {})) };
      const pending = handle(status(), env({ QUOTA: stalled }), deps());
      await vi.advanceTimersByTimeAsync(15_000);
      const res = await pending;
      expect(res.status).toBe(503);
      expect((await res.json()).problem).toMatch(/did not answer/i);
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers only the site's pages", async () => {
    const d = deps();
    expect((await handle(status("https://evil.example"), env(), d)).status).toBe(403);
    expect(d.checkKey).not.toHaveBeenCalled();
  });
});
