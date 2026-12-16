import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const backend = process.env.REDGUARD_API ?? "http://localhost:8000";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The backend caches /build forever because those names contain a content hash.
  build: { assetsDir: "build", target: "es2022" },
  server: { proxy: { "/api": backend, "/ws": { target: backend, ws: true } } },
  test: { environment: "node" },
});
