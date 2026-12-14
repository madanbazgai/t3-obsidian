import { cpSync } from "node:fs";
import "vite-plus/test/config";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

const serverTarget = process.env.VITE_API_TARGET ?? "http://127.0.0.1:4170";

export default defineConfig({
  plugins: [
    {
      name: "drawing-fonts",
      apply: "build",
      writeBundle(options) {
        if (options.dir)
          cpSync(
            "node_modules/@excalidraw/excalidraw/dist/prod/fonts",
            `${options.dir}/excalidraw/fonts`,
            { recursive: true },
          );
      },
    },
    react({ compiler: true }),
    tailwindcss(),
  ],
  build: {
    rolldownOptions: {
      output: {
        // Keep shared font helpers out of the DOM-dependent editor bundle.
        manualChunks(id, { getModuleInfo }) {
          if (
            id.includes("@excalidraw/") &&
            getModuleInfo(id)?.importers.some((path) => path.endsWith("/subset-worker.chunk.js"))
          )
            return id.split("/").pop()?.replace(".js", "");
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: serverTarget,
        changeOrigin: true,
      },
      "/ws": {
        target: serverTarget.replace(/^http/, "ws"),
        ws: true,
      },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    css: false,
  },
});
