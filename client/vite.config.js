import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { cwd } from "node:process";

export default defineConfig(({ mode }) => {
  const { EOPD_TUNNEL_HOST } = loadEnv(mode, cwd(), "EOPD_");
  const allowedHosts = EOPD_TUNNEL_HOST ? [EOPD_TUNNEL_HOST] : [];
  const proxy = {
    "/api": "http://127.0.0.1:4000",
    "/socket.io": {
      target: "http://127.0.0.1:4000",
      ws: true,
    },
  };

  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: "prompt",
        includeAssets: [
          "favicon.svg",
          "apple-touch-icon.png",
          "icons/eopd-icon-192.png",
          "icons/eopd-icon-512.png",
          "icons/eopd-maskable-512.png",
        ],
        manifest: {
          id: "/",
          name: "e-OPD Online Outpatient Portal",
          short_name: "e-OPD",
          description:
            "Online outpatient appointments and live queue monitoring for Balayan Bayview Hospital and Medical Center.",
          lang: "en-PH",
          start_url: "/",
          scope: "/",
          display: "standalone",
          background_color: "#f4faf5",
          theme_color: "#0c3a20",
          categories: ["health", "medical"],
          icons: [
            {
              src: "/icons/eopd-icon-192.png",
              sizes: "192x192",
              type: "image/png",
              purpose: "any",
            },
            {
              src: "/icons/eopd-icon-512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "any",
            },
            {
              src: "/icons/eopd-maskable-512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
        },
        workbox: {
          cleanupOutdatedCaches: true,
          globPatterns: ["**/*.{js,css,html,webp}"],
          navigateFallback: "index.html",
          navigateFallbackDenylist: [
            /^\/api(?:\/|$)/,
            /^\/socket\.io(?:\/|$)/,
          ],
        },
      }),
    ],
    server: {
      port: 5173,
      strictPort: true,
      allowedHosts,
      proxy,
    },
    preview: {
      port: 4173,
      strictPort: true,
      allowedHosts,
      proxy,
    },
  };
});
