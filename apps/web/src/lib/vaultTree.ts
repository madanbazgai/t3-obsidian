import type { VaultFileNode, VaultTreeNode } from "@t3-obsidian/contracts";
import type { TreeItemData } from "@ui-sdk/react/tree";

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
