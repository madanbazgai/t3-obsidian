import * as NodeFsPromises from "node:fs/promises";
import * as NodeOs from "node:os";
import * as NodePath from "node:path";
import { it } from "@effect/vitest";
import {
  decodeCreateFolderResponse,
  decodeDeleteEntryResponse,
  decodeHealthResponse,
  decodeNoteDocument,
  decodeRenameEntryResponse,
  decodeVaultApiError,
  decodeVaultEvent,
  decodeVaultTreeResponse,
} from "@t3-obsidian/contracts";
import { VaultService } from "@t3-obsidian/vault";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import { afterEach, beforeEach, describe, expect } from "vite-plus/test";
import { WebSocket } from "ws";
import { startAppServer } from "../AppServer.ts";

describe("AppServer", () => {
  let tempRoot = "";
  let vaultDir = "";

  beforeEach(async () => {
    tempRoot = await NodeFsPromises.mkdtemp(NodePath.join(NodeOs.tmpdir(), "t3-obsidian-server-"));
    vaultDir = NodePath.join(tempRoot, "vault");
    await NodeFsPromises.mkdir(NodePath.join(vaultDir, "Notes"), { recursive: true });
    await NodeFsPromises.writeFile(
      NodePath.join(vaultDir, "Notes", "Alpha.md"),
      "# Alpha\n\nBody.\n",
      "utf8",
    );
  });

  afterEach(async () => {
    if (tempRoot) {
      await NodeFsPromises.rm(tempRoot, { recursive: true, force: true });
    }
  });

  const makeVaultLayer = () =>
    VaultService.layer.pipe(
      Layer.provide(
        Layer.succeed(VaultService.VaultConfig, { rootDir: vaultDir, watchDebounceMs: 30 }),
      ),
    );

  it.live("serves health, tree, note reads, and typed error status codes", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const bound = yield* startAppServer({ host: "127.0.0.1", port: 0 });

        const healthRes = yield* Effect.promise(() => fetch(`${bound.url}/api/health`));
        expect(healthRes.status).toBe(200);
        const health = yield* decodeHealthResponse(yield* Effect.promise(() => healthRes.json()));
        expect(health).toEqual({ ok: true, vaultName: "vault" });

        const treeRes = yield* Effect.promise(() => fetch(`${bound.url}/api/tree`));
        expect(treeRes.status).toBe(200);
        const tree = yield* decodeVaultTreeResponse(yield* Effect.promise(() => treeRes.json()));
        expect(tree.fileCount).toBe(1);

        const noteRes = yield* Effect.promise(() =>
          fetch(`${bound.url}/api/note?path=${encodeURIComponent("Notes/Alpha.md")}`),
        );
        expect(noteRes.status).toBe(200);
        const note = yield* decodeNoteDocument(yield* Effect.promise(() => noteRes.json()));
        expect(note.displayName).toBe("Alpha");
        expect(note.content).toContain("# Alpha");

        const missingParamRes = yield* Effect.promise(() => fetch(`${bound.url}/api/note`));
        expect(missingParamRes.status).toBe(400);
        const missingErr = yield* decodeVaultApiError(
          yield* Effect.promise(() => missingParamRes.json()),
        );
        expect(missingErr.code).toBe("INVALID_PATH");

        const escapeRes = yield* Effect.promise(() =>
          fetch(`${bound.url}/api/note?path=${encodeURIComponent("../outside.md")}`),
        );
        expect(escapeRes.status).toBe(403);
        const escapeErr = yield* decodeVaultApiError(yield* Effect.promise(() => escapeRes.json()));
        expect(escapeErr.code).toBe("OUTSIDE_ROOT");

        const notFoundRes = yield* Effect.promise(() =>
          fetch(`${bound.url}/api/note?path=${encodeURIComponent("Notes/Nope.md")}`),
        );
        expect(notFoundRes.status).toBe(404);
        const notFoundErr = yield* decodeVaultApiError(
          yield* Effect.promise(() => notFoundRes.json()),
        );
        expect(notFoundErr.code).toBe("NOT_FOUND");
      }),
    ).pipe(Effect.provide(makeVaultLayer())),
  );

  it.live("broadcasts vault.changed events over WebSocket on external file edits", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const bound = yield* startAppServer({ host: "127.0.0.1", port: 0 });
        const wsUrl = bound.url.replace("http://", "ws://") + "/ws";
        const socket = new WebSocket(wsUrl);

        yield* Effect.acquireRelease(
          Effect.promise(
            () =>
              new Promise<void>((resolve, reject) => {
                socket.once("open", () => resolve());
                socket.once("error", reject);
              }),
          ),
          () => Effect.sync(() => socket.close()),
        );

        const messageDeferred = yield* Deferred.make<unknown>();
        socket.once("message", (data) => {
          Deferred.doneUnsafe(messageDeferred, Exit.succeed(JSON.parse(String(data))));
        });

        yield* Effect.promise(() =>
          NodeFsPromises.writeFile(
            NodePath.join(vaultDir, "Notes", "Alpha.md"),
            "# Alpha\n\nUpdated.\n",
            "utf8",
          ),
        );

        const raw = yield* Deferred.await(messageDeferred).pipe(Effect.timeout("2 seconds"));
        const event = yield* decodeVaultEvent(raw);
        expect(event.type).toBe("vault.changed");
      }),
    ).pipe(Effect.provide(makeVaultLayer())),
  );

  it.live("handles create folder/file, duplicate, rename, and delete HTTP endpoints", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const bound = yield* startAppServer({ host: "127.0.0.1", port: 0 });
        const post = (endpoint: string, body: unknown) =>
          Effect.promise(() =>
            fetch(`${bound.url}${endpoint}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }),
          );

        const folderRes = yield* post("/api/folders", { parentFolder: "Notes", name: "Drafts" });
        expect(folderRes.status).toBe(201);
        const folder = yield* decodeCreateFolderResponse(
          yield* Effect.promise(() => folderRes.json()),
        );
        expect(folder.path).toBe("Notes/Drafts");

        const fileRes = yield* post("/api/files", {
          parentFolder: "Notes/Drafts",
          name: "First Post",
        });
        expect(fileRes.status).toBe(201);
        const file = yield* decodeNoteDocument(yield* Effect.promise(() => fileRes.json()));
        expect(file.path).toBe("Notes/Drafts/First Post.md");

        const saveRes = yield* Effect.promise(() =>
          fetch(`${bound.url}/api/note`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              path: file.path,
              content: "# First Post\n\nEdited via PUT.\n",
            }),
          }),
        );
        expect(saveRes.status).toBe(200);
        const saved = yield* decodeNoteDocument(yield* Effect.promise(() => saveRes.json()));
        expect(saved.content).toContain("Edited via PUT.");

        const conflictRes = yield* post("/api/files", {
          parentFolder: "Notes/Drafts",
          name: "First Post",
        });
        expect(conflictRes.status).toBe(409);

        const dupRes = yield* post("/api/duplicate", { path: file.path });
        expect(dupRes.status).toBe(201);
        const dup = yield* decodeNoteDocument(yield* Effect.promise(() => dupRes.json()));
        expect(dup.path).toBe("Notes/Drafts/First Post copy.md");

        const renameRes = yield* post("/api/rename", { path: dup.path, newName: "Second Post" });
        expect(renameRes.status).toBe(200);
        const renamed = yield* decodeRenameEntryResponse(
          yield* Effect.promise(() => renameRes.json()),
        );
        expect(renamed.newPath).toBe("Notes/Drafts/Second Post.md");

        const delRes = yield* post("/api/delete", { path: "Notes/Drafts" });
        expect(delRes.status).toBe(200);
        const deleted = yield* decodeDeleteEntryResponse(
          yield* Effect.promise(() => delRes.json()),
        );
        expect(deleted).toEqual({ deletedPath: "Notes/Drafts", type: "folder" });
      }),
    ).pipe(Effect.provide(makeVaultLayer())),
  );
});
