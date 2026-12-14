import "vite-plus/test/config";
import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: ["src/index.ts"],
    outDir: "dist",
    sourcemap: true,
    minify: true,
    clean: true,
    deps: {
      alwaysBundle: [/^@t3-obsidian\//],
      neverBundle: ["ws"],
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
