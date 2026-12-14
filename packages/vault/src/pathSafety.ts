import * as NodeFsPromises from "node:fs/promises";
import * as NodePath from "node:path";
import { VaultError } from "@t3-obsidian/contracts";
import * as Effect from "effect/Effect";

const IGNORED_NAMES = new Set(["node_modules"]);

export function isIgnoredEntryName(name: string): boolean {
  return name.startsWith(".") || IGNORED_NAMES.has(name);
}

export function isInsideRoot(canonicalRoot: string, candidatePath: string): boolean {
  const rel = NodePath.relative(canonicalRoot, candidatePath);
  return rel !== "" && !rel.startsWith("..") && !NodePath.isAbsolute(rel);
}

export const normalizeRelativePath = Effect.fn("VaultPaths.normalizeRelativePath")(function* (
  rawPath: string,
) {
  if (!rawPath || rawPath.includes("\0")) {
    return yield* new VaultError({
      code: "INVALID_PATH",
      detail: "Path must be a non-empty relative path.",
      path: rawPath,
    });
  }

  const normalizedSlashes = rawPath.replaceAll("\\", "/");
  if (normalizedSlashes.startsWith("/") || /^[A-Za-z]:/.test(normalizedSlashes)) {
    return yield* new VaultError({
      code: "OUTSIDE_ROOT",
      detail: "Absolute paths are not allowed.",
      path: rawPath,
    });
  }

  const segments = normalizedSlashes.split("/");
  const cleanSegments: string[] = [];

  for (const segment of segments) {
    if (segment === "" || segment === ".") {
      return yield* new VaultError({
        code: "INVALID_PATH",
        detail: "Path contains empty or dot segments.",
        path: rawPath,
      });
    }
    if (segment === "..") {
      return yield* new VaultError({
        code: "OUTSIDE_ROOT",
        detail: "Path traversal outside vault root is forbidden.",
        path: rawPath,
      });
    }
    if (isIgnoredEntryName(segment)) {
      return yield* new VaultError({
        code: "OUTSIDE_ROOT",
        detail: "Hidden or ignored paths are not accessible.",
        path: rawPath,
      });
    }
    cleanSegments.push(segment);
  }

  return cleanSegments.join("/");
});

function mapFsError(error: unknown, relativePath: string, fallbackMessage: string): VaultError {
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "ENOENT" || code === "ENOTDIR") {
    return new VaultError({
      code: "NOT_FOUND",
      detail: `File not found: ${relativePath}`,
      path: relativePath,
    });
  }
  return new VaultError({
    code: "IO_ERROR",
    detail: `${fallbackMessage}: ${relativePath}`,
    path: relativePath,
  });
}

export const resolveContainedFilePath = Effect.fn("VaultPaths.resolveContainedFilePath")(function* (
  canonicalRoot: string,
  rawRelativePath: string,
) {
  const relativePath = yield* normalizeRelativePath(rawRelativePath);
  const segments = relativePath.split("/");

  // Walk every segment with lstat so symlinks are rejected before realpath follows them.
  let current = canonicalRoot;
  let targetStat: Awaited<ReturnType<typeof NodeFsPromises.lstat>> | undefined;
  for (const segment of segments) {
    current = NodePath.join(current, segment);
    const stat = yield* Effect.tryPromise({
      try: () => NodeFsPromises.lstat(current),
      catch: (error) => mapFsError(error, relativePath, "Unable to inspect path"),
    });

    if (stat.isSymbolicLink()) {
      return yield* new VaultError({
        code: "SYMLINK_FORBIDDEN",
        detail: `Symlinks are not permitted: ${relativePath}`,
        path: relativePath,
      });
    }
    targetStat = stat;
  }

  const resolved = yield* Effect.tryPromise({
    try: () => NodeFsPromises.realpath(current),
    catch: (error) => mapFsError(error, relativePath, "Unable to resolve path"),
  });

  if (!isInsideRoot(canonicalRoot, resolved) || !targetStat) {
    return yield* new VaultError({
      code: "OUTSIDE_ROOT",
      detail: `Resolved path escapes vault root: ${relativePath}`,
      path: relativePath,
    });
  }

  return { relativePath, absolutePath: resolved, stat: targetStat };
});

export const validateEntryName = Effect.fn("VaultPaths.validateEntryName")(function* (
  rawName: string,
) {
  const trimmed = rawName.trim();
  if (!trimmed || trimmed.includes("\0")) {
    return yield* new VaultError({
      code: "INVALID_PATH",
      detail: "Name cannot be empty.",
      path: rawName,
    });
  }
  if (trimmed === "." || trimmed === ".." || trimmed.includes("/") || trimmed.includes("\\")) {
    return yield* new VaultError({
      code: "INVALID_PATH",
      detail: "Name cannot contain path separators or traversal segments.",
      path: rawName,
    });
  }
  if (isIgnoredEntryName(trimmed)) {
    return yield* new VaultError({
      code: "INVALID_PATH",
      detail: "Hidden or reserved names are not allowed.",
      path: rawName,
    });
  }
  return trimmed;
});

export const resolveContainedDirectory = Effect.fn("VaultPaths.resolveContainedDirectory")(
  function* (canonicalRoot: string, rawParentFolder: string) {
    const trimmed = rawParentFolder.trim();
    if (trimmed === "") {
      return { relativePath: "", absolutePath: canonicalRoot };
    }
    const resolved = yield* resolveContainedFilePath(canonicalRoot, trimmed);
    if (!resolved.stat.isDirectory()) {
      return yield* new VaultError({
        code: "INVALID_PATH",
        detail: `Target parent is not a directory: ${resolved.relativePath}`,
        path: resolved.relativePath,
      });
    }
    return { relativePath: resolved.relativePath, absolutePath: resolved.absolutePath };
  },
);
