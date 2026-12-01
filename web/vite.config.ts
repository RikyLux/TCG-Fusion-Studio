import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const API_PORT = process.env.PORT ?? "8787";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5175,
    proxy: { "/api": `http://localhost:${API_PORT}` },
  },
});
