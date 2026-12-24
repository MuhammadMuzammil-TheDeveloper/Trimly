import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The dev server proxies /api and /auth to the TRIMLY backend, so the browser talks to
// a single origin and no CORS setup is needed during development.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const backend = env.VITE_BACKEND_URL || "http://localhost:5000";

  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      proxy: {
        "/api": { target: backend, changeOrigin: true },
        "/auth": { target: backend, changeOrigin: true }, // silent token refresh
      },
    },
    preview: {
      port: 4173,
      proxy: {
        "/api": { target: backend, changeOrigin: true },
        "/auth": { target: backend, changeOrigin: true }, // silent token refresh
      },
    },
  };
});
