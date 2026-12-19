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

afterEach(cleanup);

const mentionsTheException = (t: string) => /unless you ask|except a screenshot you choose/i.test(t);

describe("privacy claims", () => {
  it("the footer allows for the AI reader", () => {
    render(<SiteFooter />);
    const t = document.body.textContent ?? "";
    expect(mentionsTheException(t)).toBe(true);
  });
  it("the home page allows for the AI reader", () => {
    render(<Home />);
    const t = document.body.textContent ?? "";
    expect(t).not.toMatch(/nothing is uploaded\s+anywhere\./i);
    expect(mentionsTheException(t)).toBe(true);
  });
});
