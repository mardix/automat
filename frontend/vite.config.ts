import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:7080",
        changeOrigin: true,
      },
      "/docs": {
        target: "http://localhost:7080",
        changeOrigin: true,
      },
      "/auth": {
        target: "http://localhost:7080",
        changeOrigin: true,
      },
      "/hook": {
        target: "http://localhost:7080",
        changeOrigin: true,
      },
      "/ws": {
        target: "http://localhost:7080",
        ws: true,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
