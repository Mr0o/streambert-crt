// ── CRT display store ─────────────────────────────────────────────────────────
// Persists the display settings (aspect, crop/zoom/pan, overscan margins, UI
// positions) in localStorage and mirrors them to the document as CSS custom
// properties / data attributes. All layout values are whole CSS pixels.

import { storage, STORAGE_KEYS } from "./storage";
import {
  DEFAULT_CRT_DISPLAY,
  UI_SLOTS,
  computeStage,
  hasOverscan,
  normalizeCrtDisplay,
} from "./crtDisplay";

let snapshot = {
  settings: normalizeCrtDisplay(storage.get(STORAGE_KEYS.CRT_DISPLAY)),
  editing: false,
};
const listeners = new Set();

export const getCrtSnapshot = () => snapshot;
export const getCrtDisplay = () => snapshot.settings;

export const subscribeCrtDisplay = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

function commit(next) {
  snapshot = next;
  applyCrtDisplayToDom();
  listeners.forEach((fn) => fn());
}

function save(settings) {
  storage.set(STORAGE_KEYS.CRT_DISPLAY, settings);
}

// patch: partial settings object, or (current) => partial
export function updateCrtDisplay(patch) {
  const cur = snapshot.settings;
  const part = typeof patch === "function" ? patch(cur) : patch;
  const settings = normalizeCrtDisplay({ ...cur, ...part });
  save(settings);
  commit({ ...snapshot, settings });
}

export const setOverscan = (overscan) =>
  updateCrtDisplay((cur) => ({ overscan: { ...cur.overscan, ...overscan } }));

export const setUiOffset = (id, x, y) =>
  updateCrtDisplay((cur) => ({ ui: { ...cur.ui, [id]: { x, y } } }));

export const resetVideoCrop = () =>
  updateCrtDisplay({
    aspect: DEFAULT_CRT_DISPLAY.aspect,
    fit: DEFAULT_CRT_DISPLAY.fit,
    zoom: DEFAULT_CRT_DISPLAY.zoom,
    panX: 0,
    panY: 0,
  });

export const resetUiPositions = () => updateCrtDisplay({ ui: undefined });

export const resetOverscan = () =>
  updateCrtDisplay({
    overscan: { ...DEFAULT_CRT_DISPLAY.overscan },
    safeVideo: DEFAULT_CRT_DISPLAY.safeVideo,
  });

export function setLayoutEditing(editing) {
  if (snapshot.editing === !!editing) return;
  commit({ ...snapshot, editing: !!editing });
}

// Live drag preview: only touches CSS variables (no storage / React work).
export function previewUiOffset(id, x, y) {
  const root = document.documentElement.style;
  root.setProperty(`--ui-${id}-x`, `${Math.round(x)}px`);
  root.setProperty(`--ui-${id}-y`, `${Math.round(y)}px`);
}

export function applyCrtDisplayToDom() {
  if (typeof document === "undefined") return;
  const { settings: s, editing } = snapshot;
  const html = document.documentElement;
  const px = (n) => `${Math.round(n)}px`;

  html.style.setProperty("--ov-top", px(s.overscan.top));
  html.style.setProperty("--ov-right", px(s.overscan.right));
  html.style.setProperty("--ov-bottom", px(s.overscan.bottom));
  html.style.setProperty("--ov-left", px(s.overscan.left));
  html.style.setProperty("--ov-v", px(s.overscan.top + s.overscan.bottom));
  html.toggleAttribute("data-overscan", hasOverscan(s));
  html.setAttribute("data-crt-aspect", s.aspect);
  html.toggleAttribute("data-crt-layout-edit", editing);

  for (const id of UI_SLOTS) previewUiOffset(id, s.ui[id].x, s.ui[id].y);

  const stage = computeStage(
    { width: window.innerWidth, height: window.innerHeight },
    s.overscan,
    s,
  );
  html.style.setProperty("--crt-stage-x", px(stage.x));
  html.style.setProperty("--crt-stage-y", px(stage.y));
  html.style.setProperty("--crt-stage-w", px(stage.w));
  html.style.setProperty("--crt-stage-h", px(stage.h));
  html.style.setProperty("--crt-edge-t", px(stage.edge.top));
  html.style.setProperty("--crt-edge-r", px(stage.edge.right));
  html.style.setProperty("--crt-edge-b", px(stage.edge.bottom));
  html.style.setProperty("--crt-edge-l", px(stage.edge.left));
}

let initialized = false;
export function initCrtDisplay() {
  if (initialized) return;
  initialized = true;
  applyCrtDisplayToDom();
  window.addEventListener("resize", applyCrtDisplayToDom);
}
