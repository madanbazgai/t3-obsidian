export type KeybindingCommand = "quick-open" | "toggle-sidebar" | "new-file" | "open-settings";

export type KeybindingCategory = "Navigation" | "Files" | "Application";

export interface KeybindingShortcut {
  readonly key: string;
  readonly code?: string;
  readonly modKey?: boolean;
  readonly shiftKey?: boolean;
  readonly altKey?: boolean;
}

export interface KeybindingDefinition {
  readonly id: string;
  readonly command: KeybindingCommand;
  readonly category: KeybindingCategory;
  readonly label: string;
  readonly description: string;
  readonly shortcut: KeybindingShortcut;
}

export interface KeybindingEventLike {
  readonly key: string;
  readonly code?: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly isComposing?: boolean;
  readonly target?: EventTarget | null;
}

export const KEYBINDING_CATEGORIES: readonly KeybindingCategory[] = [
  "Navigation",
  "Files",
  "Application",
];

export const APP_KEYBINDINGS: readonly KeybindingDefinition[] = [
  {
    id: "quick-open",
    command: "quick-open",
    category: "Navigation",
    label: "Quick open",
    description: "Open the file switcher to jump to any note.",
    shortcut: { key: "p", code: "KeyP", modKey: true },
  },
  {
    id: "toggle-sidebar",
    command: "toggle-sidebar",
    category: "Navigation",
    label: "Toggle sidebar",
    description: "Show or hide the file explorer sidebar.",
    shortcut: { key: "b", code: "KeyB", modKey: true },
  },
  {
    id: "new-file",
    command: "new-file",
    category: "Files",
    label: "New file",
    description: "Create a Markdown or HTML file in the current folder.",
    shortcut: { key: "n", code: "KeyN", modKey: true },
  },
  {
    id: "open-settings",
    command: "open-settings",
    category: "Application",
    label: "Open settings",
    description: "Open the application settings dialog.",
    shortcut: { key: ",", code: "Comma", modKey: true },
  },
];

export function isEditableEventTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) {
    return false;
  }
  const tagName = target.tagName;
  if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT") {
    return true;
  }
  return target.isContentEditable;
}

function hasOpenModalDialog(): boolean {
  if (typeof document === "undefined") return false;
  return (
    document.querySelector('[data-slot="dialog-content"], [data-slot="alert-dialog-content"]') !==
    null
  );
}

export function isMacPlatform(platform?: string): boolean {
  const value = platform ?? (typeof navigator !== "undefined" ? navigator.platform : "");
  return /mac|iphone|ipad|ipod/i.test(value);
}

export function matchesKeybinding(
  event: KeybindingEventLike,
  shortcut: KeybindingShortcut,
): boolean {
  if (event.isComposing) return false;

  const expectMod = Boolean(shortcut.modKey);
  const expectShift = Boolean(shortcut.shiftKey);
  const expectAlt = Boolean(shortcut.altKey);

  if (expectMod) {
    const hasSingleMod = (event.metaKey || event.ctrlKey) && !(event.metaKey && event.ctrlKey);
    if (!hasSingleMod) return false;
  } else {
    if (event.metaKey || event.ctrlKey) return false;
    if (!expectAlt && (isEditableEventTarget(event.target) || hasOpenModalDialog())) {
      return false;
    }
  }

  if (event.shiftKey !== expectShift || event.altKey !== expectAlt) {
    return false;
  }

  const normalizedKey = event.key.toLowerCase();
  if (normalizedKey === shortcut.key) return true;
  return shortcut.code !== undefined && event.code === shortcut.code;
}

export function resolveKeybindingCommand(
  event: KeybindingEventLike,
  bindings: readonly KeybindingDefinition[] = APP_KEYBINDINGS,
): KeybindingCommand | null {
  for (const binding of bindings) {
    if (matchesKeybinding(event, binding.shortcut)) {
      return binding.command;
    }
  }
  return null;
}

export function formatKeybindingParts(
  shortcut: KeybindingShortcut,
  platform?: string,
): readonly string[] {
  const mac = isMacPlatform(platform);
  const parts: string[] = [];
  if (shortcut.modKey) parts.push(mac ? "⌘" : "Ctrl");
  if (shortcut.shiftKey) parts.push(mac ? "⇧" : "Shift");
  if (shortcut.altKey) parts.push(mac ? "⌥" : "Alt");
  parts.push(shortcut.key.length === 1 ? shortcut.key.toUpperCase() : shortcut.key);
  return parts;
}
