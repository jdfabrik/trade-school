// @vitest-environment happy-dom
/**
 * What the site says about a trader's data has to match what it does. Pictures
 * are read on the device and nothing is ever sent, so every page must say that
 * plainly, and nothing may be left over from when a picture could be uploaded.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

import SiteFooter from "./SiteFooter";
import Home from "@/app/page";
import JournalHistory from "@/app/journal/history/JournalHistory";
import { blankTrade } from "@/lib/journal";
import { journalStore } from "@/lib/clientStore";

afterEach(cleanup);

const LEFTOVER = /AI reader|API key|unless you ask|except a screenshot|keeps no copy/i;

describe("privacy claims", () => {
  it.each([["footer", <SiteFooter key="f" />], ["home page", <Home key="h" />]])("the %s says nothing is sent", (_, page) => {
    render(page);
    const t = document.body.textContent ?? "";
    expect(t).toMatch(/nothing you\s+enter is sent\s+anywhere/i);
    expect(t).not.toMatch(LEFTOVER);
  });
  it("no page or component can send anything a trader enters", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const files = (readdirSync("src", { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f));
    const sends = files.filter((f) => /\bfetch\s*\(|XMLHttpRequest|sendBeacon|new WebSocket/.test(readFileSync(`src/${f}`, "utf8")));
    // the reader downloads its own files from this site, and that is all
    expect(sends).toEqual(["lib/chartReader/worker.ts"]);
    // and there it is one plain download: an address, and nothing to go with it
    const worker = readFileSync("src/lib/chartReader/worker.ts", "utf8");
    expect(worker.match(/\bfetch\s*\([^)]*\)/g)).toEqual(["fetch(url)"]);
    expect(worker.match(/fetchFile\(`[^`]*`/g)?.every((c) => /^fetchFile\(`\$\{base\}\/[a-z-]+\.[a-z]+`$/.test(c))).toBe(true);
  });
  it("the journal says what is true about the journal, and no more", () => {
    const t0 = { ...blankTrade(), id: "p1", symbol: "ABC", entry: 100, stop: 99, size: 10 };
    window.localStorage.setItem("ts:journal:v1", JSON.stringify([t0]));
    journalStore.refresh([t0]);
    try {
      render(<JournalHistory />);
      const t = document.body.textContent ?? "";
      expect(t).not.toMatch(LEFTOVER);
      expect(t).toMatch(/saved in this browser only, and your trades are never sent anywhere/i);
    } finally {
      window.localStorage.clear();
      journalStore.refresh([]);
    }
  });
});
