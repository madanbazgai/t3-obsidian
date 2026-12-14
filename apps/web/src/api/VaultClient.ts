import {
  decodeNoteDocument,
  decodeVaultApiError,
  decodeVaultEvent,
  decodeVaultTreeResponse,
  type NoteDocument,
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

const fetchJson = Effect.fn("VaultClient.fetchJson")(function* (url: string) {
  const response = yield* Effect.tryPromise({
    try: (signal) => fetch(url, { signal }),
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
  fetchTree: fetchJson("/api/tree").pipe(
    Effect.flatMap((json) =>
      decodeVaultTreeResponse(json).pipe(
        Effect.mapError(
          () =>
            new VaultRequestError({
              code: "IO_ERROR",
              detail: "Invalid vault tree payload.",
              status: 500,
            }),
        ),
      ),
    ),
    Effect.withSpan("VaultClient.fetchTree"),
  ),
  fetchNote: Effect.fn("VaultClient.fetchNote")(function* (notePath: string) {
    const json = yield* fetchJson(`/api/note?path=${encodeURIComponent(notePath)}`);
    return yield* decodeNoteDocument(json).pipe(
      Effect.mapError(
        () =>
          new VaultRequestError({
            code: "IO_ERROR",
            detail: "Invalid note payload.",
            status: 500,
          }),
      ),
    );
  }),
  subscribe: subscribeVaultEvents,
});
