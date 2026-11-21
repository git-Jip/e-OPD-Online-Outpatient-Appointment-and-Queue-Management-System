const iconPaths = {
  display: "M4 4h16v12H4V4Zm8 12v4m-4 0h8",
  fullscreen: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5",
  archive: "M5 8h14M7 8v10h10V8M9 12h6M6 4h12l1 4H5l1-4Z",
  calendar: "M7 3v4M17 3v4M4 9h16M6 5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z",
  chart: "M5 19V9M12 19V5M19 19v-7M4 19h16",
  chevronLeft: "m15 18-6-6 6-6",
  chevronRight: "m9 18 6-6-6-6",
  clipboard: "M9 5h6M9 13h6M9 17h4M8 3h8l1 3h2v14H5V6h2l1-3Z",
  dashboard: "M4 5h7v7H4V5Zm9 0h7v4h-7V5ZM4 14h7v5H4v-5Zm9-3h7v8h-7v-8Z",
  download: "M12 4v10m0 0 4-4m-4 4-4-4M5 18v2h14v-2",
  document: "M7 3h7l4 4v14H7V3Zm7 0v5h5M9 13h6M9 17h6",
  folder: "M3 7h7l2 2h9v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6v-9Z",
  mailbox: "M4 6h16v12H4V6Zm0 2 8 5 8-5",
  /* Three dots rather than a 2x2 grid glyph: the grid reads as `dashboard`,
     which is always the first slot of the same tab bar. */
  more: "M5 12h.01M12 12h.01M19 12h.01",
  payment: "M4 7h16v10H4V7Zm0 3h16M7 14h4",
  plus: "M12 5v14M5 12h14",
  queue: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  shield: "M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6l7-3Z",
  trash: "M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3",
  user: "M20 21a8 8 0 0 0-16 0m12-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  userPlus: "M15 19a6 6 0 0 0-12 0m9-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm5 5v6m-3-3h6",
  users: "M17 21a5 5 0 0 0-10 0m10-10a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm4 10a4 4 0 0 0-3-3.87M18 5.13A4 4 0 0 1 18 13",
};

/* `iconPaths` stays module-private so this file only ever exports a component,
   which keeps its fast-refresh boundary intact. */
export function LineIcon({ name, className = "h-5 w-5" }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24">
      <path
        d={iconPaths[name]}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}
