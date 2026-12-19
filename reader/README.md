# Trade School's screenshot reader

The one part of the site that runs on a server. It lets traders have a
screenshot read without an API key of their own.

- **What it does:** takes one image from the site's pages, sends it to Claude
  (`claude-haiku-5-5`) with the site's fixed reading instructions
  (`src/lib/readerPrompt.ts`), and returns a chart reading. Callers cannot
  change the instructions, the model or the token limit. Whatever the model
  replies, only the reading's own fields come back, each cut short, and a reply
  that isn't a reading is refused. That keeps it from being useful as a free
  general-purpose AI, even if an image tries to instruct the model.
- **What it keeps:** a count of today's reads, and nothing else. Images are never
  stored or logged here. Anthropic's own API data terms apply to what is sent.
- **What it costs:** a typical read is about $0.0004. A 3,000-token output limit
  caps any one read at about $0.002, with no retries. The daily cap
  (`DAILY_READ_LIMIT`, 300 by default) is reserved atomically before each call,
  so a day costs usually ~12¢ and never more than ~60¢. The monthly spend limit
  you set on the Anthropic account is the final ceiling.
- **What it checks in an image:** the type, the size, and that the bytes start
  and end the way that format does. It does not decode the picture, so a
  forged file can pass; Anthropic then rejects it, which is not billed, but it
  still uses one of the day's reads.
- **What it does not stop:** a script can fake the page's `Origin` header and use
  up the day's free reads. That costs no more than the cap, but the site's
  traders then see "used up today's reads" until midnight UTC. A bot check
  (Cloudflare Turnstile) would close this; it isn't set up.

## Set it up (once)

1. At console.anthropic.com: make an account, add a little credit ($5 lasts
   a long time), create an API key, and set a monthly spend limit under Limits.
2. In your own terminal, from the repo: `bash scripts/setup-reader.sh`.
   It signs you in to Cloudflare (the free plan is fine), deploys the reader,
   asks you to paste the key into Cloudflare's hidden prompt, and checks the
   reader is ready before recording its address.
3. Rebuild and deploy the site. `npm run build:site` reads the reader's address
   from `reader/.deployed-url`.

If deploy complains about `ratelimits` on your plan, delete the `[[ratelimits]]`
block in `wrangler.toml` and run the script again. The daily cap and the spend
limit still apply.

Without its daily-cap counter the reader refuses every read; it never reads
without a cap.

## Change things

- Allowed pages: `ALLOWED_ORIGINS` in `wrangler.toml`.
- Daily cap: `DAILY_READ_LIMIT` in `wrangler.toml`, then `npm run reader:deploy`.
- Run it locally: `npm run reader:dev`.
- Tests: `npx vitest run reader`.
