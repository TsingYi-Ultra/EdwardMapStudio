import { defineConfig } from "vite";
export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { target: "esnext", assetsInlineLimit: 0 },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["harfbuzzjs"] },
});
