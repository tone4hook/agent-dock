import { describe, expect, it } from "vitest";
import { adfToMarkdown } from "../src/adf.js";

const marked = (text: string, ...marks: unknown[]) => ({
  type: "doc",
  version: 1,
  content: [{ type: "paragraph", content: [{ type: "text", text, marks }] }],
});

describe("subsup marks", () => {
  it("renders subscript as a <sub> tag", () => {
    const out = adfToMarkdown(marked("2", { type: "subsup", attrs: { type: "sub" } }));
    expect(out).toBe("<sub>2</sub>\n");
  });

  it("renders superscript as a <sup> tag", () => {
    const out = adfToMarkdown(marked("2", { type: "subsup", attrs: { type: "sup" } }));
    expect(out).toBe("<sup>2</sup>\n");
  });
});
