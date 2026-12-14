"use client";

import type { VaultFileNode } from "@t3-obsidian/contracts";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandItemIcon,
  CommandItemText,
  CommandList,
} from "@ui-sdk/react/command";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { FileTextIcon, SearchIcon } from "lucide-react";

interface QuickSwitcherDialogProps {
  readonly open: boolean;
  readonly files: readonly VaultFileNode[];
  readonly onOpenChange: (open: boolean) => void;
  readonly onSelectFile: (path: string) => void;
  readonly onPrefetchFile: (path: string) => void;
}

export function QuickSwitcherDialog({
  open,
  files,
  onOpenChange,
  onSelectFile,
  onPrefetchFile,
}: QuickSwitcherDialogProps) {
  if (!open) return null;

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent className="quick-switcher-content">
        <DialogTitle className="sr-only">Quick open</DialogTitle>
        <Command
          key={open ? "open" : "closed"}
          filter="contains"
          className="quick-switcher-command"
          onAction={(value) => {
            onSelectFile(value);
            onOpenChange(false);
          }}
        >
          <div data-slot="row">
            <SearchIcon aria-hidden="true" />
            <CommandInput aria-label="Find a file" placeholder="Find a file..." />
          </div>
          <CommandEmpty>No matching files.</CommandEmpty>
          <CommandList>
            {files.map((file) => (
              <CommandItem
                key={file.path}
                value={file.path}
                keywords={file.folder ? [file.folder, file.path] : [file.name]}
                onPointerEnter={() => onPrefetchFile(file.path)}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <CommandItemIcon>
                    <FileTextIcon className="size-3.5" aria-hidden="true" />
                  </CommandItemIcon>
                  <CommandItemText className="truncate">{file.displayName}</CommandItemText>
                </span>
                <span className="shrink-0 text-xs text-[var(--ui-muted-foreground)]">
                  {file.folder || "Root"}
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
