import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { cwd } from "node:process";

export default defineConfig(({ mode }) => {
  const { EOPD_TUNNEL_HOST } = loadEnv(mode, cwd(), "EOPD_");
  const releaseTarget = process.env.EOPD_RELEASE_TARGET;
  if (releaseTarget && releaseTarget !== "production") {
    throw new Error("EOPD_RELEASE_TARGET must be production when set.");
  }
  if (releaseTarget === "production" || process.env.EOPD_DEFENSE_PREVIEW === "1" || process.env.VERCEL === "1") {
    const production = releaseTarget === "production";
    const { VITE_API_URL, VITE_CLERK_PUBLISHABLE_KEY, VITE_APPLICATION_MFA_RELEASE, VITE_DPO_EMAIL, VITE_DPO_PHONE } = loadEnv(mode, cwd(), "VITE_");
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
    if (
      apiUrl.protocol !== "https:" || apiUrl.pathname !== "/api" ||
      apiUrl.port || apiUrl.username || apiUrl.password || apiUrl.search || apiUrl.hash ||
      (production && apiUrl.hostname !== "e-opd-production-api.onrender.com")
    ) {
      throw new Error("VITE_API_URL must be the approved HTTPS API URL ending in /api without credentials or query parameters.");
    }
    const keyPattern = production
      ? /^pk_live_[A-Za-z0-9_-]{10,}$/
      : /^pk_test_[A-Za-z0-9_-]{10,}$/;
    if (!keyPattern.test(VITE_CLERK_PUBLISHABLE_KEY ?? "")) {
      throw new Error(`VITE_CLERK_PUBLISHABLE_KEY must use the Clerk ${production ? "live" : "test"} environment.`);
    }
    if (production) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(VITE_DPO_EMAIL ?? "")) {
        throw new Error("VITE_DPO_EMAIL must be the hospital-approved DPO email for a production build.");
      }
      if (!/^\+?[0-9][0-9 ()-]{6,24}$/.test(VITE_DPO_PHONE ?? "") ||
        (VITE_DPO_PHONE?.match(/\d/g)?.length ?? 0) < 7) {
        throw new Error("VITE_DPO_PHONE must be the hospital-approved DPO phone for a production build.");
      }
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
