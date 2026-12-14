import {
  decodeCreateFolderResponse,
  decodeDeleteEntryResponse,
  decodeNoteDocument,
  decodeRenameEntryResponse,
  decodeVaultApiError,
  decodeVaultEvent,
  decodeVaultTreeResponse,
  type CreateFileRequest,
  type CreateFolderRequest,
  type CreateFolderResponse,
  type DeleteEntryResponse,
  type NoteDocument,
  type RenameEntryRequest,
  type RenameEntryResponse,
  type SaveNoteRequest,
  type VaultEvent,
  type VaultTreeResponse,
} from "@t3-obsidian/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

export class VaultRequestError extends Schema.TaggedError<VaultRequestError>()(
  "VaultRequestError",
  {
    code: Schema.String,
    detail: Schema.String,
    status: Schema.Finite,
  },
) {
  override get message(): string {
    return this.detail;
  }
}

export class VaultClient extends Context.Service<
  VaultClient,
  {
    readonly fetchTree: Effect.Effect<VaultTreeResponse, VaultRequestError>;
    readonly fetchNote: (notePath: string) => Effect.Effect<NoteDocument, VaultRequestError>;
    readonly saveNote: (input: SaveNoteRequest) => Effect.Effect<NoteDocument, VaultRequestError>;
    readonly createFile: (
      input: CreateFileRequest,
    ) => Effect.Effect<NoteDocument, VaultRequestError>;
    readonly createFolder: (
      input: CreateFolderRequest,
    ) => Effect.Effect<CreateFolderResponse, VaultRequestError>;
    readonly renameEntry: (
      input: RenameEntryRequest,
    ) => Effect.Effect<RenameEntryResponse, VaultRequestError>;
    readonly duplicateFile: (notePath: string) => Effect.Effect<NoteDocument, VaultRequestError>;
    readonly deleteEntry: (
      entryPath: string,
    ) => Effect.Effect<DeleteEntryResponse, VaultRequestError>;
    readonly subscribe: (onEvent: (event: VaultEvent) => void) => () => void;
  }
>()("t3-obsidian/VaultClient") {}

const decodeErrorResponse = Effect.fn("VaultClient.decodeErrorResponse")(function* (
  response: Response,
) {
  const json = yield* Effect.tryPromise({
    try: () => response.json(),
    catch: () =>
      new VaultRequestError({
        code: "IO_ERROR",
        detail: `Request failed (${response.status}).`,
        status: response.status,
      }),
  });
  const parsed = yield* decodeVaultApiError(json).pipe(
    Effect.mapError(
      () =>
        new VaultRequestError({
          code: "IO_ERROR",
          detail: `Request failed (${response.status}).`,
          status: response.status,
        }),
    ),
  );
  return new VaultRequestError({
    code: parsed.code,
    detail: parsed.message,
    status: response.status,
  });
});

const requestJson = Effect.fn("VaultClient.requestJson")(function* (
  url: string,
  init?: { readonly method?: "GET" | "POST" | "PUT"; readonly body?: unknown },
) {
  const response = yield* Effect.tryPromise({
    try: (signal) =>
      fetch(url, {
        signal,
        method: init?.method ?? "GET",
        ...(init?.body !== undefined
          ? {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(init.body),
            }
          : {}),
      }),
    catch: () =>
      new VaultRequestError({
        code: "IO_ERROR",
        detail: "Network request failed.",
        status: 0,
      }),
  });

  if (!response.ok) {
    return yield* yield* decodeErrorResponse(response);
  }

  return yield* Effect.tryPromise({
    try: () => response.json(),
    catch: () =>
      new VaultRequestError({
        code: "IO_ERROR",
        detail: "Invalid JSON response from server.",
        status: response.status,
      }),
  });
});

function decodeOrFail<A>(
  decode: (input: unknown) => Effect.Effect<A, Schema.SchemaError>,
  raw: unknown,
  label: string,
): Effect.Effect<A, VaultRequestError> {
  return decode(raw).pipe(
    Effect.mapError(
      () =>
        new VaultRequestError({
          code: "IO_ERROR",
          detail: `Invalid ${label} payload.`,
          status: 500,
        }),
    ),
  );
}

function subscribeVaultEvents(onEvent: (event: VaultEvent) => void): () => void {
  if (typeof window === "undefined" || typeof WebSocket === "undefined") {
    return () => {};
  }

  let closed = false;
  let socket: WebSocket | undefined;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;

  const connect = () => {
    if (closed) return;
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${protocol}//${window.location.host}/ws`;

    socket = new WebSocket(url);
    socket.addEventListener("open", () => {
      attempt = 0;
    });

    socket.addEventListener("message", (message) => {
      let raw: unknown;
      try {
        raw = JSON.parse(String(message.data));
      } catch {
        return;
      }
      const exit = Effect.runSyncExit(decodeVaultEvent(raw));
      if (Exit.isSuccess(exit)) {
        onEvent(exit.value);
      }
    });

    socket.addEventListener("close", () => {
      if (closed) return;
      const delay = Math.min(500 * 2 ** attempt, 8000);
      attempt += 1;
      reconnectTimer = setTimeout(connect, delay);
    });
  };

  connect();

  return () => {
    closed = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    socket?.close();
  };
}

export const layerLive = Layer.succeed(VaultClient, {
  fetchTree: requestJson("/api/tree").pipe(
    Effect.flatMap((json) => decodeOrFail(decodeVaultTreeResponse, json, "vault tree")),
    Effect.withSpan("VaultClient.fetchTree"),
  ),
  fetchNote: Effect.fn("VaultClient.fetchNote")(function* (notePath: string) {
    const json = yield* requestJson(`/api/note?path=${encodeURIComponent(notePath)}`);
    return yield* decodeOrFail(decodeNoteDocument, json, "note");
  }),
  saveNote: Effect.fn("VaultClient.saveNote")(function* (input: SaveNoteRequest) {
    const json = yield* requestJson("/api/note", { method: "PUT", body: input });
    return yield* decodeOrFail(decodeNoteDocument, json, "saved note");
  }),
  createFile: Effect.fn("VaultClient.createFile")(function* (input: CreateFileRequest) {
    const json = yield* requestJson("/api/files", { method: "POST", body: input });
    return yield* decodeOrFail(decodeNoteDocument, json, "created note");
  }),
  createFolder: Effect.fn("VaultClient.createFolder")(function* (input: CreateFolderRequest) {
    const json = yield* requestJson("/api/folders", { method: "POST", body: input });
    return yield* decodeOrFail(decodeCreateFolderResponse, json, "created folder");
  }),
  renameEntry: Effect.fn("VaultClient.renameEntry")(function* (input: RenameEntryRequest) {
    const json = yield* requestJson("/api/rename", { method: "POST", body: input });
    return yield* decodeOrFail(decodeRenameEntryResponse, json, "rename");
  }),
  duplicateFile: Effect.fn("VaultClient.duplicateFile")(function* (notePath: string) {
    const json = yield* requestJson("/api/duplicate", {
      method: "POST",
      body: { path: notePath },
    });
    return yield* decodeOrFail(decodeNoteDocument, json, "duplicated note");
  }),
  deleteEntry: Effect.fn("VaultClient.deleteEntry")(function* (entryPath: string) {
    const json = yield* requestJson("/api/delete", {
      method: "POST",
      body: { path: entryPath },
    });
    return yield* decodeOrFail(decodeDeleteEntryResponse, json, "delete");
  }),
  subscribe: subscribeVaultEvents,
});
