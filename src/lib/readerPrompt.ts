/**
 * What a vision model is told when it reads a trader's screenshot.
 *
 * Shared by the site (a trader's own key) and the hosted reader (reader/), so
 * both read a chart under exactly the same rules. The hosted reader sends ONLY
 * this text with the image: it is not a general-purpose relay.
 */

/** The model the hosted reader uses, and the site's Anthropic default. */
export const READER_MODEL = "claude-haiku-5-5";

export const READER_INSTRUCTIONS = `You are reading a screenshot of a stock, futures or forex trade taken from a broker or charting platform.

Report ONLY what the image actually shows. This is the whole job. A trader will
be graded on these numbers, so a confident guess is far worse than an honest
"missing".

For each field return an object:
  status: "visible"    the value is printed on the image and you read it
          "inferred"   you worked it out from something else on the image
          "missing"    it is not on the image
          "unreadable" something is there but you cannot read it reliably
  value: the value, only when status is visible or inferred
  confidence: 0 to 1
  sawText: the exact text you read it from, verbatim, when there is one
  region: {x,y,w,h} as fractions of the image, when you can localise it
  note: why, when status is inferred, missing or unreadable

Rules you must not break:
- Never invent a number. If the axis is cropped or the text is too small, say unreadable.
- A price you can see but whose ROLE you are unsure of is not a visible entry price.
  Put it in issues and mark the field inferred or unreadable.
- Do not infer direction from the colour of a candle or from profit being positive.
  Only report direction as visible if the image says BUY/SELL/LONG/SHORT or shows
  an order marker that states it.
- Never work direction out from where the stop or target sits relative to the entry.
  That is the same comparison the trade is later graded on, so using it would hide
  the mistake. If no BUY/SELL/LONG/SHORT is printed, direction is missing.
- Do not convert currencies or units. Report what is printed.
- If the image shows more than one trade, say so in issues and extract nothing.
- If it is not a trade screenshot at all, say so in issues and mark every field missing.

Return ONLY JSON matching exactly:
{"platform":string|null,
 "issues":string[],
 "trade":{"symbol":F,"direction":F,"entry":F,"stop":F,"target":F,"exit":F,"size":F,"pnl":F}}
where F is the field object described above. direction's value must be "long" or "short".`;
