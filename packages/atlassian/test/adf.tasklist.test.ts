import { describe, expect, it } from "vitest";
import { adfToMarkdown } from "../src/adf.js";

const doc = (...content: unknown[]) => ({ type: "doc", version: 1, content });
const text = (value: string) => ({ type: "text", text: value });

describe("task lists", () => {
  it("renders task items as checkboxes", () => {
    const item = (state: string, value: string) => ({
      type: "taskItem",
      attrs: { state },
      content: [text(value)],
    });
    const out = adfToMarkdown(
      doc({ type: "taskList", content: [item("DONE", "write"), item("TODO", "review")] }),
    );
    expect(out).toBe("- [x] write\n- [ ] review\n");
  });
});
