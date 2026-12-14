import * as NodeCrypto from "node:crypto";
import * as NodeFs from "node:fs";
import * as NodeFsPromises from "node:fs/promises";
import * as NodePath from "node:path";
import {
  VaultError,
  type NoteDocument,
  type VaultEvent,
  type VaultTreeNode,
  type VaultTreeResponse,
} from "@t3-obsidian/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import { parseFrontmatter } from "./frontmatter.ts";
import { isIgnoredEntryName, resolveContainedFilePath } from "./pathSafety.ts";

const MARKDOWN_EXTENSION = ".md";
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export class VaultConfig extends Context.Service<
  VaultConfig,
  {
    readonly rootDir: string;
    readonly watchDebounceMs?: number;
  }
>()("t3-obsidian/VaultConfig") {}

export class VaultService extends Context.Service<
  VaultService,
  {
    readonly vaultName: string;
    readonly rootDir: string;
    readonly getTree: Effect.Effect<VaultTreeResponse, VaultError>;
    readonly readNote: (relativePath: string) => Effect.Effect<NoteDocument, VaultError>;
    readonly watch: (
      onEvent: (event: VaultEvent) => void,
    ) => Effect.Effect<void, never, Scope.Scope>;
  }
>()("t3-obsidian/VaultService") {}

function isMarkdownFilename(name: string): boolean {
  return name.toLowerCase().endsWith(MARKDOWN_EXTENSION);
}

function stripMarkdownExtension(name: string): string {
  return isMarkdownFilename(name) ? name.slice(0, -MARKDOWN_EXTENSION.length) : name;
}

function toPosixRelative(relativePath: string): string {
  return relativePath.split(NodePath.sep).join("/");
}

function shouldIgnoreChangedPath(rawRelative: string): boolean {
  const segments = rawRelative.replaceAll("\\", "/").split("/").filter(Boolean);
  return segments.some((segment) => isIgnoredEntryName(segment));
}

function walkDirectory(
  dirPath: string,
  relativeDir: string,
): Effect.Effect<{ readonly nodes: VaultTreeNode[]; readonly fileCount: number }, VaultError> {
  return Effect.gen(function* () {
    const entries = yield* Effect.tryPromise({
      try: () => NodeFsPromises.readdir(dirPath, { withFileTypes: true }),
      catch: () =>
        new VaultError({
          code: "IO_ERROR",
          detail: `Failed to read directory: ${relativeDir || "/"}`,
        }),
    });

    const folders: VaultTreeNode[] = [];
    const files: VaultTreeNode[] = [];
    let fileCount = 0;

    for (const entry of entries) {
      if (isIgnoredEntryName(entry.name) || entry.isSymbolicLink()) {
        continue;
      }

      const fullEntryPath = NodePath.join(dirPath, entry.name);
      const entryRelative = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;

      if (entry.isDirectory()) {
        const nested = yield* walkDirectory(fullEntryPath, entryRelative);
        fileCount += nested.fileCount;
        folders.push({
          type: "folder",
          path: entryRelative,
          name: entry.name,
          children: nested.nodes,
        });
      } else if (entry.isFile() && isMarkdownFilename(entry.name)) {
        fileCount += 1;
        files.push({
          type: "file",
          path: entryRelative,
          name: entry.name,
          displayName: stripMarkdownExtension(entry.name),
          folder: relativeDir,
        });
      }
    }

    folders.sort((a, b) => collator.compare(a.name, b.name));
    files.sort((a, b) => collator.compare(a.name, b.name));

    return { nodes: [...folders, ...files], fileCount };
  });
}

const make = Effect.gen(function* () {
  const config = yield* VaultConfig;
  const canonicalRoot = yield* Effect.tryPromise({
    try: () => NodeFsPromises.realpath(config.rootDir),
    catch: () =>
      new VaultError({
        code: "NOT_FOUND",
        detail: `Vault root does not exist: ${config.rootDir}`,
      }),
  });

  const rootStat = yield* Effect.tryPromise({
    try: () => NodeFsPromises.stat(canonicalRoot),
    catch: () =>
      new VaultError({
        code: "IO_ERROR",
        detail: `Failed to inspect vault root: ${canonicalRoot}`,
      }),
  });

  if (!rootStat.isDirectory()) {
    return yield* new VaultError({
      code: "INVALID_PATH",
      detail: `Vault root is not a directory: ${config.rootDir}`,
    });
  }

  const vaultName = NodePath.basename(canonicalRoot) || "Vault";
  const watchDebounceMs = config.watchDebounceMs ?? 150;

  const getTree: Effect.Effect<VaultTreeResponse, VaultError> = Effect.gen(function* () {
    const { nodes, fileCount } = yield* walkDirectory(canonicalRoot, "");
    return {
      vaultName,
      fileCount,
      tree: nodes,
      generatedAt: new Date().toISOString(),
    };
  }).pipe(Effect.withSpan("VaultService.getTree"));

  const readNote = Effect.fn("VaultService.readNote")(function* (rawRelativePath: string) {
    const { relativePath, absolutePath } = yield* resolveContainedFilePath(
      canonicalRoot,
      rawRelativePath,
    );

    if (!isMarkdownFilename(relativePath)) {
      return yield* new VaultError({
        code: "UNSUPPORTED_FILE",
        detail: `Only Markdown (.md) files are supported: ${relativePath}`,
        path: relativePath,
      });
    }

    const fileStat = yield* Effect.tryPromise({
      try: () => NodeFsPromises.lstat(absolutePath),
      catch: () =>
        new VaultError({
          code: "NOT_FOUND",
          detail: `File not found: ${relativePath}`,
          path: relativePath,
        }),
    });

    if (fileStat.isSymbolicLink()) {
      return yield* new VaultError({
        code: "SYMLINK_FORBIDDEN",
        detail: `Symlinks are not permitted: ${relativePath}`,
        path: relativePath,
      });
    }
    if (!fileStat.isFile()) {
      return yield* new VaultError({
        code: "INVALID_PATH",
        detail: `Path is not a file: ${relativePath}`,
        path: relativePath,
      });
    }

    const bytes = yield* Effect.tryPromise({
      try: () => NodeFsPromises.readFile(absolutePath),
      catch: () =>
        new VaultError({
          code: "IO_ERROR",
          detail: `Failed to read file: ${relativePath}`,
          path: relativePath,
        }),
    });

    const rawContent = bytes.toString("utf8");
    const revision = NodeCrypto.createHash("sha256").update(bytes).digest("hex");
    const { frontmatter, body } = parseFrontmatter(rawContent);
    const name = NodePath.posix.basename(relativePath);
    const folder = NodePath.posix.dirname(relativePath);

    return {
      path: relativePath,
      name,
      displayName: stripMarkdownExtension(name),
      folder: folder === "." ? "" : folder,
      content: body,
      rawContent,
      frontmatter,
      revision,
      updatedAt: fileStat.mtime.toISOString(),
    };
  });

  const watch = Effect.fn("VaultService.watch")(function* (onEvent: (event: VaultEvent) => void) {
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const pendingPaths = new Set<string>();
        let timer: ReturnType<typeof setTimeout> | undefined;
        let closed = false;

        const flush = () => {
          timer = undefined;
          if (closed || pendingPaths.size === 0) return;
          const changedPaths = [...pendingPaths].sort((a, b) => collator.compare(a, b));
          pendingPaths.clear();
          onEvent({
            type: "vault.changed",
            timestamp: new Date().toISOString(),
            changedPaths,
          });
        };

        const watcher = NodeFs.watch(canonicalRoot, { recursive: true }, (_eventType, filename) => {
          if (closed) return;
          const normalized = filename ? toPosixRelative(String(filename)) : "";
          if (normalized && shouldIgnoreChangedPath(normalized)) {
            return;
          }
          pendingPaths.add(normalized);
          if (timer) clearTimeout(timer);
          timer = setTimeout(flush, watchDebounceMs);
        });

        watcher.on("error", () => {
          if (closed) return;
          pendingPaths.add("");
          if (timer) clearTimeout(timer);
          timer = setTimeout(flush, watchDebounceMs);
        });

        return () => {
          closed = true;
          if (timer) clearTimeout(timer);
          watcher.close();
        };
      }),
      (close) => Effect.sync(close),
    );
  });

  return VaultService.of({
    vaultName,
    rootDir: canonicalRoot,
    getTree,
    readNote,
    watch,
  });
});

export const layer = Layer.effect(VaultService, make);
