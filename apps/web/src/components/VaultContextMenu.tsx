"use client";

import {
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  type MenuController,
} from "@ui-sdk/react/menu";
import {
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  CopyIcon,
  FilePlus2Icon,
  FilesIcon,
  FolderPlusIcon,
  Link2Icon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react";

export type VaultContextTarget =
  | { readonly kind: "folder"; readonly path: string; readonly name: string }
  | {
      readonly kind: "file";
      readonly path: string;
      readonly name: string;
      readonly displayName: string;
      readonly folder: string;
    }
  | { readonly kind: "root" };

export type VaultContextAction =
  | "new-file"
  | "new-folder"
  | "duplicate"
  | "rename"
  | "copy-path"
  | "copy-wikilink"
  | "delete"
  | "expand-all"
  | "collapse-all";

interface VaultContextMenuProps {
  readonly controller: MenuController<VaultContextTarget>;
  readonly onAction: (action: VaultContextAction, target: VaultContextTarget) => void;
}

export function VaultContextMenu({ controller, onAction }: VaultContextMenuProps) {
  return (
    <Menu
      controller={controller}
      onAction={(value) => {
        const target = controller.getPayload();
        if (!target) return;
        onAction(value as VaultContextAction, target);
      }}
    >
      <MenuContent<VaultContextTarget>
        aria-label="Vault actions"
        keepMounted
        className="vault-context-menu"
      >
        {(state) => {
          const target = state.payload;
          if (!target) return null;

          if (target.kind === "folder") {
            return (
              <>
                <MenuItem value="new-file">
                  <MenuItemIcon>
                    <FilePlus2Icon className="size-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  New file
                </MenuItem>
                <MenuItem value="new-folder">
                  <MenuItemIcon>
                    <FolderPlusIcon className="size-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  New folder
                </MenuItem>
                <MenuSeparator />
                <MenuItem value="rename">
                  <MenuItemIcon>
                    <PencilIcon className="size-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  Rename
                </MenuItem>
                <MenuItem value="copy-path">
                  <MenuItemIcon>
                    <CopyIcon className="size-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  Copy path
                </MenuItem>
                <MenuSeparator />
                <MenuItem value="delete" destructive>
                  <MenuItemIcon>
                    <Trash2Icon className="size-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  Delete
                </MenuItem>
              </>
            );
          }

          if (target.kind === "file") {
            return (
              <>
                <MenuItem value="new-file">
                  <MenuItemIcon>
                    <FilePlus2Icon className="size-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  New file
                </MenuItem>
                <MenuItem value="duplicate">
                  <MenuItemIcon>
                    <FilesIcon className="size-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  Duplicate
                </MenuItem>
                <MenuItem value="rename">
                  <MenuItemIcon>
                    <PencilIcon className="size-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  Rename
                </MenuItem>
                <MenuSeparator />
                <MenuItem value="copy-path">
                  <MenuItemIcon>
                    <CopyIcon className="size-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  Copy path
                </MenuItem>
                <MenuItem value="copy-wikilink">
                  <MenuItemIcon>
                    <Link2Icon className="size-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  Copy wikilink
                </MenuItem>
                <MenuSeparator />
                <MenuItem value="delete" destructive>
                  <MenuItemIcon>
                    <Trash2Icon className="size-3.5" aria-hidden="true" />
                  </MenuItemIcon>
                  Delete
                </MenuItem>
              </>
            );
          }

          return (
            <>
              <MenuItem value="new-file">
                <MenuItemIcon>
                  <FilePlus2Icon className="size-3.5" aria-hidden="true" />
                </MenuItemIcon>
                New file
              </MenuItem>
              <MenuItem value="new-folder">
                <MenuItemIcon>
                  <FolderPlusIcon className="size-3.5" aria-hidden="true" />
                </MenuItemIcon>
                New folder
              </MenuItem>
              <MenuSeparator />
              <MenuItem value="expand-all">
                <MenuItemIcon>
                  <ChevronsUpDownIcon className="size-3.5" aria-hidden="true" />
                </MenuItemIcon>
                Expand all
              </MenuItem>
              <MenuItem value="collapse-all">
                <MenuItemIcon>
                  <ChevronsDownUpIcon className="size-3.5" aria-hidden="true" />
                </MenuItemIcon>
                Collapse all
              </MenuItem>
            </>
          );
        }}
      </MenuContent>
    </Menu>
  );
}
