import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import process, { cwd } from "node:process";
import { fileURLToPath, URL } from "node:url";

const clientDirectory = fileURLToPath(new URL(".", import.meta.url));
const sharedDirectory = fileURLToPath(new URL("../shared/", import.meta.url));

export default defineConfig(({ mode }) => {
  const { EOPD_TUNNEL_HOST } = loadEnv(mode, cwd(), "EOPD_");
  const releaseTarget = process.env.EOPD_RELEASE_TARGET;
  if (releaseTarget && releaseTarget !== "production") {
    throw new Error("EOPD_RELEASE_TARGET must be production when set.");
  }
  if (releaseTarget === "production" || process.env.EOPD_DEFENSE_PREVIEW === "1" || process.env.VERCEL === "1") {
    const production = releaseTarget === "production";
    const { VITE_API_URL, VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, VITE_APPLICATION_MFA_RELEASE } = loadEnv(mode, cwd(), "VITE_");
    const previewDeployment = process.env.EOPD_DEFENSE_PREVIEW === "1" ||
      (process.env.VERCEL === "1" && process.env.VERCEL_ENV !== "production") ||
      (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production");
    if (previewDeployment && VITE_APPLICATION_MFA_RELEASE === "enabled") {
      throw new Error("VITE_APPLICATION_MFA_RELEASE cannot be enabled for a preview build.");
    }
    if (production && VITE_APPLICATION_MFA_RELEASE !== "enabled") {
      throw new Error("VITE_APPLICATION_MFA_RELEASE must be enabled for a production build.");
    }
    if (!production && VITE_APPLICATION_MFA_RELEASE === "enabled") {
      throw new Error("VITE_APPLICATION_MFA_RELEASE cannot be enabled for a preview build.");
    }
    let apiUrl;
    try {
      apiUrl = new URL(VITE_API_URL);
    } catch {
      throw new Error("VITE_API_URL must be an HTTPS API URL for the hosted build.");
    }
    const approvedApiHost = production
      ? "e-opd-production-api.onrender.com"
      : process.env.EOPD_DEFENSE_PREVIEW === "1"
        ? "e-opd-bbhmc-defense-api.onrender.com"
        : null;
    if (
      apiUrl.protocol !== "https:" || apiUrl.pathname !== "/api" ||
      apiUrl.port || apiUrl.username || apiUrl.password || apiUrl.search || apiUrl.hash ||
      (approvedApiHost && apiUrl.hostname !== approvedApiHost)
    ) {
      throw new Error("VITE_API_URL must be the approved HTTPS API URL ending in /api without credentials or query parameters.");
    }
    let authUrl;
    try { authUrl = new URL(VITE_SUPABASE_URL); } catch {
      throw new Error("VITE_SUPABASE_URL must be the HTTPS Supabase Auth project URL.");
    }
    if (authUrl.protocol !== "https:" || authUrl.pathname !== "/" || authUrl.port ||
        authUrl.username || authUrl.password || authUrl.search || authUrl.hash ||
        (production && authUrl.hostname !== "khqovdlsgzjyfzmuckyy.supabase.co") ||
        !authUrl.hostname.endsWith(".supabase.co")) {
      throw new Error("VITE_SUPABASE_URL must be the approved HTTPS Supabase Auth project URL.");
    }
    if (!/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(VITE_SUPABASE_PUBLISHABLE_KEY ?? "")) {
      throw new Error("VITE_SUPABASE_PUBLISHABLE_KEY must be a Supabase publishable key.");
    }
  }
  const allowedHosts = EOPD_TUNNEL_HOST ? [EOPD_TUNNEL_HOST] : [];
  const proxy = {
    "/api": "http://127.0.0.1:4000",
    "/socket.io": {
      target: "http://127.0.0.1:4000",
      ws: true,
    },
  };

  return {
    // Browser fixtures can run another Vite server against this client root.
    // Keep their default cache from replacing the running app's dependencies.
    cacheDir: fileURLToPath(new URL("./node_modules/.vite/eopd-app/", import.meta.url)),
    optimizeDeps: {
      include: [
        "@tiptap/core",
        "@tiptap/pm/state",
        "@tiptap/react",
        "@tiptap/starter-kit",
        "@tiptap/extension-text-align",
      ],
    },
    plugins: [
      {
        name: "watch-shared-modules",
        configureServer(server) {
          server.watcher.add(sharedDirectory);
        },
      },
      react(),
      tailwindcss(),
      VitePWA({
        registerType: "prompt",
        // PwaExperience owns registration so updating one tab cannot reload
        // another tab's unfinished work or an unattended queue display.
        injectRegister: false,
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
          clientsClaim: true,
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
      fs: { allow: [clientDirectory, sharedDirectory] },
    },
    preview: {
      port: 4173,
      strictPort: true,
      allowedHosts,
      proxy,
    },
  };
});
