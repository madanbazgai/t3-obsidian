import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import { VaultService } from "@t3-obsidian/vault";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { startAppServer } from "./AppServer.ts";
import { resolveServerConfig } from "./config.ts";

const config = resolveServerConfig();

const vaultLayer = VaultService.layer.pipe(
  Layer.provide(Layer.succeed(VaultService.VaultConfig, { rootDir: config.vaultRoot })),
);

const program = Effect.scoped(
  Effect.gen(function* () {
    const vault = yield* VaultService.VaultService;
    const bound = yield* startAppServer({
      host: config.host,
      port: config.port,
      webDistDir: config.webDistDir,
    });

    yield* Console.log(`[t3-obsidian] Serving vault "${vault.vaultName}" (${vault.rootDir})`);
    yield* Console.log(`[t3-obsidian] Listening on ${bound.url}`);
    return yield* Effect.never;
  }),
).pipe(Effect.provide(vaultLayer));

NodeRuntime.runMain(program);
