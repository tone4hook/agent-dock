import { describe, expect, it } from "vitest";
import { adfToMarkdown } from "../src/adf.js";

const panel = (attrs: Record<string, unknown>) => ({
  type: "doc",
  version: 1,
  content: [
    {
      type: "panel",
      attrs: { panelType: "warning", ...attrs },
      content: [{ type: "paragraph", content: [{ type: "text", text: "careful" }] }],
    },
  ],
});

describe("panel style", () => {
  it("renders a GitHub alert by default", () => {
    expect(adfToMarkdown(panel({}))).toBe("> [!WARNING]\n> careful\n");
  });

  it("keeps the bracketed type with the plain style", () => {
    expect(adfToMarkdown(panel({}), { panelStyle: "plain" })).toBe("> [WARNING]\n> careful\n");
  });
});
