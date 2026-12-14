import type { NoteDocument, VaultTreeResponse } from "@t3-obsidian/contracts";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";
import { AsyncResult, Atom } from "effect/reactivity";
import * as VaultClient from "../api/VaultClient.ts";
import { collectAncestorFolders, collectTopLevelFolders, flattenFiles } from "../lib/vaultTree.ts";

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

export function formatAsyncError(cause: Cause.Cause<unknown>): string {
  const squashed = Cause.squash(cause);
  return squashed instanceof Error ? squashed.message : "Failed to load vault data.";
}

export function createVaultStore(
  clientLayer: Layer.Layer<VaultClient.VaultClient> = VaultClient.layerLive,
) {
  const runtime = Atom.runtime(clientLayer);

  const selectedPathAtom = Atom.make<string | null>(readHashPath());
  const customExpandedFoldersAtom = Atom.make<readonly string[] | null>(null);
  const sidebarCollapsedAtom = Atom.make(false);
  const quickOpenAtom = Atom.make(false);

  const treeAtom: Atom.Atom<
    AsyncResult.AsyncResult<VaultTreeResponse, VaultClient.VaultRequestError>
  > = runtime.atom(
    Effect.gen(function* () {
      const client = yield* VaultClient.VaultClient;
      return yield* client.fetchTree;
    }),
  );

  const activePathAtom = Atom.make((get): string | null => {
    const treeResult = get(treeAtom);
    const snapshot = AsyncResult.getOrElse(treeResult, () => null);
    if (!snapshot) return null;

    const files = flattenFiles(snapshot.tree);
    const selected = get(selectedPathAtom);
    if (selected && files.some((file) => file.path === selected)) {
      return selected;
    }
    return files[0]?.path ?? null;
  });

  const expandedFoldersAtom = Atom.make((get): readonly string[] => {
    const custom = get(customExpandedFoldersAtom);
    if (custom !== null) return custom;

    const treeResult = get(treeAtom);
    const snapshot = AsyncResult.getOrElse(treeResult, () => null);
    if (!snapshot) return [];

    const expanded = new Set(collectTopLevelFolders(snapshot.tree));
    const active = get(activePathAtom);
    if (active) {
      for (const folder of collectAncestorFolders(active)) {
        expanded.add(folder);
      }
    }
    return [...expanded];
  });

  const activeNoteAtom: Atom.Atom<
    AsyncResult.AsyncResult<NoteDocument | null, VaultClient.VaultRequestError>
  > = runtime.atom((get) =>
    Effect.gen(function* () {
      const path = get(activePathAtom);
      if (!path) return null;
      const client = yield* VaultClient.VaultClient;
      return yield* client.fetchNote(path);
    }),
  );

  // Atom finalizer ties WebSocket subscription lifetime to the Atom registry without useEffect.
  const vaultEventsAtom = runtime.atom((get) =>
    Effect.gen(function* () {
      const client = yield* VaultClient.VaultClient;
      const unsubscribe = client.subscribe(() => {
        get.registry.refresh(treeAtom);
        get.registry.refresh(activeNoteAtom);
      });
      get.addFinalizer(unsubscribe);
    }),
  );

  // Capture Cmd+P / Ctrl+P globally via an Atom finalizer so browser print never hijacks it.
  const quickOpenShortcutAtom = Atom.make((get) => {
    if (typeof window === "undefined") return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "p") {
        event.preventDefault();
        event.stopPropagation();
        get.registry.set(quickOpenAtom, !get.registry.get(quickOpenAtom));
      }
    };
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    get.addFinalizer(() => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
    });
  });

  const selectFileAtom = Atom.fnSync((nextPath: string, get) => {
    get.set(selectedPathAtom, nextPath);
    const ancestors = collectAncestorFolders(nextPath);
    if (ancestors.length > 0) {
      const currentExpanded = get(expandedFoldersAtom);
      const merged = new Set(currentExpanded);
      for (const folder of ancestors) merged.add(folder);
      get.set(customExpandedFoldersAtom, [...merged]);
    }
    if (typeof window !== "undefined") {
      const targetHash = `#${encodeURIComponent(nextPath)}`;
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, "", targetHash);
      }
    }
  });

  return {
    treeAtom,
    activePathAtom,
    activeNoteAtom,
    expandedFoldersAtom,
    customExpandedFoldersAtom,
    sidebarCollapsedAtom,
    quickOpenAtom,
    vaultEventsAtom,
    quickOpenShortcutAtom,
    selectFileAtom,
  };
}

export type VaultStore = ReturnType<typeof createVaultStore>;

export const defaultVaultStore = createVaultStore();
