import LZString from "lz-string";
import { describe, expect, it } from "vite-plus/test";
import { parseDrawing } from "../lib/drawing.ts";

describe("Excalidraw scene formats", () => {
  const scene = { type: "excalidraw", elements: [{ type: "rectangle" }] };
  const json = JSON.stringify(scene);
  it("reads native files and uncompressed Obsidian blocks", () => {
    expect(parseDrawing(json)).toEqual(scene);
    expect(parseDrawing(["# Drawing", "```json", json, "```"].join("\n"))).toEqual(scene);
  });
  it("decodes wrapped Obsidian blocks and ignores unrelated text", () => {
    const wrapped = LZString.compressToBase64(json)
      .match(/.{1,12}/g)
      ?.join("\r\n");
    expect(
      parseDrawing(
        [
          "# Text Elements",
          "example",
          "%%",
          "## Drawing",
          "```compressed-json",
          wrapped,
          "```",
          "%%",
        ].join("\r\n"),
      ),
    ).toEqual(scene);
  });
  it("rejects malformed scenes", () => {
    expect(() => parseDrawing('{"elements":false}')).toThrow();
    expect(() => parseDrawing("not a drawing")).toThrow();
  });
});
