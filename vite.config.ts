/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist",
    // DESIGN-NOTE: the Game chunk is ~4.9 MB raw / ~1.8 MB gzipped, mostly Rapier's inlined WASM.
    // It is lazy-loaded on Deploy, so the menu stays small. Warn only past that size.
    chunkSizeWarningLimit: 6000,
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
