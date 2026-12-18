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

describe("panel titles", () => {
  it("puts the title on its own line after the alert marker", () => {
    const out = adfToMarkdown(panel({ panelTitle: "Heads up" }));
    expect(out).toBe("> [!WARNING]\n> **Heads up**\n> careful\n");
  });

  it("shows the title next to the type with the plain style", () => {
    const out = adfToMarkdown(panel({ panelTitle: "Heads up" }), { panelStyle: "plain" });
    expect(out).toBe("> [WARNING] **Heads up**\n> careful\n");
  });

  it("hides the title when asked to", () => {
    const out = adfToMarkdown(panel({ panelTitle: "Heads up" }), { panelTitles: false });
    expect(out).toBe("> [!WARNING]\n> careful\n");
  });
});
