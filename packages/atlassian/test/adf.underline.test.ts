import { describe, expect, it } from "vitest";
import { adfToMarkdown } from "../src/adf.js";

const marked = (text: string, ...marks: unknown[]) => ({
  type: "doc",
  version: 1,
  content: [{ type: "paragraph", content: [{ type: "text", text, marks }] }],
});

describe("underline marks", () => {
  it("renders underline as a <u> tag", () => {
    expect(adfToMarkdown(marked("key", { type: "underline" }))).toBe("<u>key</u>\n");
  });
});
