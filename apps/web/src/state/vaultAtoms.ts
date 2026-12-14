import type {
  CreateFileRequest,
  CreateFolderRequest,
  NoteDocument,
  RenameEntryRequest,
  VaultFileNode,
  VaultTreeNode,
  VaultTreeResponse,
} from "@t3-obsidian/contracts";
import type { TreeItemData } from "@ui-sdk/react/tree";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import * as VaultClient from "../api/VaultClient.ts";
import {
  collectAllFolders,
  collectAncestorFolders,
  collectTopLevelFolders,
  flattenFiles,
  toTreeItems,
} from "../lib/vaultTree.ts";

function readHashPath(): string | null {
  if (typeof window === "undefined") return null;
  const raw = window.location.hash.replace(/^#/, "");
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function writeHashPath(nextPath: string | null): void {
  if (typeof window === "undefined") return;
  const targetHash = nextPath ? `#${encodeURIComponent(nextPath)}` : "";
  if (window.location.hash !== targetHash) {
    window.history.replaceState(null, "", targetHash || window.location.pathname);
  }
}

export function formatAsyncError(cause: Cause.Cause<unknown>): string {
  const squashed = Cause.squash(cause);
  return squashed instanceof Error ? squashed.message : "Failed to load vault data.";
}

const EMPTY_TREE: readonly VaultTreeNode[] = [];
const EMPTY_FILES: readonly VaultFileNode[] = [];
const EMPTY_FILE_SET: ReadonlySet<string> = new Set();
const EMPTY_TREE_ITEMS: readonly TreeItemData[] = [];

export function createVaultStore(
  clientLayer: Layer.Layer<VaultClient.VaultClient> = VaultClient.layerLive,
) {
  const runtime = Atom.runtime(clientLayer);
  const trackedNotePaths = new Set<string>();

  const selectedPathAtom = Atom.make<string | null>(readHashPath());
  const customExpandedFoldersAtom = Atom.make<readonly string[] | null>(null);
  const sidebarCollapsedAtom = Atom.make(false);
  const quickOpenAtom = Atom.make(false);
  const settingsOpenAtom = Atom.make(false);

  const treeAtom: Atom.Atom<
    AsyncResult.AsyncResult<VaultTreeResponse, VaultClient.VaultRequestError>
  > = runtime.atom(
    Effect.gen(function* () {
      const client = yield* VaultClient.VaultClient;
      return yield* client.fetchTree;
    }),
  );

  const vaultNameAtom = Atom.make((get): string => {
    const snapshot = AsyncResult.getOrElse(get(treeAtom), () => null);
    return snapshot?.vaultName ?? "Vault";
  });

  const treeNodesAtom = Atom.make((get): readonly VaultTreeNode[] => {
    const snapshot = AsyncResult.getOrElse(get(treeAtom), () => null);
    return snapshot ? snapshot.tree : EMPTY_TREE;
  });

  const filesAtom = Atom.make((get): readonly VaultFileNode[] => {
    const nodes = get(treeNodesAtom);
    return nodes.length === 0 ? EMPTY_FILES : flattenFiles(nodes);
  });

  const filePathSetAtom = Atom.make((get): ReadonlySet<string> => {
    const files = get(filesAtom);
    return files.length === 0 ? EMPTY_FILE_SET : new Set(files.map((file) => file.path));
  });

  const treeItemsAtom = Atom.make((get): readonly TreeItemData[] => {
    const nodes = get(treeNodesAtom);
    return nodes.length === 0 ? EMPTY_TREE_ITEMS : toTreeItems(nodes);
  });

  const activePathAtom = Atom.make((get): string | null => {
    const files = get(filesAtom);
    if (files.length === 0) return null;

    const selected = get(selectedPathAtom);
    if (selected && get(filePathSetAtom).has(selected)) {
      return selected;
    }
    return files[0]?.path ?? null;
  });

  const expandedFoldersAtom = Atom.make((get): readonly string[] => {
    const custom = get(customExpandedFoldersAtom);
    if (custom !== null) return custom;

    const nodes = get(treeNodesAtom);
    if (nodes.length === 0) return [];

    const expanded = new Set(collectTopLevelFolders(nodes));
    const active = get(activePathAtom);
    if (active) {
      for (const folder of collectAncestorFolders(active)) {
        expanded.add(folder);
      }
    }
    return [...expanded];
  });

  const noteByPathAtom = Atom.family((notePath: string) =>
    runtime
      .atom(
        Effect.gen(function* () {
          const client = yield* VaultClient.VaultClient;
          return yield* client.fetchNote(notePath);
        }),
      )
      .pipe(Atom.setIdleTTL("5 minutes")),
  );

  const activeNoteAtom = Atom.make(
    (get): AsyncResult.AsyncResult<NoteDocument | null, VaultClient.VaultRequestError> => {
      const path = get(activePathAtom);
      if (!path) return AsyncResult.success(null);
      trackedNotePaths.add(path);
      return get(noteByPathAtom(path));
    },
  );

  // Keep the previous note visible while an uncached note resolves to avoid loading flickers.
  const displayedNoteAtom = Atom.make((get): NoteDocument | null => {
    const activePath = get(activePathAtom);
    if (!activePath) return null;
    const result = get(activeNoteAtom);
    if (result._tag === "Success") {
      return result.value;
    }
    return Option.getOrElse(get.self<NoteDocument | null>(), () => null);
  });

  // Atom finalizer ties WebSocket subscription lifetime to the Atom registry without useEffect.
  const vaultEventsAtom = runtime.atom((get) =>
    Effect.gen(function* () {
      const client = yield* VaultClient.VaultClient;
      const unsubscribe = client.subscribe((event) => {
        get.registry.refresh(treeAtom);

        const refreshAll =
          event.changedPaths.length === 0 || event.changedPaths.some((p) => p === "");
        if (refreshAll) {
          for (const cachedPath of trackedNotePaths) {
            get.registry.refresh(noteByPathAtom(cachedPath));
          }
          return;
        }

        for (const changedPath of event.changedPaths) {
          if (trackedNotePaths.has(changedPath)) {
            get.registry.refresh(noteByPathAtom(changedPath));
          }
        }
      });
      get.addFinalizer(unsubscribe);
    }),
  );

  // Capture Cmd+P / Ctrl+P and Cmd+, / Ctrl+, globally via an Atom finalizer.
  const quickOpenShortcutAtom = Atom.make((get) => {
    if (typeof window === "undefined") return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "p") {
        event.preventDefault();
        event.stopPropagation();
        get.registry.set(quickOpenAtom, !get.registry.get(quickOpenAtom));
      } else if ((event.metaKey || event.ctrlKey) && event.key === ",") {
        event.preventDefault();
        event.stopPropagation();
        get.registry.set(settingsOpenAtom, !get.registry.get(settingsOpenAtom));
      }
    };
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    get.addFinalizer(() => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
    });
  });

  const refreshVaultAtom = Atom.fnSync((_: void, get) => {
    get.refresh(treeAtom);
    const active = get(activePathAtom);
    if (active) {
      get.refresh(noteByPathAtom(active));
    }
  });

  const prefetchNoteAtom = Atom.fnSync((notePath: string, get) => {
    if (!notePath) return;
    trackedNotePaths.add(notePath);
    get.registry.get(noteByPathAtom(notePath));
  });

  function expandFoldersInRegistry(get: Atom.FnContext, foldersToExpand: readonly string[]): void {
    if (foldersToExpand.length === 0) return;
    const currentExpanded = get(expandedFoldersAtom);
    const needsExpansion = foldersToExpand.some((folder) => !currentExpanded.includes(folder));
    if (needsExpansion) {
      const merged = new Set(currentExpanded);
      for (const folder of foldersToExpand) merged.add(folder);
      get.set(customExpandedFoldersAtom, [...merged]);
    }
  }

  const selectFileAtom = Atom.fnSync((nextPath: string, get) => {
    if (get(selectedPathAtom) === nextPath) return;
    get.set(selectedPathAtom, nextPath);
    trackedNotePaths.add(nextPath);
    expandFoldersInRegistry(get, collectAncestorFolders(nextPath));
    writeHashPath(nextPath);
  });

  const expandAllFoldersAtom = Atom.fnSync((_: void, get) => {
    get.set(customExpandedFoldersAtom, collectAllFolders(get(treeNodesAtom)));
  });

  const collapseAllFoldersAtom = Atom.fnSync((_: void, get) => {
    get.set(customExpandedFoldersAtom, []);
  });

  const createFileAtom = runtime.fn(
    Effect.fn("VaultStore.createFile")(function* (input: CreateFileRequest, get: Atom.FnContext) {
      const client = yield* VaultClient.VaultClient;
      const created = yield* client.createFile(input);
      trackedNotePaths.add(created.path);
      get.refresh(treeAtom);
      get.refresh(noteByPathAtom(created.path));
      get.set(selectedPathAtom, created.path);
      expandFoldersInRegistry(get, collectAncestorFolders(created.path));
      writeHashPath(created.path);
      return created;
    }),
  );

  const createFolderAtom = runtime.fn(
    Effect.fn("VaultStore.createFolder")(function* (
      input: CreateFolderRequest,
      get: Atom.FnContext,
    ) {
      const client = yield* VaultClient.VaultClient;
      const created = yield* client.createFolder(input);
      get.refresh(treeAtom);
      expandFoldersInRegistry(get, [...collectAncestorFolders(created.path), created.path]);
      return created;
    }),
  );

  const renameEntryAtom = runtime.fn(
    Effect.fn("VaultStore.renameEntry")(function* (input: RenameEntryRequest, get: Atom.FnContext) {
      const client = yield* VaultClient.VaultClient;
      const renamed = yield* client.renameEntry(input);
      get.refresh(treeAtom);

      const currentActive = get(activePathAtom);
      if (renamed.type === "file") {
        trackedNotePaths.delete(renamed.oldPath);
        trackedNotePaths.add(renamed.newPath);
        get.refresh(noteByPathAtom(renamed.newPath));
        if (currentActive === renamed.oldPath) {
          get.set(selectedPathAtom, renamed.newPath);
          writeHashPath(renamed.newPath);
        }
      } else {
        const prefix = `${renamed.oldPath}/`;
        const nextExpanded = get(expandedFoldersAtom).map((folder) =>
          folder === renamed.oldPath
            ? renamed.newPath
            : folder.startsWith(prefix)
              ? `${renamed.newPath}/${folder.slice(prefix.length)}`
              : folder,
        );
        get.set(customExpandedFoldersAtom, nextExpanded);

        if (currentActive?.startsWith(prefix)) {
          const updatedPath = `${renamed.newPath}/${currentActive.slice(prefix.length)}`;
          trackedNotePaths.delete(currentActive);
          trackedNotePaths.add(updatedPath);
          get.refresh(noteByPathAtom(updatedPath));
          get.set(selectedPathAtom, updatedPath);
          writeHashPath(updatedPath);
        }
      }

      return renamed;
    }),
  );

  const duplicateFileAtom = runtime.fn(
    Effect.fn("VaultStore.duplicateFile")(function* (notePath: string, get: Atom.FnContext) {
      const client = yield* VaultClient.VaultClient;
      const copy = yield* client.duplicateFile(notePath);
      trackedNotePaths.add(copy.path);
      get.refresh(treeAtom);
      get.refresh(noteByPathAtom(copy.path));
      get.set(selectedPathAtom, copy.path);
      expandFoldersInRegistry(get, collectAncestorFolders(copy.path));
      writeHashPath(copy.path);
      return copy;
    }),
  );

  const deleteEntryAtom = runtime.fn(
    Effect.fn("VaultStore.deleteEntry")(function* (entryPath: string, get: Atom.FnContext) {
      const client = yield* VaultClient.VaultClient;
      const deleted = yield* client.deleteEntry(entryPath);
      get.refresh(treeAtom);

      const currentActive = get(activePathAtom);
      if (deleted.type === "file") {
        trackedNotePaths.delete(deleted.deletedPath);
        if (currentActive === deleted.deletedPath) {
          get.set(selectedPathAtom, null);
          writeHashPath(null);
        }
      } else {
        const prefix = `${deleted.deletedPath}/`;
        for (const cached of trackedNotePaths) {
          if (cached.startsWith(prefix)) {
            trackedNotePaths.delete(cached);
          }
        }
        if (currentActive?.startsWith(prefix)) {
          get.set(selectedPathAtom, null);
          writeHashPath(null);
        }
      }

      return deleted;
    }),
  );

  return {
    treeAtom,
    vaultNameAtom,
    treeNodesAtom,
    filesAtom,
    filePathSetAtom,
    treeItemsAtom,
    activePathAtom,
    activeNoteAtom,
    displayedNoteAtom,
    expandedFoldersAtom,
    customExpandedFoldersAtom,
    sidebarCollapsedAtom,
    quickOpenAtom,
    settingsOpenAtom,
    vaultEventsAtom,
    quickOpenShortcutAtom,
    refreshVaultAtom,
    prefetchNoteAtom,
    selectFileAtom,
    expandAllFoldersAtom,
    collapseAllFoldersAtom,
    createFileAtom,
    createFolderAtom,
    renameEntryAtom,
    duplicateFileAtom,
    deleteEntryAtom,
  };
}

export type VaultStore = ReturnType<typeof createVaultStore>;

export const defaultVaultStore = createVaultStore();
