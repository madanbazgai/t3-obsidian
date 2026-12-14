import * as NodeFs from "node:fs";
import * as NodePath from "node:path";
import * as NodeUrl from "node:url";

export interface ServerConfig {
  readonly host: string;
  readonly port: number;
  readonly vaultRoot: string;
  readonly webDistDir: string | undefined;
}

const currentDir = NodePath.dirname(NodeUrl.fileURLToPath(import.meta.url));
const repoRoot = NodePath.resolve(currentDir, "../../..");

function readFlag(argv: readonly string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  if (index === -1) return undefined;
  return argv[index + 1];
}

export function resolveServerConfig(
  argv: readonly string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
): ServerConfig {
  const host = readFlag(argv, "--host") ?? env.HOST ?? "127.0.0.1";
  const rawPort = readFlag(argv, "--port") ?? env.PORT ?? "4170";
  const port = Number.parseInt(rawPort, 10);

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid port: ${rawPort}`);
  }

  const rawVaultRoot =
    readFlag(argv, "--vault") ?? env.VAULT_ROOT ?? NodePath.join(repoRoot, "vault");
  const vaultRoot = NodePath.resolve(rawVaultRoot);

  const candidateWebDist = env.WEB_DIST_DIR
    ? NodePath.resolve(env.WEB_DIST_DIR)
    : NodePath.join(repoRoot, "apps/web/dist");
  const webDistDir = NodeFs.existsSync(NodePath.join(candidateWebDist, "index.html"))
    ? candidateWebDist
    : undefined;

  return { host, port, vaultRoot, webDistDir };
}
