import { describe, expect, it } from "vitest";
import { adfToMarkdown } from "../src/adf.js";

const status = (text: string) => ({
  type: "doc",
  version: 1,
  content: [{ type: "paragraph", content: [{ type: "status", attrs: { text } }] }],
});

describe("status", () => {
  it("renders the text in brackets, in lower case", () => {
    expect(adfToMarkdown(status("In Progress"))).toBe("[in progress]\n");
  });
});
