"use client";

import type { VaultTreeNode } from "@t3-obsidian/contracts";
import { Button } from "@ui-sdk/react/button";
import { DialogTrigger, type DialogController } from "@ui-sdk/react/dialog";
import { MenuContextTrigger, type MenuController } from "@ui-sdk/react/menu";
import {
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemIndicator,
  TreeItemLabel,
  type TreeItemData,
} from "@ui-sdk/react/tree";
import {
  ChevronDownIcon,
  FileTextIcon,
  FolderIcon,
  PanelLeftCloseIcon,
  RefreshCwIcon,
  SettingsIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import type { VaultContextTarget } from "./VaultContextMenu.tsx";

interface VaultSidebarProps {
  readonly vaultName: string;
  readonly tree: readonly VaultTreeNode[];
  readonly items: readonly TreeItemData[];
  readonly filePathSet: ReadonlySet<string>;
  readonly activePath: string | null;
  readonly expandedFolders: readonly string[];
  readonly quickOpenTrigger: ReactNode;
  readonly settingsDialog: DialogController;
  readonly refreshing: boolean;
  readonly contextMenu: MenuController<VaultContextTarget>;
  readonly onExpandedChange: (next: string[]) => void;
  readonly onSelectFile: (path: string) => void;
  readonly onPrefetchFile: (path: string) => void;
  readonly onCollapse: () => void;
  readonly onRefreshVault: () => void;
}

function VaultTreeItems({
  nodes,
  contextMenu,
  onPrefetchFile,
}: {
  readonly nodes: readonly VaultTreeNode[];
  readonly contextMenu: MenuController<VaultContextTarget>;
  readonly onPrefetchFile: (path: string) => void;
}) {
  return nodes.map((node) =>
    node.type === "folder" ? (
      <TreeItem key={node.path} value={node.path}>
        <MenuContextTrigger
          controller={contextMenu}
          payload={{ kind: "folder", path: node.path, name: node.name }}
          onContextMenu={(event) => event.stopPropagation()}
          render={
            <TreeItemLabel>
              <TreeItemIndicator>
                <ChevronDownIcon className="size-3.5" aria-hidden="true" />
              </TreeItemIndicator>
              <FolderIcon className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{node.name}</span>
            </TreeItemLabel>
          }
        />
        <TreeGroup>
          <VaultTreeItems
            nodes={node.children}
            contextMenu={contextMenu}
            onPrefetchFile={onPrefetchFile}
          />
        </TreeGroup>
      </TreeItem>
    ) : (
      <TreeItem
        key={node.path}
        value={node.path}
        onFocus={() => onPrefetchFile(node.path)}
        onPointerEnter={() => onPrefetchFile(node.path)}
      >
        <MenuContextTrigger
          controller={contextMenu}
          payload={{
            kind: "file",
            path: node.path,
            name: node.name,
            displayName: node.displayName,
            folder: node.folder,
          }}
          onContextMenu={(event) => event.stopPropagation()}
          render={
            <TreeItemLabel>
              <FileTextIcon className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{node.displayName}</span>
            </TreeItemLabel>
          }
        />
      </TreeItem>
    ),
  );
}

export function VaultSidebar({
  vaultName,
  tree,
  items,
  filePathSet,
  activePath,
  expandedFolders,
  quickOpenTrigger,
  settingsDialog,
  refreshing,
  contextMenu,
  onExpandedChange,
  onSelectFile,
  onPrefetchFile,
  onCollapse,
  onRefreshVault,
}: VaultSidebarProps) {
  return (
    <aside
      aria-label="Vault sidebar"
      className="flex h-full w-full min-w-0 flex-col bg-[var(--vault-sidebar-bg)]"
    >
      <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2 select-none">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="size-1.5 shrink-0 rounded-full bg-[var(--vault-accent)]"
            aria-hidden="true"
          />
          <span className="truncate text-[11px] font-semibold tracking-wider text-[var(--ui-muted-foreground)] uppercase">
            {vaultName}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {quickOpenTrigger}
          <Button
            aria-label="Hide sidebar"
            onClick={onCollapse}
            className="h-6 w-6 border-0 bg-transparent p-0 text-[var(--ui-muted-foreground)] shadow-none hover:bg-[var(--ui-muted)] hover:text-[var(--ui-foreground)]"
          >
            <PanelLeftCloseIcon className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <MenuContextTrigger
        controller={contextMenu}
        payload={{ kind: "root" }}
        aria-label="Vault actions"
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-4"
      >
        {tree.length === 0 ? (
          <p className="px-2 py-4 text-xs text-[var(--ui-muted-foreground)]">
            No Markdown files found. Right-click to create one.
          </p>
        ) : (
          <Tree
            aria-label="File explorer"
            className="vault-tree"
            items={[...items]}
            value={activePath}
            expanded={[...expandedFolders]}
            onExpandedChange={onExpandedChange}
            onValueChange={(next, details) => {
              if (!next || !filePathSet.has(next)) {
                details.cancel();
                return;
              }
              onSelectFile(next);
            }}
            onAction={(value) => {
              if (value !== activePath && filePathSet.has(value)) {
                onSelectFile(value);
              }
            }}
          >
            <VaultTreeItems
              nodes={tree}
              contextMenu={contextMenu}
              onPrefetchFile={onPrefetchFile}
            />
          </Tree>
        )}
      </MenuContextTrigger>

      <div className="flex shrink-0 items-center justify-between border-t border-[var(--vault-sidebar-border)] px-2.5 py-2">
        <DialogTrigger
          controller={settingsDialog}
          className="flex h-7 w-7 items-center justify-center rounded-md border-0 bg-transparent p-0 text-[var(--ui-muted-foreground)] shadow-none hover:bg-[var(--ui-muted)] hover:text-[var(--ui-foreground)]"
        >
          <SettingsIcon className="size-3.5" aria-hidden="true" />
          <span className="sr-only">Settings</span>
        </DialogTrigger>
        <Button
          aria-label="Check for updates"
          onClick={onRefreshVault}
          className="h-7 w-7 border-0 bg-transparent p-0 text-[var(--ui-muted-foreground)] shadow-none hover:bg-[var(--ui-muted)] hover:text-[var(--ui-foreground)]"
        >
          <RefreshCwIcon
            className={cn("size-3.5", refreshing && "animate-spin")}
            aria-hidden="true"
          />
        </Button>
      </div>
    </aside>
  );
}
