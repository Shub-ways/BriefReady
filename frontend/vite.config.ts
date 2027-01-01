import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // The longest tests take seconds, and more on a busy computer.
  test: { testTimeout: 20_000 },
  server: {
    port: 5173,
    strictPort: true,
    // The browser only ever calls its own origin, so the API needs no CORS setup.
    proxy: { "/api": "http://127.0.0.1:8000" },
  },
});
