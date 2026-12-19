// The slice of Cloudflare's runtime types this Worker uses, so the repo's own
// TypeScript check can read it without pulling in the full workers type package.
declare module "cloudflare:workers" {
  interface SqlCursor {
    toArray(): Record<string, unknown>[];
  }
  interface DurableObjectState {
    storage: { sql: { exec(query: string, ...bindings: (string | number)[]): SqlCursor } };
  }
  export class DurableObject<Env = unknown> {
    protected ctx: DurableObjectState;
    protected env: Env;
    constructor(ctx: DurableObjectState, env: Env);
  }
}
