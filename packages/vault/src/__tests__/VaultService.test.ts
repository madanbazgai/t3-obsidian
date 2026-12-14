import * as NodeFsPromises from "node:fs/promises";
import * as NodeOs from "node:os";
import * as NodePath from "node:path";
import { it } from "@effect/vitest";
import { isVaultError, type VaultEvent } from "@t3-obsidian/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import { afterEach, beforeEach, describe, expect } from "vite-plus/test";
import * as VaultService from "../VaultService.ts";

describe("VaultService", () => {
  let tempRoot = "";
  let vaultDir = "";
  let outsideDir = "";

  beforeEach(async () => {
    tempRoot = await NodeFsPromises.mkdtemp(NodePath.join(NodeOs.tmpdir(), "t3-obsidian-vault-"));
    vaultDir = NodePath.join(tempRoot, "my-vault");
    outsideDir = NodePath.join(tempRoot, "outside");
    await NodeFsPromises.mkdir(NodePath.join(vaultDir, "Architecture"), { recursive: true });
    await NodeFsPromises.mkdir(NodePath.join(vaultDir, "Daily"), { recursive: true });
    await NodeFsPromises.mkdir(NodePath.join(vaultDir, ".obsidian"), { recursive: true });
    await NodeFsPromises.mkdir(outsideDir, { recursive: true });

    await NodeFsPromises.writeFile(
      NodePath.join(vaultDir, "Welcome.md"),
      "---\ntags:\n  - vault\n  - overview\nupdated: 2026-12-14\n---\n\n# Welcome\n\nHello vault.\n",
      "utf8",
    );
    await NodeFsPromises.writeFile(
      NodePath.join(vaultDir, "Architecture", "Layout.md"),
      "# Layout\n",
      "utf8",
    );
    await NodeFsPromises.writeFile(
      NodePath.join(vaultDir, "Daily", "2026-12-14.md"),
      "# Daily\n",
      "utf8",
    );
    await NodeFsPromises.writeFile(NodePath.join(vaultDir, "ignore.txt"), "plain text", "utf8");
    await NodeFsPromises.writeFile(
      NodePath.join(vaultDir, ".obsidian", "app.md"),
      "# hidden\n",
      "utf8",
    );
    await NodeFsPromises.writeFile(NodePath.join(outsideDir, "secret.md"), "# secret\n", "utf8");
    await NodeFsPromises.symlink(
      NodePath.join(outsideDir, "secret.md"),
      NodePath.join(vaultDir, "escape.md"),
    );
  });

  afterEach(async () => {
    if (tempRoot) {
      await NodeFsPromises.rm(tempRoot, { recursive: true, force: true });
    }
  });

  const makeTestLayer = (watchDebounceMs = 40) =>
    VaultService.layer.pipe(
      Layer.provide(
        Layer.succeed(VaultService.VaultConfig, { rootDir: vaultDir, watchDebounceMs }),
      ),
    );

  it.effect("lists folders before files and skips hidden entries, non-markdown, and symlinks", () =>
    Effect.gen(function* () {
      const vault = yield* VaultService.VaultService;
      const result = yield* vault.getTree;

      expect(result.vaultName).toBe("my-vault");
      expect(result.fileCount).toBe(3);
      expect(result.tree.map((node) => `${node.type}:${node.name}`)).toEqual([
        "folder:Architecture",
        "folder:Daily",
        "file:Welcome.md",
      ]);
    }).pipe(Effect.provide(makeTestLayer())),
  );

  it.effect("reads Markdown notes with YAML frontmatter and stable SHA-256 revision", () =>
    Effect.gen(function* () {
      const vault = yield* VaultService.VaultService;
      const first = yield* vault.readNote("Welcome.md");
      const second = yield* vault.readNote("Welcome.md");

      expect(first.displayName).toBe("Welcome");
      expect(first.folder).toBe("");
      expect(first.frontmatter.tags).toEqual(["vault", "overview"]);
      expect(first.frontmatter.updated).toBe("2026-12-14");
      expect(first.content.trim()).toBe("# Welcome\n\nHello vault.");
      expect(first.revision).toMatch(/^[a-f0-9]{64}$/);
      expect(first.revision).toBe(second.revision);
    }).pipe(Effect.provide(makeTestLayer())),
  );

  it.effect("rejects traversal, symlinks, hidden paths, non-markdown, and missing notes", () =>
    Effect.gen(function* () {
      const vault = yield* VaultService.VaultService;
      const cases = [
        ["../outside/secret.md", "OUTSIDE_ROOT"],
        ["/etc/passwd", "OUTSIDE_ROOT"],
        ["escape.md", "SYMLINK_FORBIDDEN"],
        [".obsidian/app.md", "OUTSIDE_ROOT"],
        ["ignore.txt", "UNSUPPORTED_FILE"],
        ["Missing.md", "NOT_FOUND"],
      ] as const;

      for (const [candidate, expectedCode] of cases) {
        const exit = yield* Effect.exit(vault.readNote(candidate));
        expect(Exit.isFailure(exit)).toBe(true);
        if (Exit.isFailure(exit)) {
          const failure = exit.cause.reasons.find((r) => r._tag === "Fail")?.error;
          expect(isVaultError(failure)).toBe(true);
          if (isVaultError(failure)) {
            expect(failure.code).toBe(expectedCode);
          }
        }
      }
    }).pipe(Effect.provide(makeTestLayer())),
  );

  it.live("emits debounced vault.changed events within a Scope", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const vault = yield* VaultService.VaultService;
        const firstEvent = yield* Deferred.make<VaultEvent>();

        yield* vault.watch((event) => {
          Deferred.doneUnsafe(firstEvent, Exit.succeed(event));
        });

        yield* Effect.promise(() =>
          NodeFsPromises.writeFile(
            NodePath.join(vaultDir, "Architecture", "NewNote.md"),
            "# New\n",
            "utf8",
          ),
        );

        const received = yield* Deferred.await(firstEvent).pipe(Effect.timeout("2 seconds"));
        expect(received.type).toBe("vault.changed");
      }),
    ).pipe(Effect.provide(makeTestLayer(30))),
  );

  it.effect("keeps HTML source intact through file operations", () =>
    Effect.gen(function* () {
      const vault = yield* VaultService.VaultService;
      const created = yield* vault.createFile({ parentFolder: "", name: "cats.html" });
      expect(created.path).toBe("cats.html");
      expect(created.rawContent).toBe("");
      expect((yield* vault.getTree).tree).toContainEqual(
        expect.objectContaining({ path: created.path }),
      );
      const content = "---\ntags: [cats]\n---\n<h1>Cats</h1>";
      yield* vault.saveNote({ path: created.path, content });
      const read = yield* vault.readNote(created.path);
      expect(read.content).toBe(content);
      expect(read.frontmatter.tags).toEqual([]);
      const copy = yield* vault.duplicateFile(created.path);
      expect(copy.path).toBe("cats copy.html");
      yield* vault.renameEntry({ path: copy.path, newName: "dogs" });
      expect((yield* vault.readNote("dogs.html")).rawContent).toBe(content);
    }).pipe(Effect.provide(makeTestLayer())),
  );

  it.effect("reads drawing files and resolves only contained Obsidian attachments", () =>
    Effect.gen(function* () {
      const vault = yield* VaultService.VaultService;
      const raw = '{"type":"excalidraw","elements":[]}';
      yield* Effect.promise(async () => {
        await NodeFsPromises.writeFile(NodePath.join(vaultDir, "Sketch.excalidraw"), raw);
        await NodeFsPromises.writeFile(NodePath.join(vaultDir, "Daily", "cat.png"), "image");
        await NodeFsPromises.writeFile(NodePath.join(outsideDir, "private.png"), "private");
        await NodeFsPromises.symlink(
          NodePath.join(outsideDir, "private.png"),
          NodePath.join(vaultDir, "escape.png"),
        );
        await NodeFsPromises.writeFile(
          NodePath.join(vaultDir, "Drawing.md"),
          [
            "---",
            "excalidraw-plugin: parsed",
            "---",
            "## Embedded Files",
            "aaaaaaaaaaaaaaaa: [[cat.png|100%]]",
            "bbbbbbbbbbbbbbbb: [[escape.png]]",
            "cccccccccccccccc: [[../outside/private.png]]",
            "%%",
            "## Drawing",
            "```json",
            raw,
            "```",
          ].join("\n"),
        );
      });
      const note = yield* vault.readNote("Drawing.md");
      expect(note.drawingImages).toEqual({ aaaaaaaaaaaaaaaa: "data:image/png;base64,aW1hZ2U=" });
      expect((yield* vault.getTree).fileCount).toBe(5);
      expect((yield* vault.readNote("Sketch.excalidraw")).rawContent).toBe(raw);
    }).pipe(Effect.provide(makeTestLayer())),
  );

  it.effect("creates, duplicates, renames, and deletes files and folders inside root", () =>
    Effect.gen(function* () {
      const vault = yield* VaultService.VaultService;

      const folder = yield* vault.createFolder({ parentFolder: "Architecture", name: "Specs" });
      expect(folder).toEqual({ path: "Architecture/Specs", name: "Specs" });

      const created = yield* vault.createFile({
        parentFolder: "Architecture/Specs",
        name: "API Design",
      });
      expect(created.path).toBe("Architecture/Specs/API Design.md");
      expect(created.content).toBe("# API Design\n");

      const duplicateExit = yield* Effect.exit(
        vault.createFile({ parentFolder: "Architecture/Specs", name: "API Design" }),
      );
      expect(Exit.isFailure(duplicateExit)).toBe(true);

      const copy = yield* vault.duplicateFile("Architecture/Specs/API Design.md");
      expect(copy.path).toBe("Architecture/Specs/API Design copy.md");
      expect(copy.content).toBe("# API Design\n");

      const renamedFile = yield* vault.renameEntry({
        path: "Architecture/Specs/API Design copy.md",
        newName: "API v2",
      });
      expect(renamedFile).toEqual({
        oldPath: "Architecture/Specs/API Design copy.md",
        newPath: "Architecture/Specs/API v2.md",
        type: "file",
      });

      const renamedFolder = yield* vault.renameEntry({
        path: "Architecture/Specs",
        newName: "RFCs",
      });
      expect(renamedFolder).toEqual({
        oldPath: "Architecture/Specs",
        newPath: "Architecture/RFCs",
        type: "folder",
      });

      const deletedFile = yield* vault.deleteEntry("Architecture/RFCs/API v2.md");
      expect(deletedFile).toEqual({ deletedPath: "Architecture/RFCs/API v2.md", type: "file" });

      const deletedFolder = yield* vault.deleteEntry("Architecture/RFCs");
      expect(deletedFolder).toEqual({ deletedPath: "Architecture/RFCs", type: "folder" });

      const afterTree = yield* vault.getTree;
      expect(afterTree.fileCount).toBe(3);

      const saved = yield* vault.saveNote({
        path: "Welcome.md",
        content: "---\ntags: [edited]\n---\n\n# Welcome Updated\n\nNew paragraph.\n",
      });
      expect(saved.path).toBe("Welcome.md");
      expect(saved.frontmatter.tags).toEqual(["edited"]);
      expect(saved.content).toContain("# Welcome Updated");

      const reread = yield* vault.readNote("Welcome.md");
      expect(reread.revision).toBe(saved.revision);
      expect(reread.rawContent).toBe(
        "---\ntags: [edited]\n---\n\n# Welcome Updated\n\nNew paragraph.\n",
      );
    }).pipe(Effect.provide(makeTestLayer())),
  );
});
