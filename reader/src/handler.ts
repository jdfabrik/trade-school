/**
 * Trade School's screenshot reader: the one piece of the site that runs on a
 * server, so traders can have a screenshot read without an API key of their own.
 *
 * What it will do, and nothing else: take one image from the site, send it to
 * Claude with the site's fixed reading instructions, and hand back the reply.
 * The caller cannot change the instructions, the model or the token limit, so it
 * is useless as a free general-purpose AI. It keeps nothing: the image is never
 * stored or logged here.
 *
 * Spending is bounded by: a token limit on every read (so one read costs at most
 * about $0.002), a daily cap on reads that is reserved atomically before each
 * call, a per-visitor burst limit, and — the real backstop — the monthly spend
 * limit set on the Anthropic account itself.
 *
 * What it does NOT stop: a script that fakes the Origin header can use up the
 * day's free reads. That costs at most the daily cap, and the site's own users
 * then see "used up today's reads" until midnight UTC.
 */
import { READER_INSTRUCTIONS, READER_MODEL } from "../../src/lib/readerPrompt";
import { sanitizeReading } from "./sanitize";

/** The daily cap. Backed by one Durable Object, so reserving is atomic. */
export interface Quota {
  reserve(day: string, limit: number): Promise<boolean>;
  /** Proves the counter answers, without spending anything. */
  ping(): Promise<boolean>;
}
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}
export interface Env {
  ANTHROPIC_API_KEY?: string;
  /** Comma-separated origins allowed to call, e.g. https://jdfabrik.github.io */
  ALLOWED_ORIGINS?: string;
  /** Reads allowed per UTC day across everyone. */
  DAILY_READ_LIMIT?: string;
  QUOTA?: Quota;
  PER_VISITOR?: RateLimiter;
}

type MediaType = "image/jpeg" | "image/png" | "image/webp";
export interface MessageRequest {
  model: string;
  max_tokens: number;
  output_config: { effort: "low" };
  messages: {
    role: "user";
    content: (
      | { type: "image"; source: { type: "base64"; media_type: MediaType; data: string } }
      | { type: "text"; text: string }
    )[];
  }[];
}
export interface MessageReply {
  content: { type: string; text?: string }[];
  stop_reason: string | null;
  usage: { input_tokens: number; output_tokens: number };
}
export interface Deps {
  /** Calls Claude. Errors carry the HTTP `status` and `message` of the API. */
  createMessage(request: MessageRequest, signal: AbortSignal): Promise<MessageReply>;
  /** The UTC date, as YYYY-MM-DD. */
  today(): string;
  /** Asks Anthropic whether the key is accepted, using a free call. */
  checkKey(): Promise<"ok" | "rejected" | "unknown">;
}

const MEDIA: readonly MediaType[] = ["image/jpeg", "image/png", "image/webp"];
/** The site sends images shrunk to at most 1568px; this is generous headroom. */
export const MAX_IMAGE_CHARS = 1_800_000;
/** The whole request body, whatever is in it. */
export const MAX_BODY_BYTES = MAX_IMAGE_CHARS + 2_000;
/** The most one read can be billed for in output (thinking included). */
export const MAX_OUTPUT_TOKENS = 3000;
/** The smallest real screenshot is far bigger than this. */
const MIN_IMAGE_CHARS = 400;

/**
 * Each format's opening bytes and how a whole file of it ends. Cheap — only the
 * first and last few bytes are decoded — and enough to refuse a fragment or a
 * label that does not match the bytes before any allowance is spent.
 */
const LOOKS_WHOLE: Record<MediaType, (b64: string) => boolean> = {
  "image/jpeg": (b) => b.startsWith("/9j/") && atob(b.slice(-8)).endsWith("\xFF\xD9"),
  "image/png": (b) =>
    b.startsWith("iVBORw0KGgo") && atob(b.slice(-16)).endsWith("IEND\xAEB`\x82"),
  "image/webp": (b) => {
    const head = atob(b.slice(0, 16));
    if (!head.startsWith("RIFF") || head.slice(8, 12) !== "WEBP") return false;
    const size = head.charCodeAt(4) | (head.charCodeAt(5) << 8) | (head.charCodeAt(6) << 16) | (head.charCodeAt(7) << 24);
    const padding = b.endsWith("==") ? 2 : b.endsWith("=") ? 1 : 0;
    return size + 8 === (b.length / 4) * 3 - padding;
  },
};

/** Reads the body, but stops and refuses as soon as it passes `limit` bytes. */
async function readLimited(req: Request, limit: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}
export const DEFAULT_DAILY_LIMIT = 300;

function allowedOrigin(req: Request, env: Env): string | null {
  const origin = req.headers.get("Origin");
  if (!origin) return null;
  const allowed = (env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  return allowed.includes(origin) ? origin : null;
}

function json(body: unknown, status: number, origin: string | null): Response {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
  if (origin) headers["Access-Control-Allow-Origin"] = origin;
  return new Response(JSON.stringify(body), { status, headers });
}

const fail = (status: number, error: string, origin: string | null) => json({ error }, status, origin);

/** Each readiness step gets this long; a stalled one counts as not ready. */
const CHECK_MS = 8_000;
function within<T>(work: Promise<T>, fallback: T): Promise<T> {
  return Promise.race([
    work.catch(() => fallback),
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), CHECK_MS)),
  ]);
}

/** Why the reader cannot read yet, or null when it can. Spends no reads and no money. */
async function readinessProblem(env: Env, deps: Deps): Promise<string | null> {
  if (!env.ANTHROPIC_API_KEY) return "No key: run `npx wrangler secret put ANTHROPIC_API_KEY` in reader/.";
  if (!env.QUOTA) return "The daily cap's counter is not connected, so the reader refuses every read.";
  if (!(await within(env.QUOTA.ping(), false))) return "The daily cap's counter did not answer.";
  const key = await within(deps.checkKey(), "unknown" as const);
  if (key === "rejected") return "Anthropic rejected the key. Check it was pasted in full.";
  if (key === "unknown") return "Could not reach Anthropic to check the key. Try again in a minute.";
  return null;
}

export async function handle(req: Request, env: Env, deps: Deps): Promise<Response> {
  const origin = allowedOrigin(req, env);
  const url = new URL(req.url);

  if (req.method === "OPTIONS") {
    if (!origin) return new Response(null, { status: 403 });
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "POST",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
        Vary: "Origin",
      },
    });
  }
  if (url.pathname === "/status" && req.method === "GET") {
    if (!origin) return new Response(null, { status: 403 });
    const problem = await readinessProblem(env, deps);
    return json(problem ? { ready: false, problem } : { ready: true }, problem ? 503 : 200, origin);
  }
  if (url.pathname !== "/read") return fail(404, "Not found.", origin);
  if (req.method !== "POST") return fail(405, "Use POST.", origin);
  if (!origin) return fail(403, "This reader only answers Trade School's own pages.", null);
  if (!env.ANTHROPIC_API_KEY) return fail(503, "The free reader is not set up yet. Use your own API key for now.", origin);

  if (env.PER_VISITOR) {
    const visitor = req.headers.get("CF-Connecting-IP") ?? "unknown";
    const { success } = await env.PER_VISITOR.limit({ key: visitor });
    if (!success) return fail(429, "That is a lot of reads in a minute. Wait a minute and try again.", origin);
  }

  const length = Number(req.headers.get("Content-Length") ?? "0");
  if (length > MAX_BODY_BYTES) return fail(413, "That image is too large. The site shrinks it first — reload and try again.", origin);
  const raw = await readLimited(req, MAX_BODY_BYTES);
  if (raw === null) return fail(413, "That image is too large. The site shrinks it first — reload and try again.", origin);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail(400, "The request was not readable.", origin);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail(400, "The request was not readable.", origin);
  }
  const { mediaType, data } = body as { mediaType?: unknown; data?: unknown };
  if (typeof mediaType !== "string" || !MEDIA.includes(mediaType as MediaType)) {
    return fail(400, "Send a JPEG, PNG or WebP screenshot.", origin);
  }
  if (
    typeof data !== "string" ||
    data.length < MIN_IMAGE_CHARS ||
    data.length > MAX_IMAGE_CHARS ||
    data.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(data) ||
    !LOOKS_WHOLE[mediaType as MediaType](data)
  ) {
    return fail(400, "The image did not come through properly. Try again.", origin);
  }

  // Reserved before the call, so a burst of failures still spends the allowance
  // rather than money. Without the counter there is no cap, so no reading.
  if (!env.QUOTA) return fail(503, "The free reader is not set up yet. Use your own API key for now.", origin);
  const limit = Number(env.DAILY_READ_LIMIT) > 0 ? Number(env.DAILY_READ_LIMIT) : DEFAULT_DAILY_LIMIT;
  if (!(await env.QUOTA.reserve(deps.today(), limit))) {
    return fail(429, "The free reader has used up today's reads. It resets at midnight UTC — or use your own API key.", origin);
  }

  let reply: MessageReply;
  try {
    reply = await deps.createMessage(
      {
        model: READER_MODEL,
        max_tokens: MAX_OUTPUT_TOKENS,
        output_config: { effort: "low" },
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: mediaType as MediaType, data } },
              { type: "text", text: READER_INSTRUCTIONS },
            ],
          },
        ],
      },
      AbortSignal.timeout(55_000),
    );
  } catch (error) {
    const status = (error as { status?: number }).status ?? 0;
    const message = error instanceof Error ? error.message : "";
    if (/credit balance/i.test(message)) return fail(503, "The free reader is out of credit for now. Use your own API key, or fill the trade in by hand.", origin);
    if (status === 401 || status === 403) return fail(503, "The free reader is not working right now. Use your own API key, or fill the trade in by hand.", origin);
    if (status === 429) return fail(429, "The free reader is busy. Wait a minute and try again.", origin);
    return fail(502, "The reader could not get an answer. Try again in a moment.", origin);
  }

  if (reply.stop_reason === "refusal") {
    return fail(422, "The model declined to read this image. Nothing was extracted — fill the trade in by hand.", origin);
  }
  if (reply.stop_reason === "max_tokens") {
    return fail(502, "The reply was cut off before it finished, so none of it was used. Try again.", origin);
  }
  const reading = sanitizeReading(reply.content.map((b) => (b.type === "text" ? (b.text ?? "") : "")).join(""));
  if (reading === null) {
    return fail(502, "The reply was not a reading of a trade, so none of it was used. Try again, or fill the trade in by hand.", origin);
  }
  return json(
    {
      text: reading,
      usage: { inputTokens: reply.usage.input_tokens, outputTokens: reply.usage.output_tokens },
      model: READER_MODEL,
    },
    200,
    origin,
  );
}
