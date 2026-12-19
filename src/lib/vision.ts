/**
 * Reading a trade off a screenshot with a vision model, using the trader's own
 * API key.
 *
 * WHY THIS EXISTS: in-browser character recognition was measured against
 * realistic platform screenshots and extracted nothing usable from any of them —
 * and before it was made cautious, it returned confidently wrong prices. A model
 * that can actually look at the image is the only way to do what this feature
 * claims.
 *
 * WHAT IT COSTS THE TRADER'S PRIVACY: the image goes to whichever provider they
 * choose, using their own key. That is a real change from "nothing leaves your
 * device", so it is opt-in, per-image, and never automatic. Trade School has no
 * server in the middle and never sees the image or the key.
 *
 * KEEPING IT CHEAP, which is a design constraint rather than an afterthought:
 *   - the image is downscaled before sending, because vision billing follows
 *     pixels and a 1600px chart reads as well as a 3000px one
 *   - the default model is the cheapest one that can do this
 *   - one call per image, only when the trader clicks
 *   - results are cached against the image so re-grading never pays twice
 *   - the estimated cost is shown before the call, not after
 */
import {
  blankTrade,
  type Extraction,
  type ExtractedTrade,
  type FieldStatus,
  type Observation,
} from "./extraction";
import { READER_INSTRUCTIONS, READER_MODEL } from "./readerPrompt";

export type ProviderId = "openai" | "anthropic";
/** Who reads the screenshot: a provider on the trader's own key, or the site's reader. */
export type ReaderId = ProviderId | "site";

/**
 * The site's own reader (reader/ in this repo), if this build was given one.
 * Read at call time, not import time, so a build without it simply never offers it.
 */
export function hostedReaderUrl(): string {
  return (process.env.NEXT_PUBLIC_READER_URL ?? "").trim().replace(/\/+$/, "");
}
export const hostedReaderAvailable = (): boolean => hostedReaderUrl() !== "";

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  /** The cheapest model of theirs that reads a chart reliably enough to try. */
  model: string;
  /** Where the trader gets a key. */
  keyUrl: string;
  /** USD per million tokens, for the estimate. */
  price: { input: number; output: number };
  keyLooksLike: RegExp;
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  openai: {
    id: "openai",
    label: "OpenAI",
    // gpt-5-mini was shut down on 11 Dec 2026; this is OpenAI's named replacement.
    model: "gpt-6.1-terra",
    keyUrl: "https://platform.openai.com/api-keys",
    price: { input: 1, output: 5 },
    keyLooksLike: /^sk-[A-Za-z0-9_-]{20,}$/,
  },
  anthropic: {
    id: "anthropic",
    label: "Anthropic",
    model: READER_MODEL,
    keyUrl: "https://console.anthropic.com/settings/keys",
    // Up to 100K-token prompts, which a downscaled chart always is.
    price: { input: 0.1, output: 0.5 },
    keyLooksLike: /^sk-ant-[A-Za-z0-9_-]{20,}$/,
  },
};

/** Longest edge sent to the model. Bigger costs more and reads no better. */
export const MAX_EDGE = 1600;

/* ------------------------------- the key --------------------------------- */

/**
 * Held in memory for this tab only, never written to storage.
 *
 * Browser storage is readable by any script that ends up on the page, and an
 * API key is a spending credential. Losing it on reload is the correct trade.
 */
let apiKey: string | null = null;
let keyProvider: ProviderId | null = null;

export function setKey(provider: ProviderId, key: string): void {
  apiKey = key.trim() || null;
  keyProvider = apiKey ? provider : null;
}

export function clearKey(): void {
  apiKey = null;
  keyProvider = null;
}

export function hasKey(provider: ProviderId): boolean {
  return apiKey !== null && keyProvider === provider;
}

/* ----------------------------- the image --------------------------------- */

export interface PreparedImage {
  dataUrl: string;
  base64: string;
  mediaType: string;
  width: number;
  height: number;
  bytes: number;
  /** Rough token cost of an image this size, for the estimate. */
  estimatedTokens: number;
}

/**
 * Downscale and re-encode before sending.
 *
 * Re-encoding also drops whatever metadata the original carried — camera, phone,
 * location — which has no business being sent anywhere.
 */
export async function prepareImage(blob: Blob): Promise<PreparedImage> {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser would not give us a canvas to resize with.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  // PNG, because chart text survives it and JPEG artefacts around thin glyphs
  // are exactly what makes a price hard to read.
  const dataUrl = canvas.toDataURL("image/png");
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);

  return {
    dataUrl,
    base64,
    mediaType: "image/png",
    width,
    height,
    bytes: Math.round((base64.length * 3) / 4),
    // both providers bill images at roughly (w*h)/750 tokens
    estimatedTokens: Math.ceil((width * height) / 750),
  };
}

/** Pennies, rounded up, so nobody is surprised by the bill. */
export function estimateCents(provider: ProviderInfo, image: PreparedImage): number {
  const inputTokens = image.estimatedTokens + 700; // prompt and schema
  const outputTokens = 700;
  const dollars =
    (inputTokens / 1_000_000) * provider.price.input +
    (outputTokens / 1_000_000) * provider.price.output;
  return Math.max(0.01, Math.ceil(dollars * 100 * 100) / 100);
}

/* ------------------------------ the prompt -------------------------------- */

// The same words the hosted reader sends, so both paths read a chart the same way.
const INSTRUCTIONS = READER_INSTRUCTIONS;

/* ------------------------------ the calls --------------------------------- */

/** The site's reader: no key in the page; the image goes to the reader, which asks Claude. */
async function callSite(image: PreparedImage, signal?: AbortSignal) {
  let res: Response;
  try {
    res = await fetch(`${hostedReaderUrl()}/read`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mediaType: image.mediaType, data: image.base64 }),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error("Could not reach the reader. Check your connection and try again.");
  }
  let json: { text?: unknown; usage?: { inputTokens?: number; outputTokens?: number }; error?: unknown } = {};
  try {
    json = await res.json();
  } catch {
    // fall through to the status-based message
  }
  if (!res.ok) {
    throw new Error(
      typeof json.error === "string" && json.error
        ? json.error
        : `The reader could not answer (${res.status}). Try again in a moment.`,
    );
  }
  return {
    text: typeof json.text === "string" ? json.text : "",
    usage: { inputTokens: json.usage?.inputTokens ?? 0, outputTokens: json.usage?.outputTokens ?? 0 },
  };
}

async function callOpenAI(key: string, model: string, image: PreparedImage, signal?: AbortSignal) {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: INSTRUCTIONS },
            { type: "image_url", image_url: { url: image.dataUrl, detail: "high" } },
          ],
        },
      ],
      response_format: { type: "json_object" },
      // Reasoning shares this limit with the answer; 1,500 could be spent before any JSON.
      max_completion_tokens: 8000,
    }),
  });
  if (!res.ok) throw new Error(await describeHttpError(res, "OpenAI"));
  const json = await res.json();
  const choice = json.choices?.[0];
  if (choice?.message?.refusal) {
    throw new Error("OpenAI's model declined to read this image. Nothing was extracted — fill the trade in by hand.");
  }
  if (choice?.finish_reason === "length") {
    throw new Error("The reply was cut off before it finished, so none of it was used. Try again.");
  }
  return {
    text: choice?.message?.content ?? "",
    usage: {
      inputTokens: json.usage?.prompt_tokens ?? 0,
      outputTokens: json.usage?.completion_tokens ?? 0,
    },
  };
}

/**
 * Haiku 5.5 thinks before it answers, so the reply can begin with thinking
 * blocks, and that thinking shares the token limit with the JSON. Effort is set
 * low (reading printed numbers needs little reasoning) and the limit leaves room
 * for both. A refusal comes back as a normal 200, so it is checked before the
 * content is read. The SDK is loaded only when a trader actually asks for a read.
 */
async function callAnthropic(key: string, model: string, image: PreparedImage, signal?: AbortSignal) {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  // The key is the trader's own, typed into this tab; there is no server to hide it on.
  // baseURL is pinned so no build-time setting can send a trader's key anywhere else.
  const client = new Anthropic({
    apiKey: key,
    authToken: null,
    baseURL: "https://api.anthropic.com",
    dangerouslyAllowBrowser: true,
    maxRetries: 1,
    timeout: READ_TIMEOUT_MS,
  });
  let msg;
  try {
    msg = await client.messages.create({
      model,
      max_tokens: 8000,
      output_config: { effort: "low" },
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: {
                type: "base64",
                media_type: image.mediaType as "image/jpeg" | "image/png" | "image/webp" | "image/gif",
                data: image.base64,
              },
            },
            { type: "text", text: INSTRUCTIONS },
          ],
        },
      ],
    }, { signal });
  } catch (error) {
    if (error instanceof Anthropic.APIUserAbortError) throw error;
    throw new Error(describeAnthropicError(error, Anthropic));
  }
  if (msg.stop_reason === "refusal") {
    throw new Error(
      "Anthropic's model declined to read this image. Nothing was extracted — fill the trade in by hand.",
    );
  }
  if (msg.stop_reason === "max_tokens") {
    throw new Error("The reply was cut off before it finished, so none of it was used. Try again.");
  }
  return {
    text: msg.content.map((b) => (b.type === "text" ? b.text : "")).join(""),
    usage: { inputTokens: msg.usage.input_tokens, outputTokens: msg.usage.output_tokens },
  };
}

function describeAnthropicError(
  error: unknown,
  Anthropic: typeof import("@anthropic-ai/sdk").default,
): string {
  const detail = error instanceof Error ? error.message : "";
  if (error instanceof Anthropic.AuthenticationError)
    return "Anthropic rejected that key. Check you pasted all of it.";
  if (error instanceof Anthropic.RateLimitError)
    return `Anthropic says you are over your rate limit. Wait a minute and try again.`;
  if (error instanceof Anthropic.APIConnectionError)
    return "Could not reach Anthropic. Check your connection, or whether something is blocking the request.";
  if (error instanceof Anthropic.APIError) {
    if (/credit balance/i.test(detail))
      return "Your Anthropic account is out of credit. Add some under Billing in the Anthropic Console.";
    if ((error.status ?? 0) >= 500) return "Anthropic had a server problem. Try again in a moment.";
    return `Anthropic refused the request (${error.status}). ${detail}`.trim();
  }
  return `Anthropic could not be asked. ${detail}`.trim();
}

async function describeHttpError(res: Response, label: string): Promise<string> {
  let detail = "";
  try {
    const body = await res.json();
    detail = body?.error?.message ?? "";
  } catch {
    /* some errors are not JSON */
  }
  if (res.status === 401) return `${label} rejected that key. Check you pasted all of it.`;
  if (res.status === 429)
    return `${label} says you are over your rate limit or out of credit. ${detail}`.trim();
  if (res.status >= 500) return `${label} had a server problem. Try again in a moment.`;
  return `${label} refused the request (${res.status}). ${detail}`.trim();
}

/* ------------------------------ validation -------------------------------- */

const STATUSES: FieldStatus[] = ["visible", "inferred", "missing", "unreadable"];

/**
 * Parse the model's JSON defensively.
 *
 * Everything here treats the response as hostile: a missing status becomes
 * "unreadable" rather than "visible", a value that will not parse as a number is
 * dropped, and confidence is clamped. A model that returns nonsense should
 * produce an empty extraction, never a confident wrong one.
 */
function readObservation<T>(raw: unknown, coerce: (v: unknown) => T | null): Observation<T> {
  if (!raw || typeof raw !== "object") return { status: "missing", confidence: 0 };
  const o = raw as Record<string, unknown>;

  const status = STATUSES.includes(o.status as FieldStatus)
    ? (o.status as FieldStatus)
    : "unreadable";

  const value = coerce(o.value);
  const confidence =
    typeof o.confidence === "number" && Number.isFinite(o.confidence)
      ? Math.min(1, Math.max(0, o.confidence))
      : 0;

  // A status of visible with nothing readable in it is not visible.
  const finalStatus: FieldStatus =
    (status === "visible" || status === "inferred") && value === null ? "unreadable" : status;

  // Models send this either as {x,y,w,h} or as [x,y,w,h], whatever the prompt
  // asked for. Measured: every region on the fixture screenshots came back as
  // an array and was silently thrown away, which is why none of them ever
  // reached the screen.
  const region = (() => {
    if (!o.region || typeof o.region !== "object") return undefined;
    const r = o.region as Record<string, unknown>;
    const nums = Array.isArray(o.region)
      ? o.region.slice(0, 4).map(Number)
      : ["x", "y", "w", "h"].map((k) => Number(r[k]));
    return nums.length === 4 && nums.every((n) => Number.isFinite(n) && n >= -0.1 && n <= 1.1)
      ? { x: nums[0], y: nums[1], w: nums[2], h: nums[3] }
      : undefined;
  })();

  return {
    status: finalStatus,
    ...(value !== null && (finalStatus === "visible" || finalStatus === "inferred")
      ? { value }
      : {}),
    confidence,
    ...(region ? { region } : {}),
    ...(typeof o.sawText === "string" && o.sawText ? { sawText: o.sawText.slice(0, 120) } : {}),
    ...(typeof o.note === "string" && o.note ? { note: o.note.slice(0, 300) } : {}),
  };
}

/**
 * One number, written the way a trading screen writes it: an optional sign or
 * accounting brackets, an optional currency mark, digits with optional thousands
 * separators, an optional decimal part, an optional currency code. Anything else
 * is refused rather than reshaped — stripping characters once turned "1e3" into
 * 13 and "($125.00)" into +125, both still marked as read off the screen.
 */
const NUMBER_SHAPE =
  /^(\()?\s*([+-])?\s*(?:[$€£¥])?\s*(\d{1,3}(?:,\d{3})+|\d+)?(\.\d+)?\s*(?:[A-Za-z]{3})?\s*(\))?$/;
const asNumber = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const m = NUMBER_SHAPE.exec(v.trim());
  if (!m) return null;
  const [, open, sign, whole, frac, close] = m;
  if (!whole && !frac) return null;
  if (Boolean(open) !== Boolean(close)) return null;
  if (open && sign) return null;
  const n = Number(`${(whole ?? "0").replace(/,/g, "")}${frac ?? ""}`);
  if (!Number.isFinite(n)) return null;
  return open || sign === "-" ? -n : n;
};
const asText = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, 24) : null;
const asDirection = (v: unknown): "long" | "short" | null => {
  const s = String(v ?? "").toLowerCase();
  if (["long", "buy", "bought"].includes(s)) return "long";
  if (["short", "sell", "sold"].includes(s)) return "short";
  return null;
};

export function parseExtraction(text: string): {
  trade: ExtractedTrade;
  issues: string[];
  platform?: string;
} {
  let json: Record<string, unknown>;
  try {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    json = JSON.parse(start >= 0 ? text.slice(start, end + 1) : text);
  } catch {
    return {
      trade: blankTrade(),
      issues: ["The reply could not be read as a result. Nothing was extracted."],
    };
  }

  const raw = (json.trade ?? {}) as Record<string, unknown>;
  const trade: ExtractedTrade = {
    symbol: readObservation(raw.symbol, asText),
    direction: readObservation(raw.direction, asDirection),
    entry: readObservation(raw.entry, asNumber),
    stop: readObservation(raw.stop, asNumber),
    target: readObservation(raw.target, asNumber),
    exit: readObservation(raw.exit, asNumber),
    size: readObservation(raw.size, asNumber),
    pnl: readObservation(raw.pnl, asNumber),
  };

  const issues = Array.isArray(json.issues)
    ? json.issues.filter((i): i is string => typeof i === "string").slice(0, 8)
    : [];

  /*
   * Refuse a direction that was only worked out from where the stop sits.
   *
   * Measured on the fixture screenshots: on all three images where the platform
   * did not print BUY/SELL, the model still returned a direction, reasoning in
   * its own note that the stop was below the entry.
   *
   * That cannot be allowed through. The grader asks, as one of its checks,
   * whether the stop is on the right side of the entry. If direction is derived
   * from that same comparison the check can never fail — so a trader who sold
   * short and left the stop below the entry, which is a genuinely expensive
   * mistake, would be told the stop was fine. Better to have no direction and
   * ask them: it is one tap on the form.
   */
  if (
    trade.direction.status === "inferred" &&
    typeof trade.entry.value === "number" &&
    typeof trade.stop.value === "number"
  ) {
    trade.direction = {
      status: "missing",
      confidence: 0,
      note: "It worked this out from the stop being on one side of the entry, which is the same thing the grade checks. Tell it yourself below.",
    };
    issues.push("Bought or sold was not printed on the image, so it has been left for you to answer.");
  }

  return {
    trade,
    issues: issues.slice(0, 8),
    ...(typeof json.platform === "string" && json.platform ? { platform: json.platform } : {}),
  };
}

/* -------------------------------- the run --------------------------------- */

/** Cache by image, so re-reading the same screenshot never bills twice. */
const cache = new Map<string, Extraction>();

/**
 * A digest of the whole image. A key built from its size and first few bytes
 * once let two different screenshots share one reading.
 */
export async function cacheKey(provider: ReaderId, image: PreparedImage): Promise<string> {
  const bytes = new TextEncoder().encode(image.base64);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(digest, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${provider}:${hex}`;
}

/** The site's reader, described like a provider for the estimate and the result. */
export const SITE_READER: ProviderInfo = {
  id: "anthropic",
  label: "Trade School's reader",
  model: READER_MODEL,
  keyUrl: "",
  price: { input: 0.1, output: 0.5 },
  keyLooksLike: /^$/,
};

/** A read that has not answered in this long is stopped and reported. */
export const READ_TIMEOUT_MS = 60_000;

export async function readTradeFromImage(
  provider: ReaderId,
  image: PreparedImage,
  options: { signal?: AbortSignal; fresh?: boolean } = {},
): Promise<Extraction> {
  if (provider === "site") {
    if (!hostedReaderAvailable()) throw new Error("This copy of the site has no reader of its own. Use your own API key.");
  } else if (!hasKey(provider)) {
    throw new Error("Add your API key first — it stays in this tab and is never stored.");
  }
  const info = provider === "site" ? SITE_READER : PROVIDERS[provider];
  const key = await cacheKey(provider, image);
  // "Read it again" asks afresh: replaying a wrong reading would make retrying pointless.
  const hit = options.fresh ? undefined : cache.get(key);
  if (hit) return hit;

  const timeout = AbortSignal.timeout(READ_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  let reply: { text: string; usage: { inputTokens: number; outputTokens: number } };
  try {
    signal.throwIfAborted();
    reply =
      provider === "site"
        ? await callSite(image, signal)
        : provider === "openai"
          ? await callOpenAI(apiKey as string, info.model, image, signal)
          : await callAnthropic(apiKey as string, info.model, image, signal);
  } catch (error) {
    if (options.signal?.aborted) throw new Error("Stopped. Nothing from this read was used.");
    if (timeout.aborted) {
      throw new Error(`${info.label} did not answer within ${READ_TIMEOUT_MS / 1000} seconds, so the read was stopped. Try again.`);
    }
    throw error;
  }
  const { text, usage } = reply;

  const parsed = parseExtraction(text);
  const dollars =
    (usage.inputTokens / 1_000_000) * info.price.input +
    (usage.outputTokens / 1_000_000) * info.price.output;

  const extraction: Extraction = {
    ...parsed,
    provider: info.label,
    model: info.model,
    usage: { ...usage, estimatedCents: Math.round(dollars * 10_000) / 100 },
  };
  // Only a reading that produced something is kept. Caching a failure would make
  // "Read it again" replay it forever without asking.
  const readSomething = Object.values(parsed.trade).some((o) => o.value !== undefined);
  if (readSomething) cache.set(key, extraction);
  return extraction;
}
