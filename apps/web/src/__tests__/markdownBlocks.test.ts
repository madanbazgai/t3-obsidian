import { describe, expect, it } from "vite-plus/test";
import { joinMarkdownBlocks, splitMarkdownBlocks } from "../lib/markdownBlocks.ts";

describe("markdownBlocks", () => {
  it("losslessly splits and rejoins frontmatter, headings, paragraphs, code fences, and lists", () => {
    const sample = [
      "---",
      "tags:",
      "  - vault",
      "updated: 2026-12-14",
      "---",
      "",
      "# Title",
      "",
      "First paragraph line 1.",
      "First paragraph line 2.",
      "",
      "```ts",
      "const a = 1;",
      "",
      "const b = 2;",
      "```",
      "",
      "- item 1",
      "- item 2",
      "",
    ].join("\n");

    const blocks = splitMarkdownBlocks(sample);
    expect(blocks.map((b) => b.kind)).toEqual([
      "frontmatter",
      "markdown",
      "markdown",
      "markdown",
      "markdown",
    ]);
    expect(blocks[1]?.text).toBe("# Title");
    expect(blocks[3]?.text).toContain("const b = 2;");
    expect(joinMarkdownBlocks(blocks)).toBe(sample);
  });

  it("handles empty documents cleanly", () => {
    const blocks = splitMarkdownBlocks("");
    expect(blocks).toHaveLength(1);
    expect(joinMarkdownBlocks(blocks)).toBe("");
  });
});
