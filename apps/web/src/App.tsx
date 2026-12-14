"use client";

import {
  RegistryProvider,
  useAtom,
  useAtomMount,
  useAtomSet,
  useAtomValue,
} from "@effect/atom-react";
import { Button } from "@ui-sdk/react/button";
import { createDialogController } from "@ui-sdk/react/dialog";
import { createMenuController } from "@ui-sdk/react/menu";
import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
  createResizableController,
} from "@ui-sdk/react/resizable";
import * as Exit from "effect/Exit";
import { PanelLeftOpenIcon } from "lucide-react";
import { useRef, useState } from "react";
import { MarkdownPreview } from "./components/MarkdownPreview.tsx";
import { QuickSwitcherDialog } from "./components/QuickSwitcherDialog.tsx";
import { SettingsDialog } from "./components/SettingsDialog.tsx";
import {
  VaultActionDialogs,
  type DeletePromptState,
  type NamePromptState,
} from "./components/VaultActionDialogs.tsx";
import {
  VaultContextMenu,
  type VaultContextAction,
  type VaultContextTarget,
} from "./components/VaultContextMenu.tsx";
import { VaultSidebar } from "./components/VaultSidebar.tsx";
import { defaultAppearanceStore, type AppearanceStore } from "./state/appearanceAtoms.ts";
import { defaultVaultStore, formatAsyncError, type VaultStore } from "./state/vaultAtoms.ts";

const SIDEBAR_PANEL_ID = "vault-sidebar";

function copyToClipboard(text: string): void {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(text).catch(() => {});
  }
}

function VaultShell({
  store,
  appearanceStore,
}: {
  readonly store: VaultStore;
  readonly appearanceStore: AppearanceStore;
}) {
  useAtomMount(store.vaultEventsAtom);
  useAtomMount(store.quickOpenShortcutAtom);
  useAtomMount(appearanceStore.appearanceSyncAtom);
  useAtomMount(appearanceStore.systemAppearanceListenerAtom);

  const treeResult = useAtomValue(store.treeAtom);
  const vaultName = useAtomValue(store.vaultNameAtom);
  const tree = useAtomValue(store.treeNodesAtom);
  const files = useAtomValue(store.filesAtom);
  const filePathSet = useAtomValue(store.filePathSetAtom);
  const treeItems = useAtomValue(store.treeItemsAtom);
  const activePath = useAtomValue(store.activePathAtom);
  const noteResult = useAtomValue(store.activeNoteAtom);
  const displayedNote = useAtomValue(store.displayedNoteAtom);
  const expandedFolders = useAtomValue(store.expandedFoldersAtom);
  const setExpandedFolders = useAtomSet(store.customExpandedFoldersAtom);
  const [sidebarCollapsed, setSidebarCollapsed] = useAtom(store.sidebarCollapsedAtom);
  const [quickOpen, setQuickOpen] = useAtom(store.quickOpenAtom);
  const [settingsOpen, setSettingsOpen] = useAtom(store.settingsOpenAtom);
  const selectFileInStore = useAtomSet(store.selectFileAtom);
  const prefetchNote = useAtomSet(store.prefetchNoteAtom);
  const refreshVault = useAtomSet(store.refreshVaultAtom);
  const expandAllFolders = useAtomSet(store.expandAllFoldersAtom);
  const collapseAllFolders = useAtomSet(store.collapseAllFoldersAtom);

  const colorScheme = useAtomValue(appearanceStore.colorSchemeAtom);
  const lightTheme = useAtomValue(appearanceStore.lightThemeAtom);
  const darkTheme = useAtomValue(appearanceStore.darkThemeAtom);
  const setColorScheme = useAtomSet(appearanceStore.setColorSchemeAtom);
  const setLightTheme = useAtomSet(appearanceStore.setLightThemeAtom);
  const setDarkTheme = useAtomSet(appearanceStore.setDarkThemeAtom);
  const setThemeForBoth = useAtomSet(appearanceStore.setThemeForBothAtom);

  const createFile = useAtomSet(store.createFileAtom, { mode: "promiseExit" });
  const createFolder = useAtomSet(store.createFolderAtom, { mode: "promiseExit" });
  const renameEntry = useAtomSet(store.renameEntryAtom, { mode: "promiseExit" });
  const duplicateFile = useAtomSet(store.duplicateFileAtom, { mode: "promiseExit" });
  const deleteEntry = useAtomSet(store.deleteEntryAtom, { mode: "promiseExit" });

  const [resizable] = useState(createResizableController);
  const [contextMenu] = useState(() => createMenuController<VaultContextTarget>());
  const [settingsDialog] = useState(() => createDialogController());
  const [namePrompt, setNamePrompt] = useState<NamePromptState | null>(null);
  const [deletePrompt, setDeletePrompt] = useState<DeletePromptState | null>(null);
  const mainRef = useRef<HTMLElement>(null);

  const loadingInitial = displayedNote === null && (treeResult.waiting || noteResult.waiting);
  const error =
    treeResult._tag === "Failure"
      ? formatAsyncError(treeResult.cause)
      : noteResult._tag === "Failure"
        ? formatAsyncError(noteResult.cause)
        : null;

  function selectFile(nextPath: string) {
    selectFileInStore(nextPath);
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
  }

  function handleCollapseSidebar() {
    resizable.collapse(SIDEBAR_PANEL_ID);
    setSidebarCollapsed(true);
  }

  function handleExpandSidebar() {
    resizable.expand(SIDEBAR_PANEL_ID);
    setSidebarCollapsed(false);
  }

  function handleContextAction(action: VaultContextAction, target: VaultContextTarget) {
    switch (action) {
      case "new-file": {
        const parentFolder =
          target.kind === "folder" ? target.path : target.kind === "file" ? target.folder : "";
        setNamePrompt({ kind: "new-file", parentFolder });
        return;
      }
      case "new-folder": {
        const parentFolder =
          target.kind === "folder" ? target.path : target.kind === "file" ? target.folder : "";
        setNamePrompt({ kind: "new-folder", parentFolder });
        return;
      }
      case "duplicate": {
        if (target.kind === "file") {
          void duplicateFile(target.path);
        }
        return;
      }
      case "rename": {
        if (target.kind === "file") {
          setNamePrompt({
            kind: "rename",
            entryType: "file",
            path: target.path,
            currentName: target.displayName,
          });
        } else if (target.kind === "folder") {
          setNamePrompt({
            kind: "rename",
            entryType: "folder",
            path: target.path,
            currentName: target.name,
          });
        }
        return;
      }
      case "copy-path": {
        if (target.kind !== "root") {
          copyToClipboard(target.path);
        }
        return;
      }
      case "copy-wikilink": {
        if (target.kind === "file") {
          copyToClipboard(`[[${target.displayName}]]`);
        }
        return;
      }
      case "delete": {
        if (target.kind === "file") {
          setDeletePrompt({ entryType: "file", path: target.path, name: target.name });
        } else if (target.kind === "folder") {
          setDeletePrompt({ entryType: "folder", path: target.path, name: target.name });
        }
        return;
      }
      case "expand-all":
        expandAllFolders(undefined);
        return;
      case "collapse-all":
        collapseAllFolders(undefined);
        return;
    }
  }

  async function handleSubmitNamePrompt(
    prompt: NamePromptState,
    value: string,
  ): Promise<string | null> {
    if (prompt.kind === "new-file") {
      const exit = await createFile({ parentFolder: prompt.parentFolder, name: value });
      if (Exit.isFailure(exit)) return formatAsyncError(exit.cause);
      setNamePrompt(null);
      return null;
    }
    if (prompt.kind === "new-folder") {
      const exit = await createFolder({ parentFolder: prompt.parentFolder, name: value });
      if (Exit.isFailure(exit)) return formatAsyncError(exit.cause);
      setNamePrompt(null);
      return null;
    }
    const exit = await renameEntry({ path: prompt.path, newName: value });
    if (Exit.isFailure(exit)) return formatAsyncError(exit.cause);
    setNamePrompt(null);
    return null;
  }

  async function handleConfirmDelete(prompt: DeletePromptState): Promise<void> {
    await deleteEntry(prompt.path);
  }

  return (
    <>
      <QuickSwitcherDialog
        open={quickOpen}
        files={files}
        onOpenChange={setQuickOpen}
        onSelectFile={selectFile}
        onPrefetchFile={prefetchNote}
      >
        {(quickOpenTrigger) => (
          <Resizable
            autoSaveId="t3-obsidian-sidebar"
            controller={resizable}
            onLayoutChange={() => {
              const collapsed = resizable.isCollapsed(SIDEBAR_PANEL_ID);
              if (collapsed !== sidebarCollapsed) {
                setSidebarCollapsed(collapsed);
              }
            }}
            className="vault-resizable h-full w-full bg-[var(--vault-surface-bg)]"
          >
            <ResizablePanel
              id={SIDEBAR_PANEL_ID}
              defaultSize="240px"
              minSize="180px"
              maxSize="440px"
              collapsible
            >
              <VaultSidebar
                vaultName={vaultName}
                tree={tree}
                items={treeItems}
                filePathSet={filePathSet}
                activePath={activePath}
                expandedFolders={expandedFolders}
                quickOpenTrigger={quickOpenTrigger}
                settingsDialog={settingsDialog}
                refreshing={treeResult.waiting}
                contextMenu={contextMenu}
                onExpandedChange={setExpandedFolders}
                onSelectFile={selectFile}
                onPrefetchFile={prefetchNote}
                onCollapse={handleCollapseSidebar}
                onRefreshVault={() => refreshVault(undefined)}
              />
            </ResizablePanel>

            <ResizableHandle aria-label="Resize sidebar" className="vault-resize-handle" />

            <ResizablePanel id="vault-content" minSize={40}>
              <main ref={mainRef} className="relative h-full min-h-0 min-w-0 overflow-y-auto">
                {sidebarCollapsed ? (
                  <div className="fixed top-3 left-3 z-10 flex items-center gap-1">
                    <Button
                      aria-label="Show sidebar"
                      onClick={handleExpandSidebar}
                      className="h-7 w-7 bg-[var(--vault-sidebar-bg)] p-0 text-[var(--ui-muted-foreground)] shadow-sm hover:text-[var(--ui-foreground)]"
                    >
                      <PanelLeftOpenIcon className="size-3.5" aria-hidden="true" />
                    </Button>
                    {quickOpenTrigger}
                  </div>
                ) : null}

                <MarkdownPreview
                  note={displayedNote}
                  loading={loadingInitial}
                  error={error}
                  files={files}
                  onOpenNote={selectFile}
                  onPrefetchNote={prefetchNote}
                />
              </main>
            </ResizablePanel>
          </Resizable>
        )}
      </QuickSwitcherDialog>

      <SettingsDialog
        controller={settingsDialog}
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        colorScheme={colorScheme}
        lightTheme={lightTheme}
        darkTheme={darkTheme}
        onColorSchemeChange={setColorScheme}
        onLightThemeChange={setLightTheme}
        onDarkThemeChange={setDarkTheme}
        onThemeChange={setThemeForBoth}
      />

      <VaultContextMenu controller={contextMenu} onAction={handleContextAction} />

      <VaultActionDialogs
        namePrompt={namePrompt}
        deletePrompt={deletePrompt}
        onCloseNamePrompt={() => setNamePrompt(null)}
        onSubmitNamePrompt={handleSubmitNamePrompt}
        onCloseDeletePrompt={() => setDeletePrompt(null)}
        onConfirmDelete={handleConfirmDelete}
      />
    </>
  );
}

export function App({
  store = defaultVaultStore,
  appearanceStore = defaultAppearanceStore,
}: {
  readonly store?: VaultStore;
  readonly appearanceStore?: AppearanceStore;
}) {
  return (
    <RegistryProvider>
      <VaultShell store={store} appearanceStore={appearanceStore} />
    </RegistryProvider>
  );
}
