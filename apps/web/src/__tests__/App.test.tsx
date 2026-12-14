import type { NoteDocument, VaultTreeResponse } from "@t3-obsidian/contracts";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { describe, expect, it } from "vite-plus/test";
import * as VaultClient from "../api/VaultClient.ts";
import { App } from "../App.tsx";
import { createVaultStore } from "../state/vaultAtoms.ts";

const FIXTURE_TREE: VaultTreeResponse = {
  vaultName: "Notes",
  fileCount: 3,
  generatedAt: "2026-12-14T00:00:00.000Z",
  tree: [
    {
      type: "folder",
      path: "Architecture",
      name: "Architecture",
      children: [
        {
          type: "file",
          path: "Architecture/Workspace Layout.md",
          name: "Workspace Layout.md",
          displayName: "Workspace Layout",
          folder: "Architecture",
        },
      ],
    },
    {
      type: "file",
      path: "Welcome.md",
      name: "Welcome.md",
      displayName: "Welcome",
      folder: "",
    },
    {
      type: "file",
      path: "Ideas.md",
      name: "Ideas.md",
      displayName: "Ideas",
      folder: "",
    },
  ],
};

const FIXTURE_NOTES: Readonly<Record<string, NoteDocument>> = {
  "Architecture/Workspace Layout.md": {
    path: "Architecture/Workspace Layout.md",
    name: "Workspace Layout.md",
    displayName: "Workspace Layout",
    folder: "Architecture",
    content: "# Workspace Layout\n\nClean four-package layout. Back to [[Welcome]].",
    rawContent: "# Workspace Layout\n\nClean four-package layout. Back to [[Welcome]].",
    frontmatter: { tags: ["architecture"], updated: "2026-12-14", properties: {} },
    revision: "rev-layout",
    updatedAt: "2026-12-14T00:00:00.000Z",
  },
  "Welcome.md": {
    path: "Welcome.md",
    name: "Welcome.md",
    displayName: "Welcome",
    folder: "",
    content: "# Welcome\n\nSee [[Workspace Layout]] for details.",
    rawContent: "# Welcome\n\nSee [[Workspace Layout]] for details.",
    frontmatter: { tags: ["vault"], updated: "2026-12-14", properties: {} },
    revision: "rev-welcome",
    updatedAt: "2026-12-14T00:00:00.000Z",
  },
  "Ideas.md": {
    path: "Ideas.md",
    name: "Ideas.md",
    displayName: "Ideas",
    folder: "",
    content: "# Ideas\n\nFuture enhancements.",
    rawContent: "# Ideas\n\nFuture enhancements.",
    frontmatter: { tags: [], properties: {} },
    revision: "rev-ideas",
    updatedAt: "2026-12-14T00:00:00.000Z",
  },
};

function createFixtureStore() {
  const layer = Layer.succeed(VaultClient.VaultClient, {
    fetchTree: Effect.succeed(FIXTURE_TREE),
    fetchNote: (notePath) => {
      const found = FIXTURE_NOTES[notePath];
      return found
        ? Effect.succeed(found)
        : Effect.fail(
            new VaultClient.VaultRequestError({
              code: "NOT_FOUND",
              detail: `Missing fixture note: ${notePath}`,
              status: 404,
            }),
          );
    },
    subscribe: () => () => {},
  });
  return createVaultStore(layer);
}

const agent = createAgent();

describe("App", () => {
  it("loads the vault tree, previews clicked Markdown files, and opens Command-P quick switcher", async () => {
    const user = userEvent.setup();
    window.location.hash = "";
    render(<App store={createFixtureStore()} />);

    expect(await screen.findByRole("heading", { name: "Workspace Layout" })).toBeTruthy();

    await user.click(screen.getByText("Ideas"));
    expect(await screen.findByRole("heading", { name: "Ideas" })).toBeTruthy();

    await user.keyboard("{Control>}p{/Control}");
    const searchInput = await screen.findByRole("combobox", { name: "Find a file" });
    await user.type(searchInput, "welc");

    const welcomeOption = await screen.findByRole("option", { selected: true });
    expect(welcomeOption.textContent).toContain("Welcome");
    await user.click(welcomeOption);

    expect(await screen.findByRole("heading", { name: "Welcome" })).toBeTruthy();

    await user.click(screen.getByRole("link", { name: "Workspace Layout" }));
    expect(await screen.findByRole("heading", { name: "Workspace Layout" })).toBeTruthy();
  });

  it("exposes named ui-sdk controls that an agent can inspect and operate", async () => {
    window.location.hash = "";
    render(<App store={createFixtureStore()} />);

    await screen.findByRole("heading", { name: "Workspace Layout" });

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");

    for (const entry of components) {
      expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
    }

    const labels = components.map((entry) => entry.label);
    expect(labels).toContain("File explorer");
    expect(labels).toContain("Hide sidebar");
    expect(labels).toContain("Quick open");

    const selectResult = await agent.act({
      steps: [{ ref: "File explorer", action: "setValue", args: ["Ideas"] }],
    });
    expect(selectResult.ok, selectResult.error?.message).toBe(true);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Ideas" })).toBeTruthy();
    });

    const collapseResult = await agent.act({
      steps: [{ ref: "Hide sidebar", action: "press" }],
    });
    expect(collapseResult.ok, collapseResult.error?.message).toBe(true);
    expect(screen.getByRole("button", { name: "Show sidebar" })).toBeTruthy();
  });
});
