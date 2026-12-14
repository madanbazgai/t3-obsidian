import type { NoteDocument, VaultFileNode } from "@t3-obsidian/contracts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vite-plus/test";
import { MarkdownPreview } from "../components/MarkdownPreview.tsx";

const FILES: VaultFileNode[] = [
  {
    type: "file",
    path: "Architecture/Workspace Layout.md",
    name: "Workspace Layout.md",
    displayName: "Workspace Layout",
    folder: "Architecture",
  },
];

describe("MarkdownPreview", () => {
  it("renders GFM tables, task lists, Obsidian callouts, code blocks, and clickable wikilinks", async () => {
    const user = userEvent.setup();
    const onOpenNote = vi.fn();

    const note: NoteDocument = {
      path: "Demo.md",
      name: "Demo.md",
      displayName: "Demo",
      folder: "",
      frontmatter: { tags: ["demo"], updated: "2026-12-14", properties: {} },
      revision: "rev-demo",
      updatedAt: "2026-12-14T00:00:00.000Z",
      rawContent: "",
      content: [
        "# Demo Note",
        "",
        "> [!TIP] Fast Parser",
        "> Uses marked tokens directly in React.",
        "",
        "See [[Workspace Layout|Layout Guide]] and [bad](javascript:alert(1)).",
        "",
        "- [x] Done item",
        "- [ ] Open item",
        "",
        "| Name | Value |",
        "| --- | --- |",
        "| Engine | marked |",
        "",
        "```ts",
        "const x = [[NotAWikilink]];",
        "```",
      ].join("\n"),
    };

    render(
      <MarkdownPreview
        note={note}
        loading={false}
        error={null}
        files={FILES}
        onOpenNote={onOpenNote}
      />,
    );

    expect(screen.getByRole("heading", { name: "Demo Note" })).toBeTruthy();
    expect(screen.getByText("#demo")).toBeTruthy();
    expect(screen.getByText("Fast Parser")).toBeTruthy();
    expect(screen.getByText("Uses marked tokens directly in React.")).toBeTruthy();
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(screen.getByText("const x = [[NotAWikilink]];")).toBeTruthy();

    const badLink = screen.getByText("bad");
    expect(badLink.getAttribute("href")).toBeNull();

    await user.click(screen.getByRole("link", { name: "Layout Guide" }));
    expect(onOpenNote).toHaveBeenCalledWith("Architecture/Workspace Layout.md");
  });
});
