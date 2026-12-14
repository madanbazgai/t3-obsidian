import type { VaultFileNode, VaultFolderNode, VaultTreeNode } from "@t3-obsidian/contracts";
import type { TreeItemData } from "@ui-sdk/react/tree";

const MARKDOWN_EXTENSION = ".md";
const IGNORED_NAMES = new Set(["node_modules"]);
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function isMarkdownFilename(name: string): boolean {
  return name.toLowerCase().endsWith(MARKDOWN_EXTENSION);
}

export function ensureMarkdownFilename(name: string): string {
  return isMarkdownFilename(name) ? name : `${name}${MARKDOWN_EXTENSION}`;
}

export function stripMarkdownExtension(name: string): string {
  return isMarkdownFilename(name) ? name.slice(0, -MARKDOWN_EXTENSION.length) : name;
}

export function joinVaultPath(parentFolder: string, name: string): string {
  return parentFolder ? `${parentFolder}/${name}` : name;
}

export function dirnameVaultPath(entryPath: string): string {
  const index = entryPath.lastIndexOf("/");
  return index === -1 ? "" : entryPath.slice(0, index);
}

export function basenameVaultPath(entryPath: string): string {
  const index = entryPath.lastIndexOf("/");
  return index === -1 ? entryPath : entryPath.slice(index + 1);
}

export function validateClientEntryName(rawName: string): string | null {
  const trimmed = rawName.trim();
  if (!trimmed || trimmed.includes("\0")) {
    return "Name cannot be empty.";
  }
  if (trimmed === "." || trimmed === ".." || trimmed.includes("/") || trimmed.includes("\\")) {
    return "Name cannot contain path separators or traversal segments.";
  }
  if (trimmed.startsWith(".") || IGNORED_NAMES.has(trimmed)) {
    return "Hidden or reserved names are not allowed.";
  }
  return null;
}

function sortTreeLevel(nodes: readonly VaultTreeNode[]): VaultTreeNode[] {
  const folders: VaultFolderNode[] = [];
  const files: VaultFileNode[] = [];
  for (const node of nodes) {
    if (node.type === "folder") {
      folders.push(node);
    } else {
      files.push(node);
    }
  }
  folders.sort((a, b) => collator.compare(a.name, b.name));
  files.sort((a, b) => collator.compare(a.name, b.name));
  return [...folders, ...files];
}

function countFilesInNode(node: VaultTreeNode): number {
  if (node.type === "file") return 1;
  let total = 0;
  for (const child of node.children) {
    total += countFilesInNode(child);
  }
  return total;
}

export function hasTreePath(nodes: readonly VaultTreeNode[], targetPath: string): boolean {
  for (const node of nodes) {
    if (node.path === targetPath) return true;
    if (node.type === "folder" && targetPath.startsWith(`${node.path}/`)) {
      return hasTreePath(node.children, targetPath);
    }
  }
  return false;
}

export function findTreeNode(
  nodes: readonly VaultTreeNode[],
  targetPath: string,
): VaultTreeNode | null {
  for (const node of nodes) {
    if (node.path === targetPath) return node;
    if (node.type === "folder" && targetPath.startsWith(`${node.path}/`)) {
      return findTreeNode(node.children, targetPath);
    }
  }
  return null;
}

function updateFolderChildren(
  nodes: readonly VaultTreeNode[],
  parentFolder: string,
  updater: (children: readonly VaultTreeNode[]) => readonly VaultTreeNode[],
): { readonly nodes: readonly VaultTreeNode[]; readonly found: boolean } {
  if (!parentFolder) {
    return { nodes: updater(nodes), found: true };
  }

  let found = false;
  const nextNodes = nodes.map((node) => {
    if (node.type !== "folder") return node;
    if (node.path === parentFolder) {
      found = true;
      return {
        ...node,
        children: updater(node.children),
      };
    }
    if (parentFolder.startsWith(`${node.path}/`)) {
      const nested = updateFolderChildren(node.children, parentFolder, updater);
      if (nested.found) {
        found = true;
        return {
          ...node,
          children: nested.nodes,
        };
      }
    }
    return node;
  });

  return { nodes: nextNodes, found };
}

export function insertFileNode(
  nodes: readonly VaultTreeNode[],
  file: VaultFileNode,
): { readonly nodes: readonly VaultTreeNode[]; readonly added: boolean } {
  let added = false;
  const result = updateFolderChildren(nodes, file.folder, (children) => {
    const exists = children.some((child) => child.path === file.path);
    added = !exists;
    const filtered = exists ? children.filter((child) => child.path !== file.path) : children;
    return sortTreeLevel([...filtered, file]);
  });
  return { nodes: result.nodes, added };
}

export function insertFolderNode(
  nodes: readonly VaultTreeNode[],
  folderPath: string,
  name: string,
): { readonly nodes: readonly VaultTreeNode[]; readonly added: boolean } {
  const parentFolder = dirnameVaultPath(folderPath);
  let added = false;
  const result = updateFolderChildren(nodes, parentFolder, (children) => {
    if (children.some((child) => child.path === folderPath)) {
      return children;
    }
    added = true;
    return sortTreeLevel([...children, { type: "folder", path: folderPath, name, children: [] }]);
  });
  return { nodes: result.nodes, added };
}

export function removeTreeNode(
  nodes: readonly VaultTreeNode[],
  targetPath: string,
): {
  readonly nodes: readonly VaultTreeNode[];
  readonly removedType: "file" | "folder" | null;
  readonly removedFileCount: number;
} {
  let removedType: "file" | "folder" | null = null;
  let removedFileCount = 0;
  const nextNodes: VaultTreeNode[] = [];

  for (const node of nodes) {
    if (node.path === targetPath) {
      removedType = node.type;
      removedFileCount = countFilesInNode(node);
      continue;
    }
    if (node.type === "folder" && targetPath.startsWith(`${node.path}/`)) {
      const nested = removeTreeNode(node.children, targetPath);
      if (nested.removedType !== null) {
        removedType = nested.removedType;
        removedFileCount = nested.removedFileCount;
        nextNodes.push({ ...node, children: nested.nodes });
        continue;
      }
    }
    nextNodes.push(node);
  }

  return { nodes: removedType !== null ? nextNodes : nodes, removedType, removedFileCount };
}

function rewriteDescendantPaths(
  nodes: readonly VaultTreeNode[],
  oldPrefix: string,
  newPrefix: string,
): VaultTreeNode[] {
  return nodes.map((node) => {
    const nextPath = `${newPrefix}${node.path.slice(oldPrefix.length)}`;
    if (node.type === "folder") {
      return {
        ...node,
        path: nextPath,
        children: rewriteDescendantPaths(node.children, oldPrefix, newPrefix),
      };
    }
    const nextFolder = dirnameVaultPath(nextPath);
    return {
      ...node,
      path: nextPath,
      folder: nextFolder,
    };
  });
}

export function renameTreeNode(
  nodes: readonly VaultTreeNode[],
  oldPath: string,
  newPath: string,
  newName: string,
): {
  readonly nodes: readonly VaultTreeNode[];
  readonly renamedType: "file" | "folder" | null;
} {
  const parentFolder = dirnameVaultPath(oldPath);
  let renamedType: "file" | "folder" | null = null;

  const result = updateFolderChildren(nodes, parentFolder, (children) => {
    const mapped = children.map((node): VaultTreeNode => {
      if (node.path !== oldPath) return node;
      renamedType = node.type;
      if (node.type === "file") {
        return {
          ...node,
          path: newPath,
          name: newName,
          displayName: stripMarkdownExtension(newName),
        };
      }
      return {
        ...node,
        path: newPath,
        name: newName,
        children: rewriteDescendantPaths(node.children, `${oldPath}/`, `${newPath}/`),
      };
    });
    return renamedType !== null ? sortTreeLevel(mapped) : children;
  });

  return { nodes: renamedType !== null ? result.nodes : nodes, renamedType };
}

export function predictDuplicateFile(
  sourcePath: string,
  existingPaths: ReadonlySet<string>,
): VaultFileNode {
  const folder = dirnameVaultPath(sourcePath);
  const stem = stripMarkdownExtension(basenameVaultPath(sourcePath));

  for (let attempt = 1; attempt <= 100; attempt += 1) {
    const name = attempt === 1 ? `${stem} copy.md` : `${stem} copy ${attempt}.md`;
    const path = joinVaultPath(folder, name);
    if (!existingPaths.has(path)) {
      return {
        type: "file",
        path,
        name,
        displayName: stripMarkdownExtension(name),
        folder,
      };
    }
  }

  const fallbackName = `${stem} copy.md`;
  return {
    type: "file",
    path: joinVaultPath(folder, fallbackName),
    name: fallbackName,
    displayName: stripMarkdownExtension(fallbackName),
    folder,
  };
}

export function pickNextActivePathAfterDelete(
  files: readonly VaultFileNode[],
  deletedPath: string,
  deletedType: "file" | "folder",
): string | null {
  const matchesDeleted =
    deletedType === "file"
      ? (filePath: string) => filePath === deletedPath
      : (filePath: string) => filePath.startsWith(`${deletedPath}/`);

  const firstRemovedIndex = files.findIndex((file) => matchesDeleted(file.path));
  const remaining = files.filter((file) => !matchesDeleted(file.path));
  if (remaining.length === 0) return null;
  if (firstRemovedIndex === -1) return remaining[0]?.path ?? null;
  return remaining[Math.min(firstRemovedIndex, remaining.length - 1)]?.path ?? null;
}

export function flattenFiles(nodes: readonly VaultTreeNode[]): VaultFileNode[] {
  const result: VaultFileNode[] = [];
  for (const node of nodes) {
    if (node.type === "folder") {
      result.push(...flattenFiles(node.children));
    } else {
      result.push(node);
    }
  }
  return result;
}

export function collectAncestorFolders(notePath: string): string[] {
  const segments = notePath.split("/");
  const folders: string[] = [];
  for (let i = 1; i < segments.length; i += 1) {
    folders.push(segments.slice(0, i).join("/"));
  }
  return folders;
}

export function collectTopLevelFolders(nodes: readonly VaultTreeNode[]): string[] {
  return nodes.filter((node) => node.type === "folder").map((node) => node.path);
}

export function collectAllFolders(nodes: readonly VaultTreeNode[]): string[] {
  const folders: string[] = [];
  for (const node of nodes) {
    if (node.type === "folder") {
      folders.push(node.path);
      folders.push(...collectAllFolders(node.children));
    }
  }
  return folders;
}

export function toTreeItems(nodes: readonly VaultTreeNode[]): TreeItemData[] {
  return nodes.map((node) =>
    node.type === "folder"
      ? {
          value: node.path,
          label: node.name,
          children: toTreeItems(node.children),
        }
      : {
          value: node.path,
          label: node.displayName,
        },
  );
}

export function resolveWikilinkTarget(
  rawTarget: string,
  files: readonly VaultFileNode[],
): string | null {
  const cleaned = rawTarget.split("|")[0]?.split("#")[0]?.trim() ?? "";
  if (!cleaned) return null;

  const lower = cleaned.toLowerCase();
  const withExt = lower.endsWith(".md") ? lower : `${lower}.md`;

  const exactPath = files.find(
    (file) => file.path.toLowerCase() === lower || file.path.toLowerCase() === withExt,
  );
  if (exactPath) return exactPath.path;

  const byDisplayName = files.find((file) => file.displayName.toLowerCase() === lower);
  if (byDisplayName) return byDisplayName.path;

  const byFilename = files.find((file) => file.name.toLowerCase() === withExt);
  return byFilename?.path ?? null;
}
