import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The React client lives in client/. In dev, Vite serves it on 5173 and
// proxies the API (/actions) and uploaded PDFs (/blobs) to the Express
// server on 3001, so the browser only ever talks to one origin.
export default defineConfig({
  root: "client",
  plugins: [react(), tailwindcss()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/actions": "http://127.0.0.1:3001",
      "/blobs": "http://127.0.0.1:3001",
    },
  },
  build: {
    outDir: "../dist/client",
    emptyOutDir: true,
  },
});
