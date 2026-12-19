/** Cloudflare Worker entry: wires the real Claude client and the cap into the handler. */
import Anthropic from "@anthropic-ai/sdk";
import { DurableObject } from "cloudflare:workers";
import { handle, MAX_OUTPUT_TOKENS, type Env, type MessageRequest, type MessageReply } from "./handler";
import { reserveRead } from "./quota";

/** One instance holds the day's count; see quota.ts for why that makes it atomic. */
export class ReadQuota extends DurableObject {
  reserve(day: string, limit: number): boolean {
    return reserveRead(this.ctx.storage.sql, day, limit);
  }

  ping(): boolean {
    return true;
  }
}

interface QuotaNamespace {
  getByName(name: string): { reserve(day: string, limit: number): Promise<boolean>; ping(): Promise<boolean> };
}
type WorkerEnv = Omit<Env, "QUOTA"> & { READ_QUOTA?: QuotaNamespace };

const worker = {
  async fetch(req: Request, env: WorkerEnv): Promise<Response> {
    return handle(
      req,
      {
        ...env,
        QUOTA: env.READ_QUOTA
          ? {
              reserve: (day, limit) => env.READ_QUOTA!.getByName("daily").reserve(day, limit),
              ping: () => env.READ_QUOTA!.getByName("daily").ping(),
            }
          : undefined,
      },
      {
        async createMessage(request: MessageRequest, signal: AbortSignal): Promise<MessageReply> {
          const client = new Anthropic({
            apiKey: env.ANTHROPIC_API_KEY,
            authToken: null,
            baseURL: "https://api.anthropic.com",
            // A retry would be a second billed read on one reserved slot.
            maxRetries: 0,
          });
          return client.messages.create({ ...request, max_tokens: Math.min(request.max_tokens, MAX_OUTPUT_TOKENS) }, { signal });
        },
        today: () => new Date().toISOString().slice(0, 10),
        async checkKey() {
          // Listing models is free; it only proves Anthropic accepts the key.
          const client = new Anthropic({
            apiKey: env.ANTHROPIC_API_KEY,
            authToken: null,
            baseURL: "https://api.anthropic.com",
            maxRetries: 0,
            timeout: 7_000,
          });
          try {
            await client.models.list({ limit: 1 });
            return "ok";
          } catch (error) {
            return error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError ? "rejected" : "unknown";
          }
        },
      },
    );
  },
};

export default worker;
