import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "tailwindcss";
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("demo_road_network")) return "nagpur";
          if (id.includes("/leaflet/") || id.includes("/react-leaflet/"))
            return "maps";
          if (id.includes("/framer-motion/") || id.includes("/motion-dom/"))
            return "motion";
          if (id.includes("/react-dom/")) return "react-dom";
        },
      },
    },
  },
  css: {
    postcss: {
      plugins: [
        tailwind({
          content: ["./frontend/src/**/*.{ts,tsx}"],
          corePlugins: { preflight: false },
        }),
      ],
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5177,
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:8177",
      "/ws": { target: "ws://127.0.0.1:8177", ws: true },
      "/docs": "http://127.0.0.1:8177",
      "/openapi.json": "http://127.0.0.1:8177",
    },
  },
});
