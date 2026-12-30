import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    include: ["src/**/*.{test,spec}.{ts,tsx}", "eslint.config.test.ts"],
    setupFiles: ["src/__tests__/setupOxshogi.ts"],
  },
  plugins: [react()],
  css: {
    preprocessorOptions: {
      scss: { fatalDeprecations: ["slash-div"] },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
