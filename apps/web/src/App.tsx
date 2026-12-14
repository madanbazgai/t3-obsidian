"use client";

import {
  RegistryProvider,
  useAtom,
  useAtomMount,
  useAtomSet,
  useAtomValue,
} from "@effect/atom-react";
import { Button } from "@ui-sdk/react/button";
import { AsyncResult } from "effect/reactivity";
import { PanelLeftOpenIcon } from "lucide-react";
import { useTransition } from "react";
import { MarkdownPreview } from "./components/MarkdownPreview.tsx";
import { QuickSwitcherDialog } from "./components/QuickSwitcherDialog.tsx";
import { VaultSidebar } from "./components/VaultSidebar.tsx";
import { flattenFiles } from "./lib/vaultTree.ts";
import { defaultVaultStore, formatAsyncError, type VaultStore } from "./state/vaultAtoms.ts";

function VaultShell({ store }: { readonly store: VaultStore }) {
  useAtomMount(store.vaultEventsAtom);
  useAtomMount(store.quickOpenShortcutAtom);

  const treeResult = useAtomValue(store.treeAtom);
  const activePath = useAtomValue(store.activePathAtom);
  const noteResult = useAtomValue(store.activeNoteAtom);
  const expandedFolders = useAtomValue(store.expandedFoldersAtom);
  const setExpandedFolders = useAtomSet(store.customExpandedFoldersAtom);
  const [sidebarCollapsed, setSidebarCollapsed] = useAtom(store.sidebarCollapsedAtom);
  const [quickOpen, setQuickOpen] = useAtom(store.quickOpenAtom);
  const selectFileInStore = useAtomSet(store.selectFileAtom);
  const [, startTransition] = useTransition();

  const snapshot = AsyncResult.getOrElse(treeResult, () => null);
  const vaultName = snapshot?.vaultName ?? "Vault";
  const tree = snapshot?.tree ?? [];
  const files = flattenFiles(tree);
  const filePathSet = new Set(files.map((file) => file.path));

  const activeNote = AsyncResult.getOrElse(noteResult, () => null);
  const loadingNote = treeResult.waiting || noteResult.waiting;
  const error =
    treeResult._tag === "Failure"
      ? formatAsyncError(treeResult.cause)
      : noteResult._tag === "Failure"
        ? formatAsyncError(noteResult.cause)
        : null;

  function selectFile(nextPath: string) {
    startTransition(() => {
      selectFileInStore(nextPath);
    });
  }

  return (
    <QuickSwitcherDialog
      open={quickOpen}
      files={files}
      onOpenChange={setQuickOpen}
      onSelectFile={selectFile}
    >
      {(quickOpenTrigger) => (
        <div className="flex h-full w-full overflow-hidden bg-[var(--vault-surface-bg)]">
          <VaultSidebar
            vaultName={vaultName}
            tree={tree}
            filePathSet={filePathSet}
            activePath={activePath}
            expandedFolders={expandedFolders}
            collapsed={sidebarCollapsed}
            quickOpenTrigger={quickOpenTrigger}
            onExpandedChange={setExpandedFolders}
            onSelectFile={selectFile}
            onCollapse={() => setSidebarCollapsed(true)}
          />

          <main className="relative min-h-0 min-w-0 flex-1 overflow-y-auto">
            {sidebarCollapsed ? (
              <div className="fixed top-3 left-3 z-10 flex items-center gap-1">
                <Button
                  aria-label="Show sidebar"
                  onClick={() => setSidebarCollapsed(false)}
                  className="h-7 w-7 bg-[var(--vault-sidebar-bg)] p-0 text-[var(--ui-muted-foreground)] shadow-sm hover:text-[var(--ui-foreground)]"
                >
                  <PanelLeftOpenIcon className="size-3.5" aria-hidden="true" />
                </Button>
                {quickOpenTrigger}
              </div>
            ) : null}

            <MarkdownPreview
              note={activeNote}
              loading={loadingNote}
              error={error}
              files={files}
              onOpenNote={selectFile}
            />
          </main>
        </div>
      )}
    </QuickSwitcherDialog>
  );
}

export function App({ store = defaultVaultStore }: { readonly store?: VaultStore }) {
  return (
    <RegistryProvider>
      <VaultShell store={store} />
    </RegistryProvider>
  );
}
