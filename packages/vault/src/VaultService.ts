import * as NodeCrypto from "node:crypto";
import * as NodeFs from "node:fs";
import * as NodeFsPromises from "node:fs/promises";
import * as NodePath from "node:path";
import {
  VaultError,
  duplicateNoteName,
  ensureNoteFilename,
  initialNoteContent,
  isHtmlFilename,
  isDrawingNote,
  isNoteFilename,
  type CreateFileRequest,
  type CreateFolderRequest,
  type CreateFolderResponse,
  type DeleteEntryResponse,
  type NoteDocument,
  type RenameEntryRequest,
  type RenameEntryResponse,
  type SaveNoteRequest,
  type VaultEvent,
  type VaultTreeNode,
  type VaultTreeResponse,
} from "@t3-obsidian/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import { parseFrontmatter } from "./frontmatter.ts";
import {
  isIgnoredEntryName,
  resolveContainedDirectory,
  resolveContainedFilePath,
  validateEntryName,
} from "./pathSafety.ts";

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
    readonly saveNote: (input: SaveNoteRequest) => Effect.Effect<NoteDocument, VaultError>;
    readonly createFile: (input: CreateFileRequest) => Effect.Effect<NoteDocument, VaultError>;
    readonly createFolder: (
      input: CreateFolderRequest,
    ) => Effect.Effect<CreateFolderResponse, VaultError>;
    readonly renameEntry: (
      input: RenameEntryRequest,
    ) => Effect.Effect<RenameEntryResponse, VaultError>;
    readonly duplicateFile: (relativePath: string) => Effect.Effect<NoteDocument, VaultError>;
    readonly deleteEntry: (relativePath: string) => Effect.Effect<DeleteEntryResponse, VaultError>;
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

function joinRelative(parent: string, name: string): string {
  return parent ? `${parent}/${name}` : name;
}

function shouldIgnoreChangedPath(rawRelative: string): boolean {
  const segments = rawRelative.replaceAll("\\", "/").split("/").filter(Boolean);
  return segments.some((segment) => isIgnoredEntryName(segment));
}

function assertNoSymlinksInDirectory(dirPath: string): Effect.Effect<void, VaultError> {
  return Effect.gen(function* () {
    const entries = yield* Effect.tryPromise({
      try: () => NodeFsPromises.readdir(dirPath, { withFileTypes: true }),
      catch: () =>
        new VaultError({
          code: "IO_ERROR",
          detail: "Failed to inspect folder before deletion.",
        }),
    });

    const subdirs: string[] = [];
    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        return yield* new VaultError({
          code: "SYMLINK_FORBIDDEN",
          detail: `Cannot delete folder containing symlink: ${entry.name}`,
        });
      }
      if (entry.isDirectory()) {
        subdirs.push(NodePath.join(dirPath, entry.name));
      }
    }

    if (subdirs.length > 0) {
      yield* Effect.forEach(subdirs, assertNoSymlinksInDirectory, { concurrency: 16 });
    }
  });
}

function walkDirectory(
  dirPath: string,
  relativeDir: string,
  images: Map<string, string | null>,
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

    const subdirs: Array<{
      readonly fullPath: string;
      readonly relativePath: string;
      readonly name: string;
    }> = [];
    const files: VaultTreeNode[] = [];
    let fileCount = 0;

    for (const entry of entries) {
      if (isIgnoredEntryName(entry.name) || entry.isSymbolicLink()) {
        continue;
      }

      const fullEntryPath = NodePath.join(dirPath, entry.name);
      const entryRelative = joinRelative(relativeDir, entry.name);

      if (entry.isDirectory()) {
        subdirs.push({ fullPath: fullEntryPath, relativePath: entryRelative, name: entry.name });
      } else if (entry.isFile() && /\.(png|svg|jpe?g|webp|gif)$/i.test(entry.name)) {
        images.set(entry.name, images.has(entry.name) ? null : entryRelative);
      } else if (entry.isFile() && isNoteFilename(entry.name)) {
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

    const nestedFolders = yield* Effect.forEach(
      subdirs,
      (subdir) =>
        walkDirectory(subdir.fullPath, subdir.relativePath, images).pipe(
          Effect.map((nested) => ({
            node: {
              type: "folder" as const,
              path: subdir.relativePath,
              name: subdir.name,
              children: nested.nodes,
            },
            fileCount: nested.fileCount,
          })),
        ),
      { concurrency: 16 },
    );

    const folders: VaultTreeNode[] = [];
    for (const nested of nestedFolders) {
      fileCount += nested.fileCount;
      folders.push(nested.node);
    }

    folders.sort((a, b) => collator.compare(a.name, b.name));
    files.sort((a, b) => collator.compare(a.name, b.name));

    return { nodes: [...folders, ...files], fileCount };
  });
}

function buildNoteDocument(relativePath: string, bytes: Buffer, updatedAt: string): NoteDocument {
  const rawContent = bytes.toString("utf8");
  const revision = NodeCrypto.createHash("sha256").update(bytes).digest("hex");
  const { frontmatter, body } = isHtmlFilename(relativePath)
    ? { body: rawContent, frontmatter: { tags: [], properties: {} } }
    : parseFrontmatter(rawContent);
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
    updatedAt,
  };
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

  let imagePaths: Map<string, string | null> | undefined;
  const getTree: Effect.Effect<VaultTreeResponse, VaultError> = Effect.gen(function* () {
    const images = new Map<string, string | null>();
    const { nodes, fileCount } = yield* walkDirectory(canonicalRoot, "", images);
    imagePaths = images;
    return {
      vaultName,
      fileCount,
      tree: nodes,
      generatedAt: new Date().toISOString(),
    };
  }).pipe(Effect.withSpan("VaultService.getTree"));

  const readNote = Effect.fn("VaultService.readNote")(function* (rawRelativePath: string) {
    const {
      relativePath,
      absolutePath,
      stat: fileStat,
    } = yield* resolveContainedFilePath(canonicalRoot, rawRelativePath);

    if (!isNoteFilename(relativePath)) {
      return yield* new VaultError({
        code: "UNSUPPORTED_FILE",
        detail: `Only Markdown, HTML and Excalidraw files are supported: ${relativePath}`,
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

    const note = buildNoteDocument(relativePath, bytes, fileStat.mtime.toISOString());
    if (!isDrawingNote(note) || !note.rawContent.includes("## Embedded Files")) return note;
    if (!imagePaths) yield* getTree;
    const drawingImages: Record<string, string> = {};
    let remaining = 16 * 1024 * 1024;
    const embedded = note.rawContent.split("## Embedded Files")[1]?.split(/^#|^%%/m, 1)[0] ?? "";
    const links = embedded.matchAll(
      /^([a-zA-Z0-9_-]{16,64}):[ \t]*\[\[([^|\]\r\n]+?\.(png|svg|jpe?g|webp|gif))(?:\|[^\]\r\n]*)?\]\]/gim,
    );
    for (const [, id, target, extension] of links) {
      if (!id || !target || !extension || remaining <= 0) continue;
      const path = imagePaths?.get(target) ?? target;
      const resolved = yield* resolveContainedFilePath(canonicalRoot, path).pipe(Effect.option);
      if (
        resolved._tag === "None" ||
        !resolved.value.stat.isFile() ||
        resolved.value.stat.size > remaining
      )
        continue;
      const data = yield* Effect.promise(() =>
        NodeFsPromises.readFile(resolved.value.absolutePath).catch(() => null),
      );
      if (!data) continue;
      remaining -= data.length;
      const mime = extension.toLowerCase().replace(/^jpg$/, "jpeg").replace(/^svg$/, "svg+xml");
      drawingImages[id] = `data:image/${mime};base64,${data.toString("base64")}`;
    }
    return { ...note, drawingImages };
  });

  const saveNote = Effect.fn("VaultService.saveNote")(function* (input: SaveNoteRequest) {
    const {
      relativePath,
      absolutePath,
      stat: fileStat,
    } = yield* resolveContainedFilePath(canonicalRoot, input.path);

    if (!isNoteFilename(relativePath)) {
      return yield* new VaultError({
        code: "UNSUPPORTED_FILE",
        detail: `Only Markdown, HTML and Excalidraw files are supported: ${relativePath}`,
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

    const bytes = Buffer.from(input.content, "utf8");

    yield* Effect.tryPromise({
      try: () => NodeFsPromises.writeFile(absolutePath, bytes),
      catch: () =>
        new VaultError({
          code: "IO_ERROR",
          detail: `Failed to write file: ${relativePath}`,
          path: relativePath,
        }),
    });

    return buildNoteDocument(relativePath, bytes, new Date().toISOString());
  });

  const createFile = Effect.fn("VaultService.createFile")(function* (input: CreateFileRequest) {
    const parent = yield* resolveContainedDirectory(canonicalRoot, input.parentFolder);
    const cleanName = yield* validateEntryName(input.name);
    const fileName = ensureNoteFilename(cleanName);
    const targetRelative = joinRelative(parent.relativePath, fileName);
    const targetAbsolute = NodePath.join(parent.absolutePath, fileName);
    const content = input.content ?? initialNoteContent(fileName);
    const bytes = Buffer.from(content, "utf8");

    yield* Effect.tryPromise({
      try: () => NodeFsPromises.writeFile(targetAbsolute, bytes, { flag: "wx" }),
      catch: (error) => {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "EEXIST") {
          return new VaultError({
            code: "ALREADY_EXISTS",
            detail: `File already exists: ${targetRelative}`,
            path: targetRelative,
          });
        }
        return new VaultError({
          code: "IO_ERROR",
          detail: `Failed to create file: ${targetRelative}`,
          path: targetRelative,
        });
      },
    });

    const updatedAt = yield* Effect.tryPromise({
      try: () => NodeFsPromises.stat(targetAbsolute).then((info) => info.mtime.toISOString()),
      catch: () => new Date().toISOString(),
    }).pipe(Effect.orElseSucceed(() => new Date().toISOString()));

    return buildNoteDocument(targetRelative, bytes, updatedAt);
  });

  const createFolder = Effect.fn("VaultService.createFolder")(function* (
    input: CreateFolderRequest,
  ) {
    const parent = yield* resolveContainedDirectory(canonicalRoot, input.parentFolder);
    const folderName = yield* validateEntryName(input.name);
    const targetRelative = joinRelative(parent.relativePath, folderName);
    const targetAbsolute = NodePath.join(parent.absolutePath, folderName);

    yield* Effect.tryPromise({
      try: () => NodeFsPromises.mkdir(targetAbsolute),
      catch: (error) => {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "EEXIST") {
          return new VaultError({
            code: "ALREADY_EXISTS",
            detail: `Folder already exists: ${targetRelative}`,
            path: targetRelative,
          });
        }
        return new VaultError({
          code: "IO_ERROR",
          detail: `Failed to create folder: ${targetRelative}`,
          path: targetRelative,
        });
      },
    });

    return { path: targetRelative, name: folderName };
  });

  const renameEntry = Effect.fn("VaultService.renameEntry")(function* (input: RenameEntryRequest) {
    const existing = yield* resolveContainedFilePath(canonicalRoot, input.path);
    const isFile = existing.stat.isFile();
    const isDirectory = existing.stat.isDirectory();

    if (!isFile && !isDirectory) {
      return yield* new VaultError({
        code: "INVALID_PATH",
        detail: `Unsupported entry type: ${existing.relativePath}`,
        path: existing.relativePath,
      });
    }

    if (isFile && !isNoteFilename(existing.relativePath)) {
      return yield* new VaultError({
        code: "UNSUPPORTED_FILE",
        detail: `Only Markdown, HTML and Excalidraw files can be renamed: ${existing.relativePath}`,
        path: existing.relativePath,
      });
    }

    const cleanName = yield* validateEntryName(input.newName);
    const targetName = isFile ? ensureNoteFilename(cleanName, existing.relativePath) : cleanName;
    const parentDir = NodePath.posix.dirname(existing.relativePath);
    const parentRelative = parentDir === "." ? "" : parentDir;
    const targetRelative = joinRelative(parentRelative, targetName);
    const entryType: "file" | "folder" = isFile ? "file" : "folder";

    if (targetRelative === existing.relativePath) {
      return { oldPath: existing.relativePath, newPath: targetRelative, type: entryType };
    }

    const targetAbsolute = NodePath.join(NodePath.dirname(existing.absolutePath), targetName);

    const targetExists = yield* Effect.tryPromise({
      try: () => NodeFsPromises.lstat(targetAbsolute).then(() => true),
      catch: () => false,
    }).pipe(Effect.orElseSucceed(() => false));

    if (targetExists) {
      return yield* new VaultError({
        code: "ALREADY_EXISTS",
        detail: `Target already exists: ${targetRelative}`,
        path: targetRelative,
      });
    }

    yield* Effect.tryPromise({
      try: () => NodeFsPromises.rename(existing.absolutePath, targetAbsolute),
      catch: () =>
        new VaultError({
          code: "IO_ERROR",
          detail: `Failed to rename ${existing.relativePath} to ${targetRelative}`,
          path: existing.relativePath,
        }),
    });

    return { oldPath: existing.relativePath, newPath: targetRelative, type: entryType };
  });

  const duplicateFile = Effect.fn("VaultService.duplicateFile")(function* (
    rawRelativePath: string,
  ) {
    const existing = yield* resolveContainedFilePath(canonicalRoot, rawRelativePath);
    if (!existing.stat.isFile() || !isNoteFilename(existing.relativePath)) {
      return yield* new VaultError({
        code: "UNSUPPORTED_FILE",
        detail: `Only Markdown, HTML and Excalidraw files can be duplicated: ${existing.relativePath}`,
        path: existing.relativePath,
      });
    }

    const bytes = yield* Effect.tryPromise({
      try: () => NodeFsPromises.readFile(existing.absolutePath),
      catch: () =>
        new VaultError({
          code: "IO_ERROR",
          detail: `Failed to read file for duplication: ${existing.relativePath}`,
          path: existing.relativePath,
        }),
    });

    const parentDir = NodePath.posix.dirname(existing.relativePath);
    const parentRelative = parentDir === "." ? "" : parentDir;
    const parentAbsolute = NodePath.dirname(existing.absolutePath);
    const sourceName = NodePath.posix.basename(existing.relativePath);

    for (let attempt = 1; attempt <= 100; attempt += 1) {
      const candidateName = duplicateNoteName(sourceName, attempt);
      const candidateAbsolute = NodePath.join(parentAbsolute, candidateName);
      const candidateRelative = joinRelative(parentRelative, candidateName);

      const written = yield* Effect.tryPromise({
        try: () =>
          NodeFsPromises.writeFile(candidateAbsolute, bytes, { flag: "wx" }).then(() => true),
        catch: (error) => {
          const code = (error as NodeJS.ErrnoException).code;
          if (code === "EEXIST") return "EEXIST" as const;
          return new VaultError({
            code: "IO_ERROR",
            detail: `Failed to duplicate file: ${candidateRelative}`,
            path: candidateRelative,
          });
        },
      }).pipe(
        Effect.catchIf(
          (error): error is "EEXIST" => error === "EEXIST",
          () => Effect.succeed(false),
        ),
      );

      if (written) {
        const updatedAt = yield* Effect.tryPromise({
          try: () =>
            NodeFsPromises.stat(candidateAbsolute).then((info) => info.mtime.toISOString()),
          catch: () => new Date().toISOString(),
        }).pipe(Effect.orElseSucceed(() => new Date().toISOString()));

        return buildNoteDocument(candidateRelative, bytes, updatedAt);
      }
    }

    return yield* new VaultError({
      code: "ALREADY_EXISTS",
      detail: `Could not allocate a unique copy name for ${existing.relativePath}`,
      path: existing.relativePath,
    });
  });

  const deleteEntry = Effect.fn("VaultService.deleteEntry")(function* (rawRelativePath: string) {
    const existing = yield* resolveContainedFilePath(canonicalRoot, rawRelativePath);

    if (existing.stat.isFile()) {
      yield* Effect.tryPromise({
        try: () => NodeFsPromises.unlink(existing.absolutePath),
        catch: () =>
          new VaultError({
            code: "IO_ERROR",
            detail: `Failed to delete file: ${existing.relativePath}`,
            path: existing.relativePath,
          }),
      });
      return { deletedPath: existing.relativePath, type: "file" as const };
    }

    if (existing.stat.isDirectory()) {
      yield* assertNoSymlinksInDirectory(existing.absolutePath);
      yield* Effect.tryPromise({
        try: () => NodeFsPromises.rm(existing.absolutePath, { recursive: true, force: false }),
        catch: () =>
          new VaultError({
            code: "IO_ERROR",
            detail: `Failed to delete folder: ${existing.relativePath}`,
            path: existing.relativePath,
          }),
      });
      return { deletedPath: existing.relativePath, type: "folder" as const };
    }

    return yield* new VaultError({
      code: "INVALID_PATH",
      detail: `Unsupported entry type: ${existing.relativePath}`,
      path: existing.relativePath,
    });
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
    saveNote,
    createFile,
    createFolder,
    renameEntry,
    duplicateFile,
    deleteEntry,
    watch,
  });
});

export const layer = Layer.effect(VaultService, make);
