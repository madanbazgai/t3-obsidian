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
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogShortcut,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import { FileTextIcon, SearchIcon } from "lucide-react";
import type { ReactNode } from "react";

interface QuickSwitcherDialogProps {
  readonly open: boolean;
  readonly files: readonly VaultFileNode[];
  readonly onOpenChange: (open: boolean) => void;
  readonly onSelectFile: (path: string) => void;
  readonly onPrefetchFile: (path: string) => void;
  readonly children: (trigger: ReactNode) => ReactNode;
}

export function QuickSwitcherDialog({
  open,
  files,
  onOpenChange,
  onSelectFile,
  onPrefetchFile,
  children,
}: QuickSwitcherDialogProps) {
  const trigger = (
    <DialogTrigger
      shortcut="mod+p"
      className="h-6 gap-1 px-1.5 font-mono text-[11px] text-[var(--ui-muted-foreground)] shadow-none hover:text-[var(--ui-foreground)]"
    >
      <span className="sr-only">Quick open</span>
      <DialogShortcut />
    </DialogTrigger>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {children(trigger)}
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
