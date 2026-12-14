import { ensureNoteFilename, initialNoteContent, isHtmlFilename } from "@t3-obsidian/contracts";
import type {
  CreateFileRequest,
  CreateFolderRequest,
  NoteDocument,
  RenameEntryRequest,
  SaveNoteRequest,
  VaultFileNode,
  VaultTreeNode,
  VaultTreeResponse,
} from "@t3-obsidian/contracts";
import { createResizableController } from "@ui-sdk/react/resizable";
import type { TreeItemData } from "@ui-sdk/react/tree";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { AsyncResult, Atom, type AtomRegistry } from "effect/reactivity";
import type { NamePromptState } from "../components/VaultActionDialogs.tsx";
import * as VaultClient from "../api/VaultClient.ts";
import { resolveKeybindingCommand } from "../lib/keybindings.ts";
import {
  collectAllFolders,
  collectAncestorFolders,
  collectTopLevelFolders,
  dirnameVaultPath,
  findTreeNode,
  flattenFiles,
  hasTreePath,
  insertFileNode,
  insertFolderNode,
  joinVaultPath,
  pickNextActivePathAfterDelete,
  predictDuplicateFile,
  removeTreeNode,
  renameTreeNode,
  stripMarkdownExtension,
  toTreeItems,
  validateClientEntryName,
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

const SELF_ECHO_IN_FLIGHT_MS = 3000;
const SELF_ECHO_POST_COMMIT_MS = 1000;

interface SelfEchoRule {
  readonly id: number;
  readonly exactPaths: ReadonlySet<string>;
  readonly prefixes: readonly string[];
  expiresAt: number;
}

function createSelfEchoTracker() {
  let nextId = 1;
  const rules: SelfEchoRule[] = [];

  function prune(now: number): void {
    for (let i = rules.length - 1; i >= 0; i -= 1) {
      if (rules[i]!.expiresAt <= now) {
        rules.splice(i, 1);
      }
    }
  }

  return {
    register(exactPaths: readonly string[], prefixes: readonly string[] = []): number {
      const now = Date.now();
      prune(now);
      const id = nextId++;
      rules.push({
        id,
        exactPaths: new Set(exactPaths.filter(Boolean)),
        prefixes: prefixes.filter(Boolean),
        expiresAt: now + SELF_ECHO_IN_FLIGHT_MS,
      });
      return id;
    },
    extend(id: number, extraExactPaths: readonly string[] = []): void {
      const rule = rules.find((entry) => entry.id === id);
      if (!rule) return;
      rule.expiresAt = Date.now() + SELF_ECHO_POST_COMMIT_MS;
      for (const extra of extraExactPaths) {
        if (extra) (rule.exactPaths as Set<string>).add(extra);
      }
    },
    cancel(id: number): void {
      const idx = rules.findIndex((entry) => entry.id === id);
      if (idx !== -1) rules.splice(idx, 1);
    },
    consumeExternalPaths(changedPaths: readonly string[]): {
      readonly refreshAll: boolean;
      readonly externalPaths: readonly string[];
    } {
      if (changedPaths.length === 0 || changedPaths.some((p) => p === "")) {
        return { refreshAll: true, externalPaths: [] };
      }
      const now = Date.now();
      prune(now);

      const matchedRuleIds = new Set<number>();
      const externalPaths: string[] = [];

      for (const changedPath of changedPaths) {
        let matched = false;
        for (const rule of rules) {
          if (
            rule.exactPaths.has(changedPath) ||
            rule.prefixes.some(
              (prefix) => changedPath === prefix || changedPath.startsWith(`${prefix}/`),
            )
          ) {
            matched = true;
            matchedRuleIds.add(rule.id);
          }
        }
        if (!matched) {
          externalPaths.push(changedPath);
        }
      }

      if (matchedRuleIds.size > 0) {
        for (let i = rules.length - 1; i >= 0; i -= 1) {
          if (matchedRuleIds.has(rules[i]!.id)) {
            rules.splice(i, 1);
          }
        }
      }

      return { refreshAll: false, externalPaths };
    },
  };
}

function stripLeadingFrontmatter(raw: string): string {
  const normalized = raw.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) return raw;
  const endIndex = normalized.indexOf("\n---", 4);
  if (endIndex === -1) return raw;
  const afterClose = normalized.slice(endIndex + 4);
  if (afterClose.length > 0 && !afterClose.startsWith("\n")) return raw;
  return afterClose.replace(/^\n/, "");
}

function buildOptimisticNote(
  notePath: string,
  fileName: string,
  displayName: string,
  folder: string,
  rawContent: string,
): NoteDocument {
  return {
    path: notePath,
    name: fileName,
    displayName,
    folder,
    content: rawContent,
    rawContent,
    frontmatter: { tags: [], properties: {} },
    revision: `optimistic:${notePath}:${Date.now()}`,
    updatedAt: new Date().toISOString(),
  };
}

function rewriteNotePath(doc: NoteDocument, nextPath: string, nextName: string): NoteDocument {
  return {
    ...doc,
    path: nextPath,
    name: nextName,
    displayName: stripMarkdownExtension(nextName),
    folder: dirnameVaultPath(nextPath),
  };
}

export type NoteMode = "reading" | "live" | "edit";

export const SIDEBAR_PANEL_ID = "vault-sidebar";

export function createVaultStore(
  clientLayer: Layer.Layer<VaultClient.VaultClient> = VaultClient.layerLive,
) {
  const runtime = Atom.runtime(clientLayer);
  const sidebarResizable = createResizableController();
  const trackedNotePaths = new Set<string>();
  const selfEchoes = createSelfEchoTracker();

  const selectedPathAtom = Atom.make<string | null>(readHashPath());
  const customExpandedFoldersAtom = Atom.make<readonly string[] | null>(null);
  const sidebarCollapsedAtom = Atom.make(false);
  const htmlModeAtom = Atom.make<"reading" | "edit">("reading");
  const noteModeAtom = Atom.make<NoteMode>("reading");
  const quickOpenAtom = Atom.make(false);
  const settingsOpenAtom = Atom.make(false);
  const namePromptAtom = Atom.make<NamePromptState | null>(null);
  const mutationErrorAtom = Atom.make<string | null>(null);

  let treeGeneration = 0;
  interface LocalTreeOverride {
    readonly generation: number;
    readonly snapshot: VaultTreeResponse;
  }
  const localTreeOverrideAtom = Atom.make<LocalTreeOverride | null>(null);

  const fetchedTreeAtom: Atom.Atom<
    AsyncResult.AsyncResult<LocalTreeOverride, VaultClient.VaultRequestError>
  > = runtime.atom(
    Effect.gen(function* () {
      const generation = ++treeGeneration;
      const client = yield* VaultClient.VaultClient;
      const snapshot = yield* client.fetchTree;
      return { generation, snapshot };
    }),
  );

  const treeAtom: Atom.Atom<
    AsyncResult.AsyncResult<VaultTreeResponse, VaultClient.VaultRequestError>
  > = Atom.readable(
    (get) => {
      const fetched = get(fetchedTreeAtom);
      const local = get(localTreeOverrideAtom);

      if (fetched._tag === "Success") {
        if (local !== null && local.generation > fetched.value.generation) {
          return AsyncResult.success(local.snapshot, { waiting: fetched.waiting });
        }
        return AsyncResult.success(fetched.value.snapshot, { waiting: fetched.waiting });
      }

      const mappedFetched = AsyncResult.map(fetched, (entry) => entry.snapshot);
      if (local !== null) {
        if (mappedFetched._tag === "Failure") return mappedFetched;
        return AsyncResult.success(local.snapshot, { waiting: mappedFetched.waiting });
      }

      return mappedFetched;
    },
    (refresh) => {
      refresh(fetchedTreeAtom);
    },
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

  const seededNotesAtom = Atom.family((_notePath: string) =>
    Atom.make<NoteDocument | null>(null).pipe(Atom.setIdleTTL("5 minutes")),
  );

  const fetchedNoteByPathAtom = Atom.family((notePath: string) =>
    runtime
      .atom(
        Effect.gen(function* () {
          const client = yield* VaultClient.VaultClient;
          return yield* client.fetchNote(notePath);
        }),
      )
      .pipe(Atom.setIdleTTL("5 minutes")),
  );

  const noteByPathAtom = Atom.family((notePath: string) =>
    Atom.readable(
      (get): AsyncResult.AsyncResult<NoteDocument, VaultClient.VaultRequestError> => {
        const seeded = get(seededNotesAtom(notePath));
        if (seeded !== null) {
          return AsyncResult.success(seeded);
        }
        if (!get(filePathSetAtom).has(notePath)) {
          return AsyncResult.initial();
        }
        return get(fetchedNoteByPathAtom(notePath));
      },
      (refresh) => {
        refresh(fetchedNoteByPathAtom(notePath));
      },
    ).pipe(Atom.setIdleTTL("5 minutes")),
  );

  function readCachedNote(
    registry: AtomRegistry.AtomRegistry,
    notePath: string,
  ): NoteDocument | null {
    const seededAtom = seededNotesAtom(notePath);
    if (registry.has(seededAtom)) {
      const seeded = registry.get(seededAtom);
      if (seeded !== null) return seeded;
    }
    const fetchedAtom = fetchedNoteByPathAtom(notePath);
    if (registry.has(fetchedAtom)) {
      const fetched = registry.get(fetchedAtom);
      if (fetched._tag === "Success") return fetched.value;
    }
    return null;
  }

  function invalidateNote(registry: AtomRegistry.AtomRegistry, notePath: string): void {
    const seededAtom = seededNotesAtom(notePath);
    if (registry.has(seededAtom)) {
      registry.set(seededAtom, null);
    }
    const fetchedAtom = fetchedNoteByPathAtom(notePath);
    if (registry.has(fetchedAtom)) {
      registry.refresh(fetchedAtom);
    }
  }

  function markFetchedNoteStale(registry: AtomRegistry.AtomRegistry, notePath: string): void {
    const fetchedAtom = fetchedNoteByPathAtom(notePath);
    if (registry.has(fetchedAtom)) {
      registry.refresh(fetchedAtom);
    }
  }

  const activeNoteAtom = Atom.make(
    (get): AsyncResult.AsyncResult<NoteDocument | null, VaultClient.VaultRequestError> => {
      const path = get(activePathAtom);
      if (!path) return AsyncResult.success(null);
      trackedNotePaths.add(path);
      return get(noteByPathAtom(path));
    },
  );

  // Keep the previous note visible while an uncached note resolves, unless the previous note was deleted.
  const displayedNoteAtom = Atom.make((get): NoteDocument | null => {
    const activePath = get(activePathAtom);
    if (!activePath) return null;
    const result = get(activeNoteAtom);
    if (result._tag === "Success") {
      return result.value;
    }
    const previous = Option.getOrElse(get.self<NoteDocument | null>(), () => null);
    if (previous && get(filePathSetAtom).has(previous.path)) {
      return previous;
    }
    return null;
  });

  // Atom finalizer ties WebSocket subscription lifetime to the Atom registry without useEffect.
  const vaultEventsAtom = runtime.atom((get) =>
    Effect.gen(function* () {
      const client = yield* VaultClient.VaultClient;
      const unsubscribe = client.subscribe((event) => {
        const { refreshAll, externalPaths } = selfEchoes.consumeExternalPaths(event.changedPaths);
        if (!refreshAll && externalPaths.length === 0) {
          return;
        }

        get.registry.refresh(fetchedTreeAtom);

        if (refreshAll) {
          for (const cachedPath of trackedNotePaths) {
            invalidateNote(get.registry, cachedPath);
          }
          return;
        }

        for (const changedPath of externalPaths) {
          if (trackedNotePaths.has(changedPath) || get.registry.has(seededNotesAtom(changedPath))) {
            invalidateNote(get.registry, changedPath);
          }
        }
      });
      get.addFinalizer(unsubscribe);
    }),
  );

  function setSidebarCollapsedState(registry: AtomRegistry.AtomRegistry, collapsed: boolean): void {
    if (collapsed) {
      sidebarResizable.collapse(SIDEBAR_PANEL_ID);
    } else {
      sidebarResizable.expand(SIDEBAR_PANEL_ID);
    }
    registry.set(sidebarCollapsedAtom, collapsed);
  }

  const collapseSidebarAtom = Atom.fnSync((_: void, get) => {
    setSidebarCollapsedState(get.registry, true);
  });

  const expandSidebarAtom = Atom.fnSync((_: void, get) => {
    setSidebarCollapsedState(get.registry, false);
  });

  const toggleSidebarAtom = Atom.fnSync((_: void, get) => {
    setSidebarCollapsedState(get.registry, !get(sidebarCollapsedAtom));
  });

  // Capture global app keybindings in capture phase so browser print/bookmarks never hijack them.
  const keybindingsAtom = Atom.make((get) => {
    if (typeof window === "undefined") return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const command = resolveKeybindingCommand(event);
      if (command === null) return;
      event.preventDefault();
      event.stopPropagation();

      switch (command) {
        case "quick-open":
          get.registry.set(quickOpenAtom, !get.registry.get(quickOpenAtom));
          return;
        case "toggle-sidebar":
          setSidebarCollapsedState(get.registry, !get.registry.get(sidebarCollapsedAtom));
          return;
        case "new-file": {
          const active = get.registry.get(activePathAtom);
          const parentFolder = active ? dirnameVaultPath(active) : "";
          get.registry.set(quickOpenAtom, false);
          get.registry.set(namePromptAtom, { kind: "new-file", parentFolder });
          return;
        }
        case "open-settings":
          get.registry.set(settingsOpenAtom, !get.registry.get(settingsOpenAtom));
          return;
      }
    };
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    get.addFinalizer(() => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
    });
  });

  const clearMutationErrorAtom = Atom.fnSync((_: void, get) => {
    get.set(mutationErrorAtom, null);
  });

  const refreshVaultAtom = Atom.fnSync((_: void, get) => {
    get.set(mutationErrorAtom, null);
    get.refresh(fetchedTreeAtom);
    const active = get(activePathAtom);
    if (active) {
      invalidateNote(get.registry, active);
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

  function currentTreeSnapshot(get: Atom.FnContext): VaultTreeResponse | null {
    return AsyncResult.getOrElse(get(treeAtom), () => null);
  }

  function applyTreePatch(
    get: Atom.FnContext,
    updater: (snapshot: VaultTreeResponse) => VaultTreeResponse,
  ): { readonly previousOverride: LocalTreeOverride | null; readonly generation: number } {
    const previousOverride = get(localTreeOverrideAtom);
    const current = currentTreeSnapshot(get);
    const generation = ++treeGeneration;
    if (current !== null) {
      get.set(localTreeOverrideAtom, { generation, snapshot: updater(current) });
    }
    return { previousOverride, generation };
  }

  function rollbackTreePatch(
    get: Atom.FnContext,
    patch: { readonly previousOverride: LocalTreeOverride | null; readonly generation: number },
  ): void {
    if (patch.generation === treeGeneration) {
      get.set(localTreeOverrideAtom, patch.previousOverride);
    } else {
      get.refresh(fetchedTreeAtom);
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

  const saveNoteAtom = runtime.fn(
    Effect.fn("VaultStore.saveNote")(function* (input: SaveNoteRequest, get: Atom.FnContext) {
      const client = yield* VaultClient.VaultClient;
      const previousDoc = readCachedNote(get.registry, input.path);
      const echoId = selfEchoes.register([input.path]);

      if (previousDoc) {
        const optimisticDoc: NoteDocument = {
          ...previousDoc,
          rawContent: input.content,
          content: stripLeadingFrontmatter(input.content),
          revision: `optimistic:save:${input.path}:${Date.now()}`,
          updatedAt: new Date().toISOString(),
        };
        Atom.batch(() => {
          get.set(mutationErrorAtom, null);
          trackedNotePaths.add(input.path);
          get.set(seededNotesAtom(input.path), optimisticDoc);
        });
      }

      const saved = yield* client.saveNote(input).pipe(
        Effect.tapError((error) =>
          Effect.sync(() => {
            selfEchoes.cancel(echoId);
            Atom.batch(() => {
              get.set(mutationErrorAtom, error.message);
              if (previousDoc) {
                get.set(seededNotesAtom(input.path), previousDoc);
              }
            });
          }),
        ),
      );

      Atom.batch(() => {
        trackedNotePaths.add(saved.path);
        get.set(seededNotesAtom(saved.path), saved);
      });
      return saved;
    }),
    { concurrent: false },
  );

  const createFileAtom = runtime.fn(
    Effect.fn("VaultStore.createFile")(function* (input: CreateFileRequest, get: Atom.FnContext) {
      const client = yield* VaultClient.VaultClient;
      const trimmedName = input.name.trim();
      const parentFolder = input.parentFolder.trim();
      const canApplyOptimistically = validateClientEntryName(trimmedName) === null;

      let optimisticPath: string | null = null;
      let treePatch: {
        readonly previousOverride: LocalTreeOverride | null;
        readonly generation: number;
      } | null = null;
      const prevSelected = get(selectedPathAtom);
      const prevCustomExpanded = get(customExpandedFoldersAtom);
      let echoId: number | null = null;

      if (canApplyOptimistically) {
        const fileName = ensureNoteFilename(trimmedName);
        const displayName = stripMarkdownExtension(fileName);
        const targetPath = joinVaultPath(parentFolder, fileName);
        const currentTree = currentTreeSnapshot(get);

        if (currentTree === null || !hasTreePath(currentTree.tree, targetPath)) {
          optimisticPath = targetPath;
          echoId = selfEchoes.register([targetPath]);
          const optimisticDoc = buildOptimisticNote(
            targetPath,
            fileName,
            displayName,
            parentFolder,
            input.content ?? initialNoteContent(fileName),
          );

          Atom.batch(() => {
            get.set(mutationErrorAtom, null);
            treePatch = applyTreePatch(get, (snapshot) => {
              const inserted = insertFileNode(snapshot.tree, {
                type: "file",
                path: targetPath,
                name: fileName,
                displayName,
                folder: parentFolder,
              });
              return {
                ...snapshot,
                tree: inserted.nodes,
                fileCount: snapshot.fileCount + (inserted.added ? 1 : 0),
                generatedAt: new Date().toISOString(),
              };
            });

            trackedNotePaths.add(targetPath);
            get.set(seededNotesAtom(targetPath), optimisticDoc);
            if (isHtmlFilename(fileName)) get.set(htmlModeAtom, "edit");
            get.set(selectedPathAtom, targetPath);
            expandFoldersInRegistry(get, collectAncestorFolders(targetPath));
            writeHashPath(targetPath);
          });
        }
      }

      const created = yield* client.createFile(input).pipe(
        Effect.tapError((error) =>
          Effect.sync(() => {
            if (echoId !== null) selfEchoes.cancel(echoId);
            Atom.batch(() => {
              get.set(mutationErrorAtom, error.message);
              if (optimisticPath !== null) {
                trackedNotePaths.delete(optimisticPath);
                get.set(seededNotesAtom(optimisticPath), null);
                if (treePatch !== null) {
                  rollbackTreePatch(get, treePatch);
                }
                if (get(selectedPathAtom) === optimisticPath) {
                  get.set(selectedPathAtom, prevSelected);
                  writeHashPath(prevSelected);
                }
                get.set(customExpandedFoldersAtom, prevCustomExpanded);
              }
            });
          }),
        ),
      );

      if (echoId !== null) {
        selfEchoes.extend(echoId, [created.path]);
      } else {
        selfEchoes.register([created.path]);
      }

      Atom.batch(() => {
        trackedNotePaths.add(created.path);
        get.set(seededNotesAtom(created.path), created);
        if (optimisticPath !== created.path) {
          applyTreePatch(get, (snapshot) => {
            const cleaned = optimisticPath
              ? removeTreeNode(snapshot.tree, optimisticPath).nodes
              : snapshot.tree;
            const inserted = insertFileNode(cleaned, {
              type: "file",
              path: created.path,
              name: created.name,
              displayName: created.displayName,
              folder: created.folder,
            });
            return {
              ...snapshot,
              tree: inserted.nodes,
              fileCount: flattenFiles(inserted.nodes).length,
              generatedAt: new Date().toISOString(),
            };
          });
          if (optimisticPath) {
            trackedNotePaths.delete(optimisticPath);
            get.set(seededNotesAtom(optimisticPath), null);
          }
          get.set(selectedPathAtom, created.path);
          expandFoldersInRegistry(get, collectAncestorFolders(created.path));
          writeHashPath(created.path);
        }
      });

      return created;
    }),
    { concurrent: true },
  );

  const createFolderAtom = runtime.fn(
    Effect.fn("VaultStore.createFolder")(function* (
      input: CreateFolderRequest,
      get: Atom.FnContext,
    ) {
      const client = yield* VaultClient.VaultClient;
      const folderName = input.name.trim();
      const parentFolder = input.parentFolder.trim();
      const canApplyOptimistically = validateClientEntryName(folderName) === null;

      let optimisticPath: string | null = null;
      let treePatch: {
        readonly previousOverride: LocalTreeOverride | null;
        readonly generation: number;
      } | null = null;
      const prevCustomExpanded = get(customExpandedFoldersAtom);
      let echoId: number | null = null;

      if (canApplyOptimistically) {
        const targetPath = joinVaultPath(parentFolder, folderName);
        const currentTree = currentTreeSnapshot(get);

        if (currentTree === null || !hasTreePath(currentTree.tree, targetPath)) {
          optimisticPath = targetPath;
          echoId = selfEchoes.register([targetPath]);

          Atom.batch(() => {
            get.set(mutationErrorAtom, null);
            treePatch = applyTreePatch(get, (snapshot) => {
              const inserted = insertFolderNode(snapshot.tree, targetPath, folderName);
              return {
                ...snapshot,
                tree: inserted.nodes,
                generatedAt: new Date().toISOString(),
              };
            });
            expandFoldersInRegistry(get, [...collectAncestorFolders(targetPath), targetPath]);
          });
        }
      }

      const created = yield* client.createFolder(input).pipe(
        Effect.tapError((error) =>
          Effect.sync(() => {
            if (echoId !== null) selfEchoes.cancel(echoId);
            Atom.batch(() => {
              get.set(mutationErrorAtom, error.message);
              if (optimisticPath !== null) {
                if (treePatch !== null) {
                  rollbackTreePatch(get, treePatch);
                }
                get.set(customExpandedFoldersAtom, prevCustomExpanded);
              }
            });
          }),
        ),
      );

      if (echoId !== null) {
        selfEchoes.extend(echoId, [created.path]);
      } else {
        selfEchoes.register([created.path]);
      }

      if (optimisticPath !== created.path) {
        Atom.batch(() => {
          applyTreePatch(get, (snapshot) => {
            const inserted = insertFolderNode(snapshot.tree, created.path, created.name);
            return {
              ...snapshot,
              tree: inserted.nodes,
              generatedAt: new Date().toISOString(),
            };
          });
          expandFoldersInRegistry(get, [...collectAncestorFolders(created.path), created.path]);
        });
      }

      return created;
    }),
    { concurrent: true },
  );

  const renameEntryAtom = runtime.fn(
    Effect.fn("VaultStore.renameEntry")(function* (input: RenameEntryRequest, get: Atom.FnContext) {
      const client = yield* VaultClient.VaultClient;
      const trimmedName = input.newName.trim();
      const currentTree = currentTreeSnapshot(get);
      const existingNode = currentTree ? findTreeNode(currentTree.tree, input.path) : null;

      let optimisticNewPath: string | null = null;
      let treePatch: {
        readonly previousOverride: LocalTreeOverride | null;
        readonly generation: number;
      } | null = null;
      const prevSelected = get(selectedPathAtom);
      const prevCustomExpanded = get(customExpandedFoldersAtom);
      const movedCachedNotes: Array<{
        readonly oldPath: string;
        readonly newPath: string;
        readonly prevDoc: NoteDocument;
      }> = [];
      let echoId: number | null = null;

      if (existingNode !== null && validateClientEntryName(trimmedName) === null) {
        const targetName =
          existingNode.type === "file"
            ? ensureNoteFilename(trimmedName, existingNode.path)
            : trimmedName;
        const parentDir = dirnameVaultPath(existingNode.path);
        const targetPath = joinVaultPath(parentDir, targetName);

        if (targetPath !== existingNode.path && !hasTreePath(currentTree!.tree, targetPath)) {
          optimisticNewPath = targetPath;
          echoId =
            existingNode.type === "folder"
              ? selfEchoes.register(
                  [existingNode.path, targetPath],
                  [existingNode.path, targetPath],
                )
              : selfEchoes.register([existingNode.path, targetPath]);

          const currentActive = get(activePathAtom);

          Atom.batch(() => {
            get.set(mutationErrorAtom, null);
            treePatch = applyTreePatch(get, (snapshot) => {
              const renamed = renameTreeNode(
                snapshot.tree,
                existingNode.path,
                targetPath,
                targetName,
              );
              return {
                ...snapshot,
                tree: renamed.nodes,
                generatedAt: new Date().toISOString(),
              };
            });

            if (existingNode.type === "file") {
              const cached = readCachedNote(get.registry, existingNode.path);
              trackedNotePaths.delete(existingNode.path);
              trackedNotePaths.add(targetPath);
              if (cached) {
                movedCachedNotes.push({
                  oldPath: existingNode.path,
                  newPath: targetPath,
                  prevDoc: cached,
                });
                get.set(seededNotesAtom(existingNode.path), null);
                get.set(
                  seededNotesAtom(targetPath),
                  rewriteNotePath(cached, targetPath, targetName),
                );
              }
              if (currentActive === existingNode.path) {
                get.set(selectedPathAtom, targetPath);
                writeHashPath(targetPath);
              }
            } else {
              const oldPrefix = `${existingNode.path}/`;
              const nextExpanded = get(expandedFoldersAtom).map((folder) =>
                folder === existingNode.path
                  ? targetPath
                  : folder.startsWith(oldPrefix)
                    ? `${targetPath}/${folder.slice(oldPrefix.length)}`
                    : folder,
              );
              get.set(customExpandedFoldersAtom, nextExpanded);

              for (const tracked of Array.from(trackedNotePaths)) {
                if (tracked.startsWith(oldPrefix)) {
                  const nextFilePath = `${targetPath}/${tracked.slice(oldPrefix.length)}`;
                  const cached = readCachedNote(get.registry, tracked);
                  trackedNotePaths.delete(tracked);
                  trackedNotePaths.add(nextFilePath);
                  if (cached) {
                    movedCachedNotes.push({
                      oldPath: tracked,
                      newPath: nextFilePath,
                      prevDoc: cached,
                    });
                    get.set(seededNotesAtom(tracked), null);
                    get.set(
                      seededNotesAtom(nextFilePath),
                      rewriteNotePath(cached, nextFilePath, cached.name),
                    );
                  }
                }
              }

              if (currentActive?.startsWith(oldPrefix)) {
                const updatedPath = `${targetPath}/${currentActive.slice(oldPrefix.length)}`;
                get.set(selectedPathAtom, updatedPath);
                writeHashPath(updatedPath);
              }
            }
          });
        }
      }

      const renamed = yield* client.renameEntry(input).pipe(
        Effect.tapError((error) =>
          Effect.sync(() => {
            if (echoId !== null) selfEchoes.cancel(echoId);
            Atom.batch(() => {
              get.set(mutationErrorAtom, error.message);
              if (optimisticNewPath !== null) {
                if (treePatch !== null) {
                  rollbackTreePatch(get, treePatch);
                }
                for (const moved of movedCachedNotes) {
                  trackedNotePaths.delete(moved.newPath);
                  trackedNotePaths.add(moved.oldPath);
                  get.set(seededNotesAtom(moved.newPath), null);
                  get.set(seededNotesAtom(moved.oldPath), moved.prevDoc);
                }
                get.set(selectedPathAtom, prevSelected);
                writeHashPath(prevSelected);
                get.set(customExpandedFoldersAtom, prevCustomExpanded);
              }
            });
          }),
        ),
      );

      if (echoId !== null) {
        selfEchoes.extend(echoId, [renamed.oldPath, renamed.newPath]);
      } else {
        selfEchoes.register(
          [renamed.oldPath, renamed.newPath],
          renamed.type === "folder" ? [renamed.oldPath, renamed.newPath] : [],
        );
      }

      if (optimisticNewPath !== renamed.newPath) {
        const nextName = renamed.newPath.includes("/")
          ? renamed.newPath.slice(renamed.newPath.lastIndexOf("/") + 1)
          : renamed.newPath;
        const currentActive = get(activePathAtom);

        Atom.batch(() => {
          applyTreePatch(get, (snapshot) => {
            const patched = renameTreeNode(
              snapshot.tree,
              renamed.oldPath,
              renamed.newPath,
              nextName,
            );
            return {
              ...snapshot,
              tree: patched.nodes,
              generatedAt: new Date().toISOString(),
            };
          });

          if (renamed.type === "file") {
            const cached = readCachedNote(get.registry, renamed.oldPath);
            trackedNotePaths.delete(renamed.oldPath);
            trackedNotePaths.add(renamed.newPath);
            if (cached) {
              get.set(seededNotesAtom(renamed.oldPath), null);
              get.set(
                seededNotesAtom(renamed.newPath),
                rewriteNotePath(cached, renamed.newPath, nextName),
              );
            }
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
              get.set(selectedPathAtom, updatedPath);
              writeHashPath(updatedPath);
            }
          }
        });
      }

      for (const moved of movedCachedNotes) {
        markFetchedNoteStale(get.registry, moved.oldPath);
      }

      return renamed;
    }),
    { concurrent: true },
  );

  const duplicateFileAtom = runtime.fn(
    Effect.fn("VaultStore.duplicateFile")(function* (notePath: string, get: Atom.FnContext) {
      const client = yield* VaultClient.VaultClient;
      const sourceDoc = readCachedNote(get.registry, notePath);

      let optimisticPath: string | null = null;
      let treePatch: {
        readonly previousOverride: LocalTreeOverride | null;
        readonly generation: number;
      } | null = null;
      const prevSelected = get(selectedPathAtom);
      const prevCustomExpanded = get(customExpandedFoldersAtom);
      let echoId: number | null = null;

      if (sourceDoc !== null) {
        const predicted = predictDuplicateFile(notePath, get(filePathSetAtom));
        optimisticPath = predicted.path;
        echoId = selfEchoes.register([predicted.path]);

        const optimisticCopy: NoteDocument = {
          ...sourceDoc,
          path: predicted.path,
          name: predicted.name,
          displayName: predicted.displayName,
          folder: predicted.folder,
          revision: `optimistic:${predicted.path}:${Date.now()}`,
          updatedAt: new Date().toISOString(),
        };

        Atom.batch(() => {
          get.set(mutationErrorAtom, null);
          treePatch = applyTreePatch(get, (snapshot) => {
            const inserted = insertFileNode(snapshot.tree, predicted);
            return {
              ...snapshot,
              tree: inserted.nodes,
              fileCount: snapshot.fileCount + (inserted.added ? 1 : 0),
              generatedAt: new Date().toISOString(),
            };
          });

          trackedNotePaths.add(predicted.path);
          get.set(seededNotesAtom(predicted.path), optimisticCopy);
          get.set(selectedPathAtom, predicted.path);
          expandFoldersInRegistry(get, collectAncestorFolders(predicted.path));
          writeHashPath(predicted.path);
        });
      }

      const copy = yield* client.duplicateFile(notePath).pipe(
        Effect.tapError((error) =>
          Effect.sync(() => {
            if (echoId !== null) selfEchoes.cancel(echoId);
            Atom.batch(() => {
              get.set(mutationErrorAtom, error.message);
              if (optimisticPath !== null) {
                trackedNotePaths.delete(optimisticPath);
                get.set(seededNotesAtom(optimisticPath), null);
                if (treePatch !== null) {
                  rollbackTreePatch(get, treePatch);
                }
                if (get(selectedPathAtom) === optimisticPath) {
                  get.set(selectedPathAtom, prevSelected);
                  writeHashPath(prevSelected);
                }
                get.set(customExpandedFoldersAtom, prevCustomExpanded);
              }
            });
          }),
        ),
      );

      if (echoId !== null) {
        selfEchoes.extend(echoId, [copy.path]);
      } else {
        selfEchoes.register([copy.path]);
      }

      Atom.batch(() => {
        trackedNotePaths.add(copy.path);
        get.set(seededNotesAtom(copy.path), copy);

        if (optimisticPath !== copy.path) {
          applyTreePatch(get, (snapshot) => {
            const base = optimisticPath
              ? removeTreeNode(snapshot.tree, optimisticPath).nodes
              : snapshot.tree;
            const inserted = insertFileNode(base, {
              type: "file",
              path: copy.path,
              name: copy.name,
              displayName: copy.displayName,
              folder: copy.folder,
            });
            return {
              ...snapshot,
              tree: inserted.nodes,
              fileCount: flattenFiles(inserted.nodes).length,
              generatedAt: new Date().toISOString(),
            };
          });
          if (optimisticPath) {
            trackedNotePaths.delete(optimisticPath);
            get.set(seededNotesAtom(optimisticPath), null);
          }
          get.set(selectedPathAtom, copy.path);
          expandFoldersInRegistry(get, collectAncestorFolders(copy.path));
          writeHashPath(copy.path);
        }
      });

      return copy;
    }),
    { concurrent: true },
  );

  const deleteEntryAtom = runtime.fn(
    Effect.fn("VaultStore.deleteEntry")(function* (entryPath: string, get: Atom.FnContext) {
      const client = yield* VaultClient.VaultClient;
      const currentTree = currentTreeSnapshot(get);
      const existingNode = currentTree ? findTreeNode(currentTree.tree, entryPath) : null;
      const prevFiles = get(filesAtom);
      const prevActive = get(activePathAtom);
      const prevSelected = get(selectedPathAtom);
      const prevCustomExpanded = get(customExpandedFoldersAtom);

      let treePatch: {
        readonly previousOverride: LocalTreeOverride | null;
        readonly generation: number;
      } | null = null;
      const removedNotes: Array<{ readonly path: string; readonly doc: NoteDocument | null }> = [];
      const removedType = existingNode?.type ?? null;
      let echoId: number | null = null;

      if (removedType !== null) {
        echoId =
          removedType === "folder"
            ? selfEchoes.register([entryPath], [entryPath])
            : selfEchoes.register([entryPath]);

        const prefix = `${entryPath}/`;
        const affectedPaths =
          removedType === "file"
            ? [entryPath]
            : prevFiles.filter((file) => file.path.startsWith(prefix)).map((file) => file.path);

        const activeWasDeleted =
          prevActive !== null &&
          (removedType === "file" ? prevActive === entryPath : prevActive.startsWith(prefix));
        const nextActivePath = activeWasDeleted
          ? pickNextActivePathAfterDelete(prevFiles, entryPath, removedType)
          : prevSelected;

        for (const p of affectedPaths) {
          removedNotes.push({ path: p, doc: readCachedNote(get.registry, p) });
        }

        Atom.batch(() => {
          get.set(mutationErrorAtom, null);
          treePatch = applyTreePatch(get, (snapshot) => {
            const removed = removeTreeNode(snapshot.tree, entryPath);
            return {
              ...snapshot,
              tree: removed.nodes,
              fileCount: Math.max(0, snapshot.fileCount - removed.removedFileCount),
              generatedAt: new Date().toISOString(),
            };
          });

          for (const entry of removedNotes) {
            trackedNotePaths.delete(entry.path);
          }

          if (removedType === "folder" && prevCustomExpanded !== null) {
            get.set(
              customExpandedFoldersAtom,
              prevCustomExpanded.filter(
                (folder) => folder !== entryPath && !folder.startsWith(prefix),
              ),
            );
          }

          if (activeWasDeleted) {
            get.set(selectedPathAtom, nextActivePath);
            writeHashPath(nextActivePath);
          }
        });

        // Clear seeded and fetched caches after activePathAtom has switched away so no 404 GET /api/note fires.
        for (const entry of removedNotes) {
          if (get.registry.has(seededNotesAtom(entry.path))) {
            get.set(seededNotesAtom(entry.path), null);
          }
          markFetchedNoteStale(get.registry, entry.path);
        }
      }

      const deleted = yield* client.deleteEntry(entryPath).pipe(
        Effect.tapError((error) =>
          Effect.sync(() => {
            if (echoId !== null) selfEchoes.cancel(echoId);
            Atom.batch(() => {
              get.set(mutationErrorAtom, error.message);
              if (removedType !== null) {
                for (const entry of removedNotes) {
                  if (entry.doc) {
                    trackedNotePaths.add(entry.path);
                    get.set(seededNotesAtom(entry.path), entry.doc);
                  }
                }
                if (treePatch !== null) {
                  rollbackTreePatch(get, treePatch);
                }
                get.set(selectedPathAtom, prevSelected);
                writeHashPath(prevSelected);
                get.set(customExpandedFoldersAtom, prevCustomExpanded);
              }
            });
          }),
        ),
      );

      if (echoId !== null) {
        selfEchoes.extend(echoId, [deleted.deletedPath]);
      } else {
        selfEchoes.register(
          [deleted.deletedPath],
          deleted.type === "folder" ? [deleted.deletedPath] : [],
        );
      }

      if (removedType === null) {
        const prefix = `${deleted.deletedPath}/`;
        const currentActive = get(activePathAtom);
        const activeWasDeleted =
          currentActive !== null &&
          (deleted.type === "file"
            ? currentActive === deleted.deletedPath
            : currentActive.startsWith(prefix));
        const nextActivePath = activeWasDeleted
          ? pickNextActivePathAfterDelete(get(filesAtom), deleted.deletedPath, deleted.type)
          : get(selectedPathAtom);

        Atom.batch(() => {
          applyTreePatch(get, (snapshot) => {
            const removed = removeTreeNode(snapshot.tree, deleted.deletedPath);
            return {
              ...snapshot,
              tree: removed.nodes,
              fileCount: Math.max(0, snapshot.fileCount - removed.removedFileCount),
              generatedAt: new Date().toISOString(),
            };
          });
          if (activeWasDeleted) {
            get.set(selectedPathAtom, nextActivePath);
            writeHashPath(nextActivePath);
          }
        });
      }

      return deleted;
    }),
    { concurrent: true },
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
    sidebarResizable,
    sidebarCollapsedAtom,
    noteModeAtom,
    htmlModeAtom,
    collapseSidebarAtom,
    expandSidebarAtom,
    toggleSidebarAtom,
    quickOpenAtom,
    settingsOpenAtom,
    namePromptAtom,
    mutationErrorAtom,
    clearMutationErrorAtom,
    vaultEventsAtom,
    keybindingsAtom,
    refreshVaultAtom,
    prefetchNoteAtom,
    selectFileAtom,
    expandAllFoldersAtom,
    collapseAllFoldersAtom,
    saveNoteAtom,
    createFileAtom,
    createFolderAtom,
    renameEntryAtom,
    duplicateFileAtom,
    deleteEntryAtom,
  };
}

export type VaultStore = ReturnType<typeof createVaultStore>;

export const defaultVaultStore = createVaultStore();
