import * as NodeFsPromises from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodePath from "node:path";
import {
  VaultError,
  isVaultError,
  vaultErrorToHttpStatus,
  type HealthResponse,
  type VaultApiError,
  type VaultEvent,
} from "@t3-obsidian/contracts";
import { VaultService, isInsideRoot } from "@t3-obsidian/vault";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import type * as Scope from "effect/Scope";
import { WebSocket, WebSocketServer } from "ws";

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

export interface StartAppServerOptions {
  readonly host: string;
  readonly port: number;
  readonly webDistDir?: string | undefined;
}

export interface BoundServer {
  readonly host: string;
  readonly port: number;
  readonly url: string;
}

function sendJson(res: NodeHttp.ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

function sendVaultFailure(res: NodeHttp.ServerResponse, error: unknown): void {
  if (isVaultError(error)) {
    sendJson(res, vaultErrorToHttpStatus(error.code), error.toPayload());
    return;
  }
  const fallback: VaultApiError = {
    code: "IO_ERROR",
    message: "Unexpected server error.",
  };
  sendJson(res, 500, fallback);
}

async function tryServeStatic(
  webDistDir: string,
  pathname: string,
  res: NodeHttp.ServerResponse,
): Promise<boolean> {
  const safePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const candidate = NodePath.resolve(webDistDir, safePath);

  if (candidate !== webDistDir && !isInsideRoot(webDistDir, candidate)) {
    return false;
  }

  let targetFile = candidate;
  try {
    const info = await NodeFsPromises.stat(targetFile);
    if (!info.isFile()) {
      targetFile = NodePath.join(webDistDir, "index.html");
    }
  } catch {
    targetFile = NodePath.join(webDistDir, "index.html");
  }

  try {
    const content = await NodeFsPromises.readFile(targetFile);
    const ext = NodePath.extname(targetFile).toLowerCase();
    res.writeHead(200, {
      "Content-Type": CONTENT_TYPES[ext] ?? "application/octet-stream",
    });
    res.end(content);
    return true;
  } catch {
    return false;
  }
}

export const startAppServer: (
  options: StartAppServerOptions,
) => Effect.Effect<BoundServer, VaultError, VaultService.VaultService | Scope.Scope> = Effect.fn(
  "AppServer.start",
)(function* (options: StartAppServerOptions) {
  const vault = yield* VaultService.VaultService;
  const runPromiseExit = Effect.runPromiseExitWith(yield* Effect.context<never>());
  const wss = new WebSocketServer({ noServer: true });

  const broadcast = (event: VaultEvent): void => {
    const payload = JSON.stringify(event);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  };

  yield* vault.watch(broadcast);

  const server = NodeHttp.createServer(
    async (req: NodeHttp.IncomingMessage, res: NodeHttp.ServerResponse) => {
      const method = req.method ?? "GET";
      const url = new URL(req.url ?? "/", "http://127.0.0.1");

      if (method !== "GET" && method !== "HEAD") {
        sendJson(res, 405, {
          code: "INVALID_PATH",
          message: "Method not allowed.",
        } satisfies VaultApiError);
        return;
      }

      if (url.pathname === "/api/health") {
        const payload: HealthResponse = { ok: true, vaultName: vault.vaultName };
        sendJson(res, 200, payload);
        return;
      }

      if (url.pathname === "/api/tree") {
        const exit = await runPromiseExit(vault.getTree);
        if (Exit.isSuccess(exit)) {
          sendJson(res, 200, exit.value);
        } else {
          const failure = exit.cause.reasons.find((reason) => reason._tag === "Fail")?.error;
          sendVaultFailure(res, failure);
        }
        return;
      }

      if (url.pathname === "/api/note") {
        const notePath = url.searchParams.get("path");
        if (!notePath) {
          sendVaultFailure(
            res,
            new VaultError({
              code: "INVALID_PATH",
              detail: "Missing required 'path' query parameter.",
            }),
          );
          return;
        }
        const exit = await runPromiseExit(vault.readNote(notePath));
        if (Exit.isSuccess(exit)) {
          sendJson(res, 200, exit.value);
        } else {
          const failure = exit.cause.reasons.find((reason) => reason._tag === "Fail")?.error;
          sendVaultFailure(res, failure);
        }
        return;
      }

      if (url.pathname.startsWith("/api/")) {
        sendJson(res, 404, {
          code: "NOT_FOUND",
          message: "API endpoint not found.",
        } satisfies VaultApiError);
        return;
      }

      if (options.webDistDir && (await tryServeStatic(options.webDistDir, url.pathname, res))) {
        return;
      }

      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
    },
  );

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/ws") {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  const bound = yield* Effect.acquireRelease(
    Effect.tryPromise({
      try: () =>
        new Promise<BoundServer>((resolve, reject) => {
          server.once("error", reject);
          server.listen(options.port, options.host, () => {
            server.off("error", reject);
            const address = server.address();
            const boundPort = typeof address === "object" && address ? address.port : options.port;
            resolve({
              host: options.host,
              port: boundPort,
              url: `http://${options.host}:${boundPort}`,
            });
          });
        }),
      catch: () =>
        new VaultError({
          code: "IO_ERROR",
          detail: `Failed to bind HTTP server on ${options.host}:${options.port}`,
        }),
    }),
    () =>
      Effect.promise(async () => {
        for (const client of wss.clients) {
          client.terminate();
        }
        await new Promise<void>((resolve) => wss.close(() => resolve()));
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }),
  );

  return bound;
});
