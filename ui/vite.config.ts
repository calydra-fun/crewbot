import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The page has a strict content policy, so files stay files and no data: address is made.
export default defineConfig({ plugins: [react()], build: { outDir: "../dist/ui", emptyOutDir: true, assetsInlineLimit: 0 }, server: { port: 3421, strictPort: true, proxy: { "/api": "http://127.0.0.1:3420" } } });
