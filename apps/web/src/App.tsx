"use client";

import type { VaultTreeNode } from "@t3-obsidian/contracts";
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
import { Resizable, ResizableHandle, ResizablePanel } from "@ui-sdk/react/resizable";
import { Toggle, ToggleGroup, ToggleIcon } from "@ui-sdk/react/toggle";
import {
  BookOpenIcon,
  Code2Icon,
  FilePenLineIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  XIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "./lib/cn.ts";
import { ensureNoteFilename, isHtmlFilename, isDrawingNote } from "@t3-obsidian/contracts";
import { DrawingPreview } from "./components/DrawingPreview.tsx";
import { MarkdownEditor } from "./components/MarkdownEditor.tsx";
import { MarkdownLiveEditor } from "./components/MarkdownLiveEditor.tsx";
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
import {
  dirnameVaultPath,
  hasTreePath,
  joinVaultPath,
  validateClientEntryName,
} from "./lib/vaultTree.ts";
import { defaultAppearanceStore, type AppearanceStore } from "./state/appearanceAtoms.ts";
import {
  SIDEBAR_PANEL_ID,
  defaultVaultStore,
  formatAsyncError,
  type NoteMode,
  type VaultStore,
} from "./state/vaultAtoms.ts";

function copyToClipboard(text: string): void {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(text).catch(() => {});
  }
}

function validateNamePrompt(
  prompt: NamePromptState,
  trimmedValue: string,
  tree: readonly VaultTreeNode[],
): string | null {
  const nameError = validateClientEntryName(trimmedValue);
  if (nameError) return nameError;

  if (prompt.kind === "new-file") {
    const targetPath = joinVaultPath(prompt.parentFolder, ensureNoteFilename(trimmedValue));
    if (hasTreePath(tree, targetPath)) {
      return `File already exists: ${targetPath}`;
    }
    return null;
  }

  if (prompt.kind === "new-folder") {
    const targetPath = joinVaultPath(prompt.parentFolder, trimmedValue);
    if (hasTreePath(tree, targetPath)) {
      return `Folder already exists: ${targetPath}`;
    }
    return null;
  }

  const targetName =
    prompt.entryType === "file" ? ensureNoteFilename(trimmedValue, prompt.path) : trimmedValue;
  const targetPath = joinVaultPath(dirnameVaultPath(prompt.path), targetName);
  if (targetPath !== prompt.path && hasTreePath(tree, targetPath)) {
    return `Target already exists: ${targetPath}`;
  }
  return null;
}

function VaultShell({
  store,
  appearanceStore,
}: {
  readonly store: VaultStore;
  readonly appearanceStore: AppearanceStore;
}) {
  useAtomMount(store.vaultEventsAtom);
  useAtomMount(store.keybindingsAtom);
  useAtomMount(appearanceStore.appearanceSyncAtom);
  useAtomMount(appearanceStore.systemAppearanceListenerAtom);

  const treeResult = useAtomValue(store.treeAtom);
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
  const [markdownMode, setNoteMode] = useAtom(store.noteModeAtom);
  const [htmlMode, setHtmlMode] = useAtom(store.htmlModeAtom);
  const drawing = displayedNote && isDrawingNote(displayedNote);
  const html = isHtmlFilename(displayedNote?.path ?? activePath ?? "");
  const noteMode = html ? htmlMode : markdownMode;
  const toggleSidebar = useAtomSet(store.toggleSidebarAtom);
  const [quickOpen, setQuickOpen] = useAtom(store.quickOpenAtom);
  const [settingsOpen, setSettingsOpen] = useAtom(store.settingsOpenAtom);
  const [namePrompt, setNamePrompt] = useAtom(store.namePromptAtom);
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

  const mutationError = useAtomValue(store.mutationErrorAtom);
  const clearMutationError = useAtomSet(store.clearMutationErrorAtom);
  const saveNote = useAtomSet(store.saveNoteAtom);
  const createFile = useAtomSet(store.createFileAtom);
  const createFolder = useAtomSet(store.createFolderAtom);
  const renameEntry = useAtomSet(store.renameEntryAtom);
  const duplicateFile = useAtomSet(store.duplicateFileAtom);
  const deleteEntry = useAtomSet(store.deleteEntryAtom);

  const [contextMenu] = useState(() => createMenuController<VaultContextTarget>());
  const [settingsDialog] = useState(() => createDialogController());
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

  function handleToggleSidebar() {
    toggleSidebar(undefined);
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
          duplicateFile(target.path);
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

  function handleSubmitNamePrompt(prompt: NamePromptState, value: string): string | null {
    const validationError = validateNamePrompt(prompt, value, tree);
    if (validationError) return validationError;

    setNamePrompt(null);

    if (prompt.kind === "new-file") {
      createFile({ parentFolder: prompt.parentFolder, name: value });
      return null;
    }
    if (prompt.kind === "new-folder") {
      createFolder({ parentFolder: prompt.parentFolder, name: value });
      return null;
    }

    const targetName = prompt.entryType === "file" ? ensureNoteFilename(value, prompt.path) : value;
    const targetPath = joinVaultPath(dirnameVaultPath(prompt.path), targetName);
    if (targetPath === prompt.path) {
      return null;
    }
    renameEntry({ path: prompt.path, newName: value });
    return null;
  }

  function handleConfirmDelete(prompt: DeletePromptState): void {
    deleteEntry(prompt.path);
  }

  return (
    <>
      <Button
        aria-label={sidebarCollapsed ? "Show sidebar" : "Hide sidebar"}
        onClick={handleToggleSidebar}
        className={cn(
          "fixed top-3 left-3 z-20 h-7 w-7 border-0 p-0 shadow-none transition-colors",
          sidebarCollapsed
            ? "bg-[var(--vault-sidebar-bg)] text-[var(--ui-muted-foreground)] shadow-sm hover:bg-[var(--ui-muted)] hover:text-[var(--ui-foreground)]"
            : "bg-transparent text-white/90 hover:bg-white/15 hover:text-white",
        )}
      >
        {sidebarCollapsed ? (
          <PanelLeftOpenIcon className="size-4" aria-hidden="true" />
        ) : (
          <PanelLeftCloseIcon className="size-4" aria-hidden="true" />
        )}
      </Button>

      {!drawing && (
        <ToggleGroup
          aria-label="Note view mode"
          value={[noteMode]}
          deselectable={false}
          onValueChange={(next) => {
            const mode = next[0];
            if (html) {
              if (mode === "reading" || mode === "edit") setHtmlMode(mode);
            } else if (mode === "reading" || mode === "live" || mode === "edit") {
              setNoteMode(mode satisfies NoteMode);
            }
          }}
          className="vault-mode-switcher fixed top-3 right-3 z-20"
        >
          <Toggle value="reading" aria-label="Read mode" title="Read mode">
            <ToggleIcon>
              <BookOpenIcon className="size-4" />
            </ToggleIcon>
          </Toggle>
          {!html && (
            <Toggle value="live" aria-label="Read and edit mode" title="Read and edit mode">
              <ToggleIcon>
                <FilePenLineIcon className="size-4" />
              </ToggleIcon>
            </Toggle>
          )}
          <Toggle value="edit" aria-label="Edit mode" title="Edit mode">
            <ToggleIcon>
              <Code2Icon className="size-4" />
            </ToggleIcon>
          </Toggle>
        </ToggleGroup>
      )}

      <Resizable
        autoSaveId="t3-obsidian-sidebar"
        controller={store.sidebarResizable}
        onLayoutChange={() => {
          const collapsed = store.sidebarResizable.isCollapsed(SIDEBAR_PANEL_ID);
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
            tree={tree}
            items={treeItems}
            filePathSet={filePathSet}
            activePath={activePath}
            expandedFolders={expandedFolders}
            settingsDialog={settingsDialog}
            refreshing={treeResult.waiting}
            contextMenu={contextMenu}
            onExpandedChange={setExpandedFolders}
            onSelectFile={selectFile}
            onPrefetchFile={prefetchNote}
            onRefreshVault={() => refreshVault(undefined)}
          />
        </ResizablePanel>

        <ResizableHandle aria-label="Resize sidebar" className="vault-resize-handle" />

        <ResizablePanel id="vault-content" minSize={40}>
          <main ref={mainRef} className="relative h-full min-h-0 min-w-0 overflow-y-auto">
            {mutationError ? (
              <div
                role="alert"
                className="mx-auto mt-4 flex max-w-[660px] items-center justify-between gap-3 rounded-md border border-[var(--ui-destructive)]/30 bg-[var(--ui-destructive)]/10 px-3.5 py-2 text-xs text-[var(--ui-destructive)]"
              >
                <span>{mutationError}</span>
                <Button
                  aria-label="Dismiss error"
                  onClick={() => clearMutationError(undefined)}
                  className="h-6 w-6 shrink-0 border-0 bg-transparent p-0 text-[var(--ui-destructive)] shadow-none hover:bg-[var(--ui-destructive)]/15"
                >
                  <XIcon className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            ) : null}

            {drawing && displayedNote ? (
              <DrawingPreview note={displayedNote} />
            ) : noteMode === "edit" && displayedNote ? (
              <MarkdownEditor
                key={displayedNote.path}
                note={displayedNote}
                onSave={(path, content) => saveNote({ path, content })}
              />
            ) : html && displayedNote ? (
              <iframe
                key={displayedNote.path}
                title={`Preview ${displayedNote.name}`}
                sandbox=""
                referrerPolicy="no-referrer"
                srcDoc={`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">${displayedNote.rawContent}`}
                className="mt-14 block h-[calc(100%-3.5rem)] w-full border-0 bg-white"
              />
            ) : noteMode === "live" && displayedNote ? (
              <MarkdownLiveEditor
                key={displayedNote.path}
                note={displayedNote}
                files={files}
                onSave={(path, content) => saveNote({ path, content })}
                onOpenNote={selectFile}
                onPrefetchNote={prefetchNote}
              />
            ) : (
              <MarkdownPreview
                note={displayedNote}
                loading={loadingInitial}
                error={error}
                files={files}
                onOpenNote={selectFile}
                onPrefetchNote={prefetchNote}
              />
            )}
          </main>
        </ResizablePanel>
      </Resizable>

      <QuickSwitcherDialog
        open={quickOpen}
        files={files}
        onOpenChange={setQuickOpen}
        onSelectFile={selectFile}
        onPrefetchFile={prefetchNote}
      />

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
