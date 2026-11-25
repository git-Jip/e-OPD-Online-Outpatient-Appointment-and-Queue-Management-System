import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createRequire } from "node:module";
import console from "node:console";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const sharp = createRequire(path.join(root, "server/package.json"))("sharp");
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-doctor-picture-"));
const bytes = await sharp({ create: { width: 512, height: 512, channels: 3, background: "#287c52" } }).webp().toBuffer();
const dataUrl = `data:image/webp;base64,${bytes.toString("base64")}`;
const entry = `
  import React from 'react'; import {createRoot} from 'react-dom/client';
  import {MemoryRouter, Routes, Route} from 'react-router-dom';
  import {AuthProvider} from '/src/contexts/AuthContext.jsx';
  import {DashboardLayout} from '/src/layouts/DashboardLayout.jsx';
  import {DoctorProfilePage} from '/src/pages/doctor/DoctorProfilePage.jsx';
  import {BookAppointmentPage} from '/src/pages/patient/BookAppointmentPage.jsx';
  import {api} from '/src/services/api.js'; import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<AuthProvider><MemoryRouter initialEntries={[location.pathname]}>
    <Routes><Route element={<DashboardLayout/>}>
      <Route path="/doctor/profile" element={<DoctorProfilePage/>}/>
      <Route path="/patient/doctors/:doctorId?" element={<BookAppointmentPage directoryMode/>}/>
    </Route></Routes>
  </MemoryRouter></AuthProvider>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{
    name: "doctor-picture-fixture", enforce: "pre",
    resolveId(id) { if (id === "/picture-fixture.jsx") return "/__picture-fixture.jsx"; },
    load(id) {
      if (id === "/__picture-fixture.jsx") return entry;
      const normalized = id.replaceAll("\\", "/");
      if (normalized.endsWith("/contexts/AuthContext.jsx")) return `
        import React,{createContext,useContext,useState} from 'react';
        import {api} from '/src/services/api.js';
        const Context=createContext(null);
        export function AuthProvider({children}){
          const [user,setUser]=useState({id:'actor',role:location.pathname.startsWith('/patient')?'PATIENT':'DOCTOR',displayName:'Ana Reyes, MD'});
          const refreshUser=async()=>{const {data}=await api.get('/auth/me');setUser(data.user);return data.user;};
          return <Context.Provider value={{user,refreshUser,logout:async()=>{}}}>{children}</Context.Provider>;
        }
        export const useAuth=()=>useContext(Context);
      `;
      if (normalized.endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect,useRef} from 'react';
        export function useRealtimeRefresh(callback){const ref=useRef(callback);ref.current=callback;
          useEffect(()=>{const refresh=()=>ref.current();window.addEventListener('picture-refresh',refresh);
            return()=>window.removeEventListener('picture-refresh',refresh);},[]);}
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!req.url.startsWith("/doctor/profile") && !req.url.startsWith("/patient/doctors")) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/picture-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, temporaryDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  let picture = null;
  let revision = 0;
  let failSave = true;
  let failRemove = true;
  let failImage = false;
  let conflict = false;
  const writes = [];
  const metadata = () => ({ doctorId: "doctor", revision, mimeType: "image/webp", width: 512, height: 512 });
  const doctor = () => ({ id: "doctor", role: "DOCTOR", name: "Ana Reyes, MD", firstName: "Ana", lastName: "Reyes",
    middleName: "", suffix: "", email: "ana@example.test", contactNumber: "09123456789", licenseNumber: "FIXTURE-PRC",
    specialization: "INTERNAL MEDICINE", roomNumber: "101", isAcceptingAppointments: true,
    methods: ["SCHEDULE", "APPOINTMENT"], clinicSchedule: [], appointmentSchedule: [], profilePicture: picture,
    profilePictureRevision: revision });
  await page.route("**/api/**", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === "/api/doctor/profile/picture") {
      if (req.method() === "GET") return route.fulfill({ json: { picture, revision, storageConfigured: true } });
      writes.push({ method: req.method(), revision: req.headers()["x-picture-revision"] });
      assert.equal(Number(req.headers()["x-picture-revision"]), revision);
      if (req.method() === "PUT" && failSave) return route.fulfill({ status: 503, json: { message: "Picture upload unavailable." } });
      if (req.method() === "DELETE" && failRemove) return route.fulfill({ status: 503, json: { message: "Picture removal unavailable." } });
      if (conflict) {
        conflict = false;
        revision++;
        picture = metadata();
        return route.fulfill({ status: 409, json: { message: "Picture changed in another tab.", details: { code: "DOCTOR_PICTURE_CHANGED" } } });
      }
      revision++;
      picture = req.method() === "DELETE" ? null : metadata();
      return route.fulfill({ json: { picture, revision, storageConfigured: true } });
    }
    if (url.pathname === "/api/doctors/doctor/picture") return failImage
      ? route.fulfill({ status: 503, json: { message: "Picture unavailable." } })
      : route.fulfill({ json: { picture: { dataUrl }, revision } });
    if (url.pathname === "/api/doctor/profile") return route.fulfill({ json: { profile: doctor() } });
    if (url.pathname === "/api/auth/me") return route.fulfill({ json: { user: { id: "actor", role: "DOCTOR", displayName: "Ana Reyes, MD", profilePicture: picture } } });
    if (url.pathname === "/api/patient/profile") return route.fulfill({ json: { profile: { recordConnected: true, hasMatchingPreviousRecord: false } } });
    if (url.pathname === "/api/patient/record-claims") return route.fulfill({ json: { claims: [] } });
    if (url.pathname === "/api/patient/medical-requests") return route.fulfill({ json: { requests: [] } });
    if (url.pathname === "/api/doctors") return route.fulfill({ json: { doctors: [doctor(), { ...doctor(), id: "no-photo", name: "Mario Santos, MD", profilePicture: null }] } });
    if (["/api/doctor-specializations", "/api/doctors/specializations"].includes(url.pathname)) {
      return route.fulfill({ json: { specializations: ["INTERNAL MEDICINE"], subSpecializations: {} } });
    }
    return route.fulfill({ json: { notifications: [], unreadCount: 0, documents: [], pendingRequests: [] } });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(`${origin}/doctor/profile`);
  const section = page.getByRole("region", { name: "Profile picture", exact: true });
  const input = section.getByLabel("Choose profile picture", { exact: true });
  const photoOptions = section.getByRole("button", { name: "Profile photo options", exact: true });
  const photoMenu = page.getByRole("menu", { name: "Profile photo options", exact: true });
  async function expectPhotoOverlay() {
    const photoBounds = await section.getByRole("img").boundingBox();
    const optionsBounds = await photoOptions.boundingBox();
    const right = photoBounds.x + photoBounds.width;
    const bottom = photoBounds.y + photoBounds.height;
    assert.ok(optionsBounds.x > photoBounds.x + photoBounds.width / 2 && optionsBounds.x < right,
      "Photo options overlap the right side of the portrait.");
    assert.ok(optionsBounds.y > photoBounds.y + photoBounds.height / 2 && optionsBounds.y < bottom,
      "Photo options overlap the bottom of the portrait.");
    assert.ok(optionsBounds.x + optionsBounds.width >= right && optionsBounds.y + optionsBounds.height >= bottom,
      "Photo options reach the portrait's bottom-right edge.");
    assert.ok(optionsBounds.width >= 44 && optionsBounds.height >= 44, "Photo options provide a usable touch target.");
  }
  await expect(input).toBeEnabled();
  await expect(section.getByRole("button", { name: "Change photo", exact: true })).toHaveCount(0);
  await photoOptions.press("ArrowDown");
  await expect(photoMenu.getByRole("menuitem", { name: "Change photo", exact: true })).toBeVisible();
  await expect(photoMenu.getByRole("menuitem", { name: "Remove photo", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(photoMenu).toBeHidden();
  await expect(photoOptions).toBeFocused();
  await page.getByRole("button", { name: "Edit profile", exact: true }).click();
  await page.getByRole("textbox", { name: "First name", exact: true }).fill("Unsaved Ana");
  const file = { name: "portrait.webp", mimeType: "image/webp", buffer: bytes };
  await photoOptions.click();
  const fileChooser = page.waitForEvent("filechooser");
  await photoMenu.getByRole("menuitem", { name: "Change photo", exact: true }).click();
  await (await fileChooser).setFiles(file);
  await expect(photoMenu).toBeHidden();
  await expect(section.getByRole("img")).toHaveAttribute("src", /^blob:/);
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("picture-refresh")));
  await expect(page.getByRole("textbox", { name: "First name", exact: true })).toHaveValue("Unsaved Ana");
  await section.getByRole("button", { name: "Save picture", exact: true }).click();
  await expect(section.getByRole("alert")).toHaveText("Picture upload unavailable.");
  await expect(section.getByRole("img")).toHaveAttribute("src", /^blob:/);
  failSave = false;
  await section.getByRole("button", { name: "Save picture", exact: true }).click();
  await expect(page.getByRole("img", { name: "Profile picture of Ana Reyes, MD", exact: true })).toHaveCount(2);
  await expect(section.getByRole("img")).toHaveAttribute("src", dataUrl);
  await expect.poll(() => section.getByRole("img").evaluate(image => image.naturalWidth)).toBe(512);
  await expect(page.getByRole("textbox", { name: "First name", exact: true })).toHaveValue("Unsaved Ana");
  await input.setInputFiles(file);
  await section.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(section.getByRole("img")).toHaveAttribute("src", dataUrl);
  const beforeInvalid = writes.length;
  await input.setInputFiles({ name: "invalid.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg/>") });
  await expect(section.getByRole("alert")).toContainText("JPG, PNG, or WebP");
  assert.equal(writes.length, beforeInvalid);
  await input.setInputFiles(file);
  conflict = true;
  await section.getByRole("button", { name: "Save picture", exact: true }).click();
  await expect(section.getByRole("alert")).toHaveText("Picture changed in another tab.");
  await expect(section.getByRole("img")).toHaveAttribute("src", /^blob:/);
  await section.getByRole("button", { name: "Save picture", exact: true }).click();
  await expect(photoOptions).toBeVisible();
  await expectPhotoOverlay();
  await photoOptions.click();
  await expect(photoMenu.getByRole("menuitem", { name: "Remove photo", exact: true })).toBeVisible();
  const screenshots = path.join(root, "node_modules/.cache/eopd-profile-photo-menu");
  await fs.mkdir(screenshots, { recursive: true });
  await page.screenshot({ path: path.join(screenshots, "desktop.png") });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expectPhotoOverlay();
    await expect(photoMenu).toBeInViewport();
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
  }
  await page.screenshot({ path: path.join(screenshots, "mobile.png") });
  await page.keyboard.press("Escape");
  await photoOptions.click();
  await page.getByRole("heading", { name: "Doctor profile", exact: true }).click();
  await expect(photoMenu).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await photoOptions.press("ArrowDown");
  await expect(photoMenu).toBeFocused();
  await photoMenu.press("End");
  await expect(photoMenu.getByRole("menuitem", { name: "Remove photo", exact: true })).toHaveAttribute("data-highlighted", "");
  await photoMenu.press("Enter");
  await expect(section.getByRole("alert")).toHaveText("Picture removal unavailable.");
  await expect(section.getByRole("img")).toHaveAttribute("src", dataUrl);
  failRemove = false;
  await photoOptions.click();
  await photoMenu.getByRole("menuitem", { name: "Remove photo", exact: true }).click();
  await expect(page.getByRole("img", { name: /^Profile picture of/ })).toHaveCount(0);
  await photoOptions.click();
  await expect(photoMenu.getByRole("menuitem", { name: "Remove photo", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  revision++;
  picture = metadata();
  await page.goto(`${origin}/patient/doctors`);
  const portrait = page.getByRole("img", { name: "Profile picture of Ana Reyes, MD", exact: true });
  await expect(portrait).toBeVisible();
  await portrait.locator("xpath=ancestor::button[1]").click();
  await expect(page.getByRole("heading", { name: "Ana Reyes, MD", exact: true })).toBeVisible();
  await expect(portrait).toBeVisible();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
  }
  failImage = true;
  await page.goto(`${origin}/patient/doctors/doctor`);
  await expect(page.getByRole("heading", { name: "Ana Reyes, MD", exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: /^Profile picture of/ })).toHaveCount(0);
  assert.deepEqual(errors, []);
  console.log("Doctor picture browser checks passed: bottom-right photo overlay on desktop and mobile, touch target, keyboard and outside-click dismissal, file picker, preview/cancel, upload retry, conflict retry, removal, header refresh, preserved profile edits, patient views and fallback.");
} finally {
  await browser?.close();
  await server.close();
  assert(path.resolve(temporaryDirectory).startsWith(path.resolve(os.tmpdir()) + path.sep));
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
