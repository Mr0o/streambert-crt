// ── CRT display settings: pure logic ──────────────────────────────────────────
// No DOM / storage access here so it can be unit-tested with plain Node.
// Everything that ends up as a layout offset is rounded to whole CSS pixels.

export const ASPECTS = ["auto", "4:3"];
export const FITS = ["contain", "cover"];
export const UI_SLOTS = ["controls", "display", "download"];

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 3;
export const PAN_LIMIT = 100;
export const OVERSCAN_MAX = 300;
export const OFFSET_LIMIT = 1000;

// Percent of each side that is typically lost to CRT overscan
// (action-safe ≈ 3.5 %, title-safe ≈ 5 % per side, SMPTE RP 218)
export const OVERSCAN_PRESETS = [
  { id: "off", pct: 0 },
  { id: "action", pct: 3.5 },
  { id: "title", pct: 5 },
  { id: "heavy", pct: 7.5 },
];

const ZERO_OFFSETS = () =>
  Object.fromEntries(UI_SLOTS.map((id) => [id, { x: 0, y: 0 }]));

export const DEFAULT_CRT_DISPLAY = Object.freeze({
  aspect: "auto",
  fit: "contain",
  zoom: 1,
  panX: 0,
  panY: 0,
  overscan: Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 }),
  // Keep the fullscreen picture (and the embed's own controls) inside the
  // overscan margins instead of bleeding under them
  safeVideo: true,
  ui: ZERO_OFFSETS(),
});

const clampInt = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export function normalizeCrtDisplay(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const zoomRaw = Number(r.zoom);
  const zoom = Number.isFinite(zoomRaw)
    ? Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoomRaw)) * 100) / 100
    : 1;
  const ov = r.overscan && typeof r.overscan === "object" ? r.overscan : {};
  const ui = ZERO_OFFSETS();
  for (const id of UI_SLOTS) {
    const o = r.ui?.[id];
    ui[id] = {
      x: clampInt(o?.x, -OFFSET_LIMIT, OFFSET_LIMIT, 0),
      y: clampInt(o?.y, -OFFSET_LIMIT, OFFSET_LIMIT, 0),
    };
  }
  return {
    aspect: ASPECTS.includes(r.aspect) ? r.aspect : "auto",
    fit: FITS.includes(r.fit) ? r.fit : "contain",
    zoom,
    panX: clampInt(r.panX, -PAN_LIMIT, PAN_LIMIT, 0),
    panY: clampInt(r.panY, -PAN_LIMIT, PAN_LIMIT, 0),
    overscan: {
      top: clampInt(ov.top, 0, OVERSCAN_MAX, 0),
      right: clampInt(ov.right, 0, OVERSCAN_MAX, 0),
      bottom: clampInt(ov.bottom, 0, OVERSCAN_MAX, 0),
      left: clampInt(ov.left, 0, OVERSCAN_MAX, 0),
    },
    safeVideo: r.safeVideo !== false,
    ui,
  };
}

export const hasOverscan = (s) =>
  s.overscan.top + s.overscan.right + s.overscan.bottom + s.overscan.left > 0;

// Does the picture need any crop / zoom / pan at all?
export const isCropActive = (s) =>
  s.fit !== "contain" || s.zoom !== 1 || s.panX !== 0 || s.panY !== 0;

// Overscan insets (whole px) for a given percentage of the viewport per side
export function overscanFromPercent(pct, width, height) {
  const p = Math.max(0, Number(pct) || 0) / 100;
  const cap = (v) => Math.min(OVERSCAN_MAX, Math.round(v));
  return {
    top: cap(height * p),
    bottom: cap(height * p),
    left: cap(width * p),
    right: cap(width * p),
  };
}

// Rectangle (whole px, viewport coordinates) the fullscreen player occupies.
// `edge` is how far the rectangle reaches into each overscan margin, so
// overlays can pull themselves back inside the safe area.
export function computeStage(viewport, overscan, { aspect, safeVideo }) {
  const vw = Math.max(0, Math.round(viewport.width));
  const vh = Math.max(0, Math.round(viewport.height));
  const inset = safeVideo
    ? overscan
    : { top: 0, right: 0, bottom: 0, left: 0 };
  const availX = Math.min(inset.left, vw);
  const availY = Math.min(inset.top, vh);
  const availW = Math.max(0, vw - availX - Math.min(inset.right, vw));
  const availH = Math.max(0, vh - availY - Math.min(inset.bottom, vh));

  let w = availW;
  let h = availH;
  if (aspect === "4:3") {
    w = Math.min(availW, Math.round((availH * 4) / 3));
    h = Math.min(availH, Math.round((w * 3) / 4));
  }
  const x = availX + Math.floor((availW - w) / 2);
  const y = availY + Math.floor((availH - h) / 2);

  return {
    x,
    y,
    w,
    h,
    edge: {
      top: Math.max(0, overscan.top - y),
      left: Math.max(0, overscan.left - x),
      right: Math.max(0, overscan.right - (vw - x - w)),
      bottom: Math.max(0, overscan.bottom - (vh - y - h)),
    },
  };
}

// Fallback used when no <video> is reachable inside the embed (canvas / closed
// shadow DOM / blocked frame): scale the whole <webview> surface instead.
// The source is assumed to be `srcAspect` (16:9) letterboxed inside the box,
// so "cover" zooms by the ratio needed to fill it. Origin (not translation)
// carries the pan, so the scaled surface always covers the player area.
export function computeSurfaceFallback(boxAspect, s, srcAspect = 16 / 9) {
  const base =
    s.fit === "cover" && boxAspect > 0
      ? Math.max(boxAspect / srcAspect, srcAspect / boxAspect)
      : 1;
  const scale = Math.round(base * s.zoom * 1000) / 1000;
  return {
    scale,
    originX: scale > 1 ? 50 + s.panX / 2 : 50,
    originY: scale > 1 ? 50 + s.panY / 2 : 50,
  };
}
