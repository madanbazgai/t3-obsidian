export {
  VaultApiError,
  VaultError,
  VaultErrorCode,
  decodeVaultApiError,
  isVaultError,
  vaultErrorToHttpStatus,
} from "./errors.ts";
export {
  CreateFileRequest,
  CreateFolderRequest,
  CreateFolderResponse,
  DeleteEntryRequest,
  DeleteEntryResponse,
  DuplicateFileRequest,
  HealthResponse,
  NoteDocument,
  NoteFrontmatter,
  RenameEntryRequest,
  RenameEntryResponse,
  SaveNoteRequest,
  VaultEvent,
  VaultFileNode,
  VaultFolderNode,
  VaultTreeNode,
  VaultTreeResponse,
  decodeCreateFileRequest,
  decodeCreateFolderRequest,
  decodeCreateFolderResponse,
  decodeDeleteEntryRequest,
  decodeDeleteEntryResponse,
  decodeDuplicateFileRequest,
  decodeHealthResponse,
  decodeNoteDocument,
  decodeRenameEntryRequest,
  decodeRenameEntryResponse,
  decodeSaveNoteRequest,
  decodeVaultEvent,
  decodeVaultTreeResponse,
} from "./vault.ts";

export function isHtmlFilename(name: string): boolean {
  return name.toLowerCase().endsWith(".html");
}

export function isDrawingFilename(name: string): boolean {
  return /\.excalidraw(?:\.md)?$/i.test(name);
}

export function isDrawingNote(note: import("./vault.ts").NoteDocument): boolean {
  return (
    isDrawingFilename(note.name) ||
    (!isHtmlFilename(note.name) && Object.hasOwn(note.frontmatter.properties, "excalidraw-plugin"))
  );
}

export function isNoteFilename(name: string): boolean {
  return isDrawingFilename(name) || isHtmlFilename(name) || name.toLowerCase().endsWith(".md");
}

export function ensureNoteFilename(name: string, previousPath = ""): string {
  if (isNoteFilename(name)) return name;
  if (isDrawingFilename(previousPath))
    return name + previousPath.slice(previousPath.toLowerCase().lastIndexOf(".excalidraw"));
  return name + (isHtmlFilename(previousPath) ? ".html" : ".md");
}

export function duplicateNoteName(name: string, attempt: number): string {
  const dot = isDrawingFilename(name)
    ? name.toLowerCase().lastIndexOf(".excalidraw")
    : name.lastIndexOf(".");
  const suffix = attempt === 1 ? " copy" : ` copy ${attempt}`;
  return name.slice(0, dot) + suffix + name.slice(dot);
}

export function initialNoteContent(name: string): string {
  return isDrawingFilename(name)
    ? '{"type":"excalidraw","version":2,"elements":[]}'
    : isHtmlFilename(name)
      ? ""
      : `# ${name.slice(0, -3)}\n`;
}
