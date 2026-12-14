import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  oxc: { jsx: { runtime: "automatic" } },
  css: { postcss: { plugins: [] } },
  test: { environment: "node", include: ["tests/**/*.test.ts"] },
});
