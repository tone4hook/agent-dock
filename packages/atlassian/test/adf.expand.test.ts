import { describe, expect, it } from "vitest";
import { adfToMarkdown } from "../src/adf.js";

const doc = (...content: unknown[]) => ({ type: "doc", version: 1, content });
const text = (value: string) => ({ type: "text", text: value });

describe("expand sections", () => {
  it("renders the title in bold above the content", () => {
    const paragraph = { type: "paragraph", content: [text("inside")] };
    const out = adfToMarkdown(
      doc({ type: "expand", attrs: { title: "More" }, content: [paragraph] }),
    );
    expect(out).toBe("**More**\n\ninside\n");
  });
});
