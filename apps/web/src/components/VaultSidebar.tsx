"use client";

import type { VaultTreeNode } from "@t3-obsidian/contracts";
import { Button } from "@ui-sdk/react/button";
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel } from "@ui-sdk/react/tree";
import { ChevronDownIcon, FileTextIcon, FolderIcon, PanelLeftCloseIcon } from "lucide-react";
import type { ReactNode } from "react";
import { toTreeItems } from "../lib/vaultTree.ts";

interface VaultSidebarProps {
  readonly vaultName: string;
  readonly tree: readonly VaultTreeNode[];
  readonly filePathSet: ReadonlySet<string>;
  readonly activePath: string | null;
  readonly expandedFolders: readonly string[];
  readonly collapsed: boolean;
  readonly quickOpenTrigger: ReactNode;
  readonly onExpandedChange: (next: string[]) => void;
  readonly onSelectFile: (path: string) => void;
  readonly onCollapse: () => void;
}

function VaultTreeItems({ nodes }: { readonly nodes: readonly VaultTreeNode[] }) {
  return nodes.map((node) =>
    node.type === "folder" ? (
      <TreeItem key={node.path} value={node.path}>
        <TreeItemLabel>
          <TreeItemIndicator>
            <ChevronDownIcon className="size-3.5" aria-hidden="true" />
          </TreeItemIndicator>
          <FolderIcon className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{node.name}</span>
        </TreeItemLabel>
        <TreeGroup>
          <VaultTreeItems nodes={node.children} />
        </TreeGroup>
      </TreeItem>
    ) : (
      <TreeItem key={node.path} value={node.path}>
        <TreeItemLabel>
          <FileTextIcon className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{node.displayName}</span>
        </TreeItemLabel>
      </TreeItem>
    ),
  );
}

export function VaultSidebar({
  vaultName,
  tree,
  filePathSet,
  activePath,
  expandedFolders,
  collapsed,
  quickOpenTrigger,
  onExpandedChange,
  onSelectFile,
  onCollapse,
}: VaultSidebarProps) {
  if (collapsed) {
    return null;
  }

  const items = toTreeItems(tree);

  return (
    <aside
      aria-label="Vault sidebar"
      className="flex h-full w-[232px] shrink-0 flex-col border-r border-[var(--ui-border)] bg-[var(--vault-sidebar-bg)]"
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

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {tree.length === 0 ? (
          <p className="px-2 py-4 text-xs text-[var(--ui-muted-foreground)]">
            No Markdown files found.
          </p>
        ) : (
          <Tree
            aria-label="File explorer"
            className="vault-tree"
            items={items}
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
              if (filePathSet.has(value)) {
                onSelectFile(value);
              }
            }}
          >
            <VaultTreeItems nodes={tree} />
          </Tree>
        )}
      </div>
    </aside>
  );
}
