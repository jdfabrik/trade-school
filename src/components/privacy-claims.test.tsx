// @vitest-environment happy-dom
/**
 * Every place that says where a trader's data goes must allow for the one
 * exception: a screenshot they choose to have read is sent to the AI provider
 * they picked. "Nothing is uploaded" with no exception is false.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

import SiteFooter from "./SiteFooter";
import Home from "@/app/page";
import JournalHistory from "@/app/journal/history/JournalHistory";
import { blankTrade } from "@/lib/journal";
import { journalStore } from "@/lib/clientStore";

afterEach(cleanup);

const mentionsTheException = (t: string) => /unless you ask|except a screenshot you ask/i.test(t);
// True only with a trader's own key; the site's own reader is a server in the middle.
const onlyOwnKey = (t: string) => /straight to the provider you chose|on your own key\./i.test(t);

describe("privacy claims", () => {
  it("the footer allows for the AI reader", () => {
    render(<SiteFooter />);
    const t = document.body.textContent ?? "";
    expect(mentionsTheException(t)).toBe(true);
    expect(onlyOwnKey(t)).toBe(false);
  });
  it("the home page allows for the AI reader", () => {
    render(<Home />);
    const t = document.body.textContent ?? "";
    expect(t).not.toMatch(/nothing is uploaded\s+anywhere\./i);
    expect(t).not.toMatch(/no sign-up and no server/i);
    expect(mentionsTheException(t)).toBe(true);
    expect(onlyOwnKey(t)).toBe(false);
  });
  it("the home page does not say everything stays in the browser", () => {
    // A screenshot the trader asks to have read leaves the browser, so
    // "everything" is false. The journal is what stays.
    render(<Home />);
    const t = document.body.textContent ?? "";
    expect(t).not.toMatch(/everything stays in your browser/i);
    expect(t).toMatch(/your journal stays in your browser/i);
  });
  it("the journal says what is true about the journal, and no more", () => {
    const t0 = { ...blankTrade(), id: "p1", symbol: "ABC", entry: 100, stop: 99, size: 10 };
    window.localStorage.setItem("ts:journal:v1", JSON.stringify([t0]));
    journalStore.refresh([t0]);
    try {
      render(<JournalHistory />);
      const t = document.body.textContent ?? "";
      expect(t).not.toMatch(/no server/i);
      expect(t).not.toMatch(/nothing is uploaded/i);
      expect(t).not.toMatch(/everything stays in your browser/i);
      expect(t).toMatch(/saved in this browser only, and your trades are never sent anywhere/i);
    } finally {
      window.localStorage.clear();
      journalStore.refresh([]);
    }
  });
});

describe("page descriptions", () => {
  it("the journal page's description does not say everything stays in the browser", async () => {
    const { metadata } = await import("@/app/journal/page");
    expect(String(metadata.description)).not.toMatch(/everything stays in your browser/i);
  });
});

describe("the journal page's introduction", () => {
  it("does not promise the prices are read automatically or tapped in", async () => {
    const src = (await import("node:fs")).readFileSync("src/app/journal/page.tsx", "utf8");
    expect(src).not.toMatch(/read automatically/i);
    expect(src).not.toMatch(/tap them in/i);
  });
});
