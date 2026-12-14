import { ensureNoteFilename, initialNoteContent } from "@t3-obsidian/contracts";
import type {
  CreateFileRequest,
  DeleteEntryResponse,
  NoteDocument,
  SaveNoteRequest,
  VaultEvent,
  VaultTreeNode,
  VaultTreeResponse,
} from "@t3-obsidian/contracts";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { describe, expect, it, vi } from "vite-plus/test";
import * as VaultClient from "../api/VaultClient.ts";
import { App } from "../App.tsx";
import {
  COLOR_SCHEME_STORAGE_KEY,
  DARK_THEME_STORAGE_KEY,
  LIGHT_THEME_STORAGE_KEY,
  createAppearanceStore,
} from "../state/appearanceAtoms.ts";
import { createVaultStore } from "../state/vaultAtoms.ts";

function buildTree(
  notes: Record<string, NoteDocument>,
  extraFolders: string[] = [],
): VaultTreeNode[] {
  const folderMap = new Map<string, VaultTreeNode[]>();
  const ensureFolder = (folderPath: string) => {
    if (!folderPath || folderMap.has(folderPath)) return;
    folderMap.set(folderPath, []);
    const parent = folderPath.includes("/") ? folderPath.slice(0, folderPath.lastIndexOf("/")) : "";
    if (parent) ensureFolder(parent);
  };

  for (const folder of extraFolders) ensureFolder(folder);
  for (const note of Object.values(notes)) {
    if (note.folder) ensureFolder(note.folder);
  }

  const rootNodes: VaultTreeNode[] = [];
  const folderObjects = new Map<
    string,
    { type: "folder"; path: string; name: string; children: VaultTreeNode[] }
  >();

  for (const folderPath of [...folderMap.keys()].sort()) {
    const name = folderPath.includes("/")
      ? folderPath.slice(folderPath.lastIndexOf("/") + 1)
      : folderPath;
    const obj = {
      type: "folder" as const,
      path: folderPath,
      name,
      children: [] as VaultTreeNode[],
    };
    folderObjects.set(folderPath, obj);
    const parent = folderPath.includes("/") ? folderPath.slice(0, folderPath.lastIndexOf("/")) : "";
    if (parent) {
      folderObjects.get(parent)?.children.push(obj);
    } else {
      rootNodes.push(obj);
    }
  }

  for (const note of Object.values(notes)) {
    const fileNode: VaultTreeNode = {
      type: "file",
      path: note.path,
      name: note.name,
      displayName: note.displayName,
      folder: note.folder,
    };
    if (note.folder) {
      folderObjects.get(note.folder)?.children.push(fileNode);
    } else {
      rootNodes.push(fileNode);
    }
  }

  return rootNodes;
}

function makeInitialNotes(): Record<string, NoteDocument> {
  return {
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
}

function createFixtureStore(options?: {
  readonly onFetchTree?: () => void;
  readonly onFetchNote?: (
    path: string,
    doc: NoteDocument,
  ) => Effect.Effect<NoteDocument, VaultClient.VaultRequestError>;
  readonly onSaveNote?: (
    input: SaveNoteRequest,
    defaultSave: () => NoteDocument,
  ) => Effect.Effect<NoteDocument, VaultClient.VaultRequestError>;
  readonly onCreateFile?: (
    input: CreateFileRequest,
    defaultCreate: () => NoteDocument,
  ) => Effect.Effect<NoteDocument, VaultClient.VaultRequestError>;
  readonly onDeleteEntry?: (
    entryPath: string,
    defaultDelete: () => DeleteEntryResponse,
  ) => Effect.Effect<DeleteEntryResponse, VaultClient.VaultRequestError>;
  readonly onSubscribe?: (emit: (event: VaultEvent) => void) => void;
}) {
  const notes = makeInitialNotes();
  const extraFolders: string[] = [];

  const layer = Layer.succeed(VaultClient.VaultClient, {
    fetchTree: Effect.sync((): VaultTreeResponse => {
      options?.onFetchTree?.();
      return {
        vaultName: "Notes",
        fileCount: Object.keys(notes).length,
        generatedAt: "2026-12-14T00:00:00.000Z",
        tree: buildTree(notes, extraFolders),
      };
    }),
    fetchNote: (notePath) => {
      const found = notes[notePath];
      if (!found) {
        return Effect.fail(
          new VaultClient.VaultRequestError({
            code: "NOT_FOUND",
            detail: `Missing fixture note: ${notePath}`,
            status: 404,
          }),
        );
      }
      return options?.onFetchNote ? options.onFetchNote(notePath, found) : Effect.succeed(found);
    },
    saveNote: (input) => {
      const defaultSave = (): NoteDocument => {
        const existing = notes[input.path];
        if (!existing) throw new Error(`Missing fixture note: ${input.path}`);
        const updated: NoteDocument = {
          ...existing,
          content: input.content,
          rawContent: input.content,
          revision: `rev-saved-${input.path}-${input.content.length}`,
          updatedAt: "2026-12-14T00:01:00.000Z",
        };
        notes[input.path] = updated;
        return updated;
      };
      return options?.onSaveNote
        ? options.onSaveNote(input, defaultSave)
        : Effect.sync(defaultSave);
    },
    createFile: (input) => {
      const defaultCreate = (): NoteDocument => {
        const fileName = ensureNoteFilename(input.name);
        const displayName = fileName.replace(/\.md$/i, "");
        const fullPath = input.parentFolder ? `${input.parentFolder}/${fileName}` : fileName;
        const doc: NoteDocument = {
          path: fullPath,
          name: fileName,
          displayName,
          folder: input.parentFolder,
          content: input.content ?? initialNoteContent(fileName),
          rawContent: input.content ?? initialNoteContent(fileName),
          frontmatter: { tags: [], properties: {} },
          revision: `rev-${fullPath}`,
          updatedAt: "2026-12-14T00:00:00.000Z",
        };
        notes[fullPath] = doc;
        return doc;
      };
      return options?.onCreateFile
        ? options.onCreateFile(input, defaultCreate)
        : Effect.sync(defaultCreate);
    },
    createFolder: (input) =>
      Effect.sync(() => {
        const fullPath = input.parentFolder ? `${input.parentFolder}/${input.name}` : input.name;
        extraFolders.push(fullPath);
        return { path: fullPath, name: input.name };
      }),
    renameEntry: (input) =>
      Effect.sync(() => {
        const existing = notes[input.path];
        if (existing) {
          const nextName = input.newName.endsWith(".md") ? input.newName : `${input.newName}.md`;
          const displayName = nextName.slice(0, -3);
          const nextPath = existing.folder ? `${existing.folder}/${nextName}` : nextName;
          delete notes[input.path];
          notes[nextPath] = { ...existing, path: nextPath, name: nextName, displayName };
          return { oldPath: input.path, newPath: nextPath, type: "file" as const };
        }
        return { oldPath: input.path, newPath: input.newName, type: "folder" as const };
      }),
    duplicateFile: (notePath) =>
      Effect.sync(() => {
        const existing = notes[notePath];
        if (!existing) throw new Error(`Missing note: ${notePath}`);
        const copyName = `${existing.displayName} copy.md`;
        const copyPath = existing.folder ? `${existing.folder}/${copyName}` : copyName;
        const copy: NoteDocument = {
          ...existing,
          path: copyPath,
          name: copyName,
          displayName: `${existing.displayName} copy`,
          revision: `rev-${copyPath}`,
        };
        notes[copyPath] = copy;
        return copy;
      }),
    deleteEntry: (entryPath) => {
      const defaultDelete = (): DeleteEntryResponse => {
        if (notes[entryPath]) {
          delete notes[entryPath];
          return { deletedPath: entryPath, type: "file" as const };
        }
        const prefix = `${entryPath}/`;
        for (const key of Object.keys(notes)) {
          if (key.startsWith(prefix)) delete notes[key];
        }
        return { deletedPath: entryPath, type: "folder" as const };
      };
      return options?.onDeleteEntry
        ? options.onDeleteEntry(entryPath, defaultDelete)
        : Effect.sync(defaultDelete);
    },
    subscribe: (onEvent) => {
      options?.onSubscribe?.(onEvent);
      return () => {};
    },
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

    await user.click(screen.getByRole("treeitem", { name: "Ideas" }));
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
    expect(labels).toContain("Resize sidebar");
    expect(labels).toContain("Settings");
    expect(labels).toContain("Check for updates");
    expect(screen.queryByRole("button", { name: "Quick open" })).toBeNull();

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

  it("caches visited notes, prefetches on hover, and keeps previous note visible while loading", async () => {
    const user = userEvent.setup();
    window.location.hash = "";
    const fetchCounts = new Map<string, number>();
    let releaseIdeas: (() => void) | undefined;

    const store = createFixtureStore({
      onFetchNote: (notePath, found) => {
        fetchCounts.set(notePath, (fetchCounts.get(notePath) ?? 0) + 1);
        if (notePath === "Ideas.md" && (fetchCounts.get(notePath) ?? 0) === 1) {
          return Effect.promise(
            () =>
              new Promise<NoteDocument>((resolve) => {
                releaseIdeas = () => resolve(found);
              }),
          );
        }
        return Effect.succeed(found);
      },
    });

    render(<App store={store} />);
    expect(await screen.findByRole("heading", { name: "Workspace Layout" })).toBeTruthy();
    expect(fetchCounts.get("Architecture/Workspace Layout.md")).toBe(1);

    const welcomeTreeItem = screen.getByRole("treeitem", { name: "Welcome" });
    await user.hover(welcomeTreeItem);
    await waitFor(() => {
      expect(fetchCounts.get("Welcome.md")).toBe(1);
    });

    await user.click(welcomeTreeItem);
    expect(await screen.findByRole("heading", { name: "Welcome" })).toBeTruthy();
    expect(fetchCounts.get("Welcome.md")).toBe(1);

    await user.click(screen.getByRole("treeitem", { name: "Ideas" }));
    expect(screen.getByRole("heading", { name: "Welcome" })).toBeTruthy();
    expect(screen.queryByText("Loading note...")).toBeNull();

    releaseIdeas?.();
    expect(await screen.findByRole("heading", { name: "Ideas" })).toBeTruthy();

    await user.click(screen.getByRole("treeitem", { name: "Workspace Layout" }));
    expect(await screen.findByRole("heading", { name: "Workspace Layout" })).toBeTruthy();
    expect(fetchCounts.get("Architecture/Workspace Layout.md")).toBe(1);
  });

  it("supports right-click context menu actions on folders and files", async () => {
    const user = userEvent.setup();
    window.location.hash = "";
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<App store={createFixtureStore()} />);
    expect(await screen.findByRole("heading", { name: "Workspace Layout" })).toBeTruthy();

    const folderLabel = screen.getByText("Architecture");
    fireEvent.contextMenu(folderLabel);

    expect(await screen.findByRole("menuitem", { name: "New file" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "New folder" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Copy path" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Delete" })).toBeTruthy();

    await user.click(screen.getByRole("menuitem", { name: "Copy path" }));
    expect(writeText).toHaveBeenCalledWith("Architecture");

    fireEvent.contextMenu(folderLabel);
    await user.click(await screen.findByRole("menuitem", { name: "New file" }));
    const nameInput = await screen.findByLabelText("File name");
    await user.type(nameInput, "ADR 001");
    await user.click(screen.getByRole("button", { name: "Create" }));

    expect(await screen.findByRole("heading", { name: "ADR 001" })).toBeTruthy();

    const newFileItem = screen.getByRole("treeitem", { name: "ADR 001" });
    fireEvent.contextMenu(newFileItem.querySelector('[data-slot="tree-label"]') ?? newFileItem);
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await user.click(await screen.findByRole("button", { name: "Delete permanently" }));

    await waitFor(() => {
      expect(screen.queryByRole("treeitem", { name: "ADR 001" })).toBeNull();
    });
  });

  it("opens Appearance settings from the sidebar footer and switches color scheme and T3 Code / T3 Chat themes", async () => {
    const user = userEvent.setup();
    window.location.hash = "";
    window.localStorage.clear();
    delete document.documentElement.dataset.colorScheme;
    delete document.documentElement.dataset.theme;

    const appearanceStore = createAppearanceStore();
    render(<App store={createFixtureStore()} appearanceStore={appearanceStore} />);
    expect(await screen.findByRole("heading", { name: "Workspace Layout" })).toBeTruthy();

    expect(document.documentElement.dataset.theme).toBe("t3-code");

    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(await screen.findByRole("heading", { name: "Color scheme" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Themes" })).toBeTruthy();

    // Only T3 Code and T3 Chat themes are offered, with no extra themes or interface sliders.
    expect(screen.getByRole("button", { name: "T3 Code" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "T3 Chat" })).toBeTruthy();
    expect(screen.queryByText("Grove")).toBeNull();
    expect(screen.queryByText("Ocean")).toBeNull();
    expect(screen.queryByText("Interface")).toBeNull();

    // Every mounted control inside the open modal stays named for agent inspection.
    const modalComponents = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of modalComponents) {
      expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
    }

    await user.click(screen.getByRole("button", { name: "Light" }));
    expect(document.documentElement.dataset.colorScheme).toBe("light");
    expect(window.localStorage.getItem(COLOR_SCHEME_STORAGE_KEY)).toBe("light");

    await user.click(screen.getByRole("button", { name: "Use T3 Chat light mode" }));
    expect(document.documentElement.dataset.theme).toBe("t3-chat");
    expect(window.localStorage.getItem(LIGHT_THEME_STORAGE_KEY)).toBe("t3-chat");
    expect(window.localStorage.getItem(DARK_THEME_STORAGE_KEY)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Dark" }));
    expect(document.documentElement.dataset.colorScheme).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("t3-code");

    await user.click(screen.getByRole("button", { name: "T3 Chat" }));
    expect(document.documentElement.dataset.theme).toBe("t3-chat");
    expect(window.localStorage.getItem(DARK_THEME_STORAGE_KEY)).toBe("t3-chat");

    await user.click(screen.getByRole("button", { name: "Close settings" }));
    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Color scheme" })).toBeNull();
    });
  });

  it("updates tree and preview immediately on create and delete without extra fetches or self-echo refreshes", async () => {
    const user = userEvent.setup();
    window.location.hash = "";
    let fetchTreeCount = 0;
    const fetchedNotes: string[] = [];
    let emitVaultEvent: ((event: VaultEvent) => void) | undefined;
    let releaseCreate: (() => void) | undefined;
    let releaseDelete: (() => void) | undefined;

    const store = createFixtureStore({
      onFetchTree: () => {
        fetchTreeCount += 1;
      },
      onFetchNote: (notePath, found) => {
        fetchedNotes.push(notePath);
        return Effect.succeed(found);
      },
      onCreateFile: (_input, defaultCreate) =>
        Effect.promise(
          () =>
            new Promise<NoteDocument>((resolve) => {
              releaseCreate = () => resolve(defaultCreate());
            }),
        ),
      onDeleteEntry: (_entryPath, defaultDelete) =>
        Effect.promise(
          () =>
            new Promise<DeleteEntryResponse>((resolve) => {
              releaseDelete = () => resolve(defaultDelete());
            }),
        ),
      onSubscribe: (emit) => {
        emitVaultEvent = emit;
      },
    });

    render(<App store={store} />);
    expect(await screen.findByRole("heading", { name: "Workspace Layout" })).toBeTruthy();
    expect(fetchTreeCount).toBe(1);

    // Create a file inside Architecture: UI updates before the server resolves.
    fireEvent.contextMenu(screen.getByText("Architecture"));
    await user.click(await screen.findByRole("menuitem", { name: "New file" }));
    const nameInput = await screen.findByLabelText("File name");
    await user.type(nameInput, "Instant Note");
    await user.click(screen.getByRole("button", { name: "Create" }));

    expect(screen.queryByLabelText("File name")).toBeNull();
    expect(screen.getByRole("treeitem", { name: "Instant Note" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Instant Note" })).toBeTruthy();
    expect(fetchTreeCount).toBe(1);
    expect(fetchedNotes).not.toContain("Architecture/Instant Note.md");

    releaseCreate?.();
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Instant Note" })).toBeTruthy();
    });

    // Self-echo from fs.watch should not trigger redundant tree or note refetches.
    emitVaultEvent?.({
      type: "vault.changed",
      timestamp: new Date().toISOString(),
      changedPaths: ["Architecture/Instant Note.md"],
    });
    expect(fetchTreeCount).toBe(1);
    expect(fetchedNotes).not.toContain("Architecture/Instant Note.md");

    // Delete the active file: tree & preview update immediately before server resolves.
    const createdItem = screen.getByRole("treeitem", { name: "Instant Note" });
    fireEvent.contextMenu(createdItem.querySelector('[data-slot="tree-label"]') ?? createdItem);
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await user.click(await screen.findByRole("button", { name: "Delete permanently" }));

    expect(screen.queryByRole("treeitem", { name: "Instant Note" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Workspace Layout" })).toBeTruthy();
    expect(fetchTreeCount).toBe(1);

    releaseDelete?.();
    emitVaultEvent?.({
      type: "vault.changed",
      timestamp: new Date().toISOString(),
      changedPaths: ["Architecture/Instant Note.md"],
    });
    expect(fetchTreeCount).toBe(1);

    // External fs.watch events still refresh the tree.
    emitVaultEvent?.({
      type: "vault.changed",
      timestamp: new Date().toISOString(),
      changedPaths: ["Ideas.md"],
    });
    await waitFor(() => {
      expect(fetchTreeCount).toBe(2);
    });
  });

  it("validates duplicate names locally and rolls back optimistic create and delete on server failure", async () => {
    const user = userEvent.setup();
    window.location.hash = "";
    let createCalls = 0;
    let rejectCreate: ((err: VaultClient.VaultRequestError) => void) | undefined;
    let rejectDelete: ((err: VaultClient.VaultRequestError) => void) | undefined;

    const store = createFixtureStore({
      onCreateFile: () => {
        createCalls += 1;
        return Effect.callback<NoteDocument, VaultClient.VaultRequestError>((resume) => {
          rejectCreate = (err) => resume(Effect.fail(err));
        });
      },
      onDeleteEntry: () =>
        Effect.callback<DeleteEntryResponse, VaultClient.VaultRequestError>((resume) => {
          rejectDelete = (err) => resume(Effect.fail(err));
        }),
    });

    render(<App store={store} />);
    expect(await screen.findByRole("heading", { name: "Workspace Layout" })).toBeTruthy();

    // Duplicate name is caught locally with zero server calls.
    fireEvent.contextMenu(screen.getByText("Architecture"));
    await user.click(await screen.findByRole("menuitem", { name: "New file" }));
    const dupInput = await screen.findByLabelText("File name");
    await user.type(dupInput, "Workspace Layout");
    await user.click(screen.getByRole("button", { name: "Create" }));
    expect(
      await screen.findByText("File already exists: Architecture/Workspace Layout.md"),
    ).toBeTruthy();
    expect(createCalls).toBe(0);

    // Valid name applies optimistically, then rolls back cleanly if server fails.
    await user.clear(dupInput);
    await user.type(dupInput, "Will Fail");
    await user.click(screen.getByRole("button", { name: "Create" }));

    expect(screen.getByRole("treeitem", { name: "Will Fail" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Will Fail" })).toBeTruthy();
    expect(createCalls).toBe(1);

    rejectCreate?.(
      new VaultClient.VaultRequestError({
        code: "IO_ERROR",
        detail: "Disk full",
        status: 500,
      }),
    );

    await waitFor(() => {
      expect(screen.queryByRole("treeitem", { name: "Will Fail" })).toBeNull();
    });
    expect(screen.getByRole("heading", { name: "Workspace Layout" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Disk full");

    // Ensure every mounted control (including the dismiss error button) stays named for agents.
    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of components) {
      expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
    }

    await user.click(screen.getByRole("button", { name: "Dismiss error" }));
    expect(screen.queryByRole("alert")).toBeNull();

    // Optimistic delete rolls back cleanly when server rejects.
    const layoutItem = screen.getByRole("treeitem", { name: "Workspace Layout" });
    fireEvent.contextMenu(layoutItem.querySelector('[data-slot="tree-label"]') ?? layoutItem);
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await user.click(await screen.findByRole("button", { name: "Delete permanently" }));

    expect(screen.queryByRole("treeitem", { name: "Workspace Layout" })).toBeNull();

    rejectDelete?.(
      new VaultClient.VaultRequestError({
        code: "IO_ERROR",
        detail: "Permission denied",
        status: 500,
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole("treeitem", { name: "Workspace Layout" })).toBeTruthy();
    });
    expect(screen.getByRole("heading", { name: "Workspace Layout" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Permission denied");
  });

  it("toggles the sidebar with Cmd+B / Ctrl+B, creates a new file with Cmd+N / Ctrl+N, and lists all keybindings in Settings", async () => {
    const user = userEvent.setup();
    window.location.hash = "";
    render(<App store={createFixtureStore()} appearanceStore={createAppearanceStore()} />);

    expect(await screen.findByRole("heading", { name: "Workspace Layout" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Quick open" })).toBeNull();
    expect(screen.getByText("Obsidian")).toBeTruthy();
    expect(document.querySelector('[data-stage-art="nightly"]')).toBeTruthy();

    // The top-left toggle button stays mounted in place across open/close transitions.
    const toggleBtn = screen.getByRole("button", { name: "Hide sidebar" });

    // Control+B collapses the sidebar.
    await user.keyboard("{Control>}b{/Control}");
    expect(await screen.findByRole("button", { name: "Show sidebar" })).toBe(toggleBtn);

    // Command+B expands it again.
    await user.keyboard("{Meta>}b{/Meta}");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Hide sidebar" })).toBe(toggleBtn);
    });

    // Control+N opens the New file dialog targeting the active folder (Architecture).
    await user.keyboard("{Control>}n{/Control}");
    const fileNameInput = await screen.findByLabelText("File name");
    await user.type(fileNameInput, "Shortcut Note");
    await user.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByRole("heading", { name: "Shortcut Note" })).toBeTruthy();
    expect(screen.getByRole("treeitem", { name: "Shortcut Note" })).toBeTruthy();

    // Settings -> Keybindings lists every app shortcut cleanly.
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(await screen.findByRole("button", { name: "Keybindings" }));

    expect(await screen.findByRole("heading", { name: "Navigation" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Editor" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Files" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Application" })).toBeTruthy();
    expect(screen.getByText("Quick open")).toBeTruthy();
    expect(screen.getByText("Toggle sidebar")).toBeTruthy();
    expect(screen.getByText("New file")).toBeTruthy();
    expect(screen.getByText("Open settings")).toBeTruthy();

    const modalComponents = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of modalComponents) {
      expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
    }
  });

  it("creates HTML in Edit and renders the saved source in an isolated Read view", async () => {
    const user = userEvent.setup();
    window.location.hash = "";
    render(<App store={createFixtureStore()} appearanceStore={createAppearanceStore()} />);
    await screen.findByRole("heading", { name: "Workspace Layout" });
    await user.click(screen.getByRole("button", { name: "Read and edit mode" }));
    await user.keyboard("{Control>}n{/Control}");
    await user.type(await screen.findByLabelText("File name"), "cats.html{Enter}");
    const editor = await screen.findByRole<HTMLTextAreaElement>("textbox", {
      name: "Edit HTML content",
    });
    expect(editor.value).toBe("");
    expect(screen.queryByRole("button", { name: "Read and edit mode" })).toBeNull();
    await user.type(editor, "<h1>Cats</h1>");
    await user.click(screen.getByRole("button", { name: "Read mode" }));
    const frame = await screen.findByTitle("Preview cats.html");
    expect(frame.getAttribute("sandbox")).toBe("");
    await waitFor(() => expect(frame.getAttribute("srcdoc")).toContain("<h1>Cats</h1>"));
    await user.click(screen.getByRole("button", { name: "Edit mode" }));
    expect(
      screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Edit HTML content" }).value,
    ).toBe("<h1>Cats</h1>");
  });

  it("switches between Read, Read and edit (live preview), and Edit modes via top-right icons", async () => {
    const user = userEvent.setup();
    window.location.hash = "";
    const savedCalls: SaveNoteRequest[] = [];

    const store = createFixtureStore({
      onSaveNote: (input, defaultSave) => {
        savedCalls.push(input);
        return Effect.sync(defaultSave);
      },
    });

    render(<App store={store} appearanceStore={createAppearanceStore()} />);
    expect(await screen.findByRole("heading", { name: "Workspace Layout" })).toBeTruthy();

    // Bare E/R keybindings were removed — pressing them does not switch modes.
    await user.keyboard("e");
    expect(screen.queryByRole("textbox", { name: "Edit markdown content" })).toBeNull();

    // Top-right 3-icon switcher has Read, Read and edit, and Edit modes.
    const readBtn = screen.getByRole("button", { name: "Read mode" });
    const liveBtn = screen.getByRole("button", { name: "Read and edit mode" });
    const editBtn = screen.getByRole("button", { name: "Edit mode" });
    expect(readBtn.getAttribute("aria-pressed")).toBe("true");

    // Switch to Read and edit (live preview) mode: clicking the heading edits ONLY that block while other blocks stay rendered.
    await user.click(liveBtn);
    expect(liveBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("textbox", { name: "Edit active markdown block" })).toBeNull();

    await user.click(screen.getByRole("heading", { name: "Workspace Layout" }));
    const blockEditor = await screen.findByRole<HTMLTextAreaElement>("textbox", {
      name: "Edit active markdown block",
    });
    expect(blockEditor.value).toBe("# Workspace Layout");
    // The paragraph block below remains in rendered reading view (with clickable wikilink).
    expect(screen.getByRole("link", { name: "Welcome" })).toBeTruthy();

    await user.type(blockEditor, " v2");
    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(savedCalls.length).toBeGreaterThanOrEqual(1);
    });
    expect(await screen.findByRole("heading", { name: "Workspace Layout v2" })).toBeTruthy();

    // Switch to full Edit mode via top-right icon.
    await user.click(editBtn);
    expect(editBtn.getAttribute("aria-pressed")).toBe("true");
    const fullEditor = await screen.findByRole<HTMLTextAreaElement>("textbox", {
      name: "Edit markdown content",
    });
    expect(fullEditor.value).toContain("# Workspace Layout v2");

    await user.type(fullEditor, "\n\nAdded in source edit mode.");
    await user.click(readBtn);

    expect(screen.queryByRole("textbox", { name: "Edit markdown content" })).toBeNull();
    expect(await screen.findByText("Added in source edit mode.")).toBeTruthy();

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of components) {
      expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
    }
  });
});
