import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { defineConfig } from "vitest/config";

const backend = process.env.REDGUARD_API ?? "http://localhost:8000";

const assets = createHash("sha256");
for (const name of readdirSync("public/assets", { recursive: true }).map(String).sort())
  if (statSync(`public/assets/${name}`).isFile()) assets.update(name).update(readFileSync(`public/assets/${name}`));

export default defineConfig({
  define: { __ASSETS__: JSON.stringify(assets.digest("hex").slice(0, 10)) },
  plugins: [react(), tailwindcss()],
  // The backend caches /build forever because those names contain a content hash.
  build: { assetsDir: "build", target: "es2022" },
  server: { proxy: { "/api": backend, "/ws": { target: backend, ws: true } } },
  test: { environment: "node" },
});
